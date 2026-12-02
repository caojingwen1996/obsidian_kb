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
