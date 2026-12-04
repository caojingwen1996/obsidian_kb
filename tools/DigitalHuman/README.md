冰冰小美数字人

## M00 本地服务

在 DigitalHuman 目录使用 Python 3.12 和 uv 安装锁定依赖，然后启动单进程服务。

```sh
uv sync --locked
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

用 `curl -i http://127.0.0.1:8000/api/v1/health` 查看本地存储和模型配置状态。[Swagger](http://127.0.0.1:8000/docs) 的资源随包提供，也可直接读取 [OpenAPI](http://127.0.0.1:8000/openapi.json)。首次空库应返回 200 和 `index=not_built`。存储不可用时检查 503 响应中的组件状态和请求编号。使用 Ctrl+C 正常关闭服务。

默认读取项目的 `config.yaml`。可用 `DH_CONFIG` 指向独立测试配置；相对存储路径和可选的 `.env` 以配置文件所在目录为准。启动无需模型密钥。模型标记 `configured` 仅表示所需配置已填写。每个服务实例独占其 SQLite 和 Qdrant 路径，出现占用时应先关闭使用该路径的进程。

```sh
uv run --locked pytest -q
```

测试使用临时目录、本地向量和模型替身。M01 的批量索引与共享任务执行器契约见 [M00 设计](docs/superpowers/specs/2026-12-02-m00-infrastructure-design.md)。

## M01 · F01 语料导入与原文查询

启动服务后，将已确认属于目标作者的 UTF-8 Markdown 或 TXT 放入 `corpus/inbox/`。项目默认作者是冰冰小美，可在 `config.yaml` 的 `corpus.author_name` 和 `author_aliases` 调整。原材料中的提问、转述和引用应保留发言人标识。

建议给需要持续订正的文章填写稳定的来源编号。以下是示例文件的内容。

```markdown
---
source: manual
source_id: "sample-001"
title: 示例文章
published_at: 2026-12-01
---
这里放作者原文。
```

```sh
uv run --locked python scripts/import_corpus.py
curl -s 'http://127.0.0.1:8000/api/v1/admin/corpus/documents'
```

再次导入相同文章会返回 `duplicate`。修改同一文件的正文或发布日期并重新导入，会在原 document_id 下追加版本。对于没有稳定来源编号或 URL 的编辑，在文件头填写首次导入返回的 `document_id`。目录中同一来源有冲突稿件时先整理本批材料；每个文件的结果见返回的 `items`。

将下面的 ID 替换为导入响应中的实际值，分别查询最新正文、版本清单和第一版正文。

```sh
DOC_ID='DOC-替换为实际编号'
BASE='http://127.0.0.1:8000/api/v1/admin/corpus'
curl -s "$BASE/documents/$DOC_ID"
curl -s "$BASE/documents/$DOC_ID/versions"
curl -s "$BASE/documents/$DOC_ID?version=1"
```

详情的 `body` 保留段落、空白和标点，采用 LF 换行。原始字节单独保存在不可变版本目录。默认列表只显示启用文档，管理端可以通过 `is_active=all` 查看停用记录。备份请先停止服务，同时保存 `data/app.db` 和整个 `corpus/` 目录。

如需避免旧请求覆盖更新，可在待导入文件头写入整数 `expected_version`。它需与当前版本相同；若该文件一直留在 inbox，成功追加版本后应清理该输入或更新预期版本。停止服务后，在项目目录运行 `uv run --locked python -m scripts.check_corpus` 可校验全部已登记版本的文件、哈希和未登记目录；命令仅输出检查结果。

## M01 · F02 语料索引

先用 F01 导入语料，再在启动服务的环境中配置 `SILICONFLOW_API_KEY`。构建会把标题和对应原文片段发送到配置的向量服务，默认使用 BAAI/bge-m3。索引查询、完整性检查和应用重启均可离线执行。

```sh
ADMIN='http://127.0.0.1:8000/api/v1/admin'
curl -sS -H 'Content-Type: application/json' -d '{"mode":"incremental"}' "$ADMIN/index/build"
```

也可以用 `uv run --locked python scripts/build_index.py` 提交增量任务并等待终态。追加 `--mode rebuild` 可全量重建，追加 `--check` 可检查已发布索引。

构建接口返回 HTTP 202。复制响应中的 `task_id`，查询进度、逐文结果和索引覆盖情况。

```sh
TASK_ID='替换为返回的任务编号'
curl -sS "$ADMIN/tasks/$TASK_ID"
curl -sS "$ADMIN/index/status"
curl -sS "$ADMIN/index/versions"
```

重复增量构建会校验已发布片段，完整时跳过向量调用。F01 新版本尚未发布时，索引继续指向已发布的原文版本，文档详情会标记 `stale`。停用文档后立即退出可检索范围，恢复启用后需再次提交构建。

修改模型、维度或切分参数后，使用 `{"mode":"rebuild"}` 提交完整重建。成功后一次切换代际。可用 `POST /api/v1/admin/index/check` 核验当前索引，按返回的任务编号查询结果。

进程重启会把遗留任务标记为 `interrupted`。用 `curl -sS -X POST "$ADMIN/tasks/$TASK_ID/retry"` 显式恢复原计划。若语料或代际已变化，重新提交构建。向量请求已发出、结果尚未写入时发生中断，重试可能再次计费。备份索引时先停止服务，再一同保存 `corpus/`、SQLite、Qdrant 目录与配置。

若需验证实际账户的模型权限和输出维度，在已配置环境变量的终端运行以下命令。它会向向量服务发送两句固定示例文本，可能产生费用。常规测试默认跳过此项。

```sh
DH_LIVE_EMBEDDING=1 uv run --locked pytest -q tests/test_embedding_live.py
```
