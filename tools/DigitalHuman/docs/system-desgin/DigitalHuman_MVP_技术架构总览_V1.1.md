# Digital Human MVP 技术架构总览

> 项目名称：数字人服务（Digital Human Service）  
> 文档类型：技术架构总览  
> 文档版本：V1.1（MVP 技术基线 · 独立后端服务）  
> 运行环境：MacBook Air（Apple M4，24GB 统一内存，macOS）  
> 建设原则：自主开发、低成本验证、单机运行、证据可追溯、持续评测迭代

> 修订说明：基于 V1.0 更新服务定位、API 契约、工程结构、本地启动及任务管理；保留 F01–F06 核心功能与原有模型、存储、评测选型。本版本不建设独立前端。

## 1. 项目概述

### 1.1 建设背景

项目面向同一作者的长期文字语料研究，支持文章、帖子、评论及问答等材料的持续积累。通过本地语料库、语义检索和作者思维框架，使大语言模型能够理解作者的历史观点，应用其分析方法、因果逻辑和判断标准处理问题。

项目定位为独立 AI 后端能力服务（Digital Human Service），面向其他业务系统及 Agent 提供作者语料检索、历史观点还原与基于思维框架的分析推演能力。FastAPI 是统一 HTTP 服务入口；调用方无需了解内部语料组织、向量库及模型调用细节。

当前阶段以低成本快速构建最小可行产品（MVP）为目标。首先在本机跑通服务和核心业务能力，通过 Swagger UI、CLI、HTTP 调用及自动化测试进行验证，再依据真实语料和评测结果持续迭代。正式部署、远程访问及扩容待需求明确后设计。

### 1.2 建设目标

| 编号 | 建设目标 | 预期能力 |
| --- | --- | --- |
| G01 | 本地语料资产管理 | 持续导入、保存、查询同一作者的文字材料，保留来源及版本 |
| G02 | 语义检索 | 根据用户问题召回相关历史观点、证据及分析案例 |
| G03 | 思维提炼 | 从作者语料中提取可复用的认知、分析及判断规则 |
| G04 | 数字人问答 | 结合原文和思维框架进行观点还原与新问题推演 |
| G05 | 效果评测 | 对比不同模型、提示词、检索策略及思维框架的实际效果 |
| G06 | 低成本迭代 | 利用现有电脑运行，避免过早引入服务器及复杂基础设施 |
| G07 | 标准化能力输出 | 通过版本化 HTTP API 支持独立调用、接口测试及其他项目集成 |

### 1.3 MVP 范围

本版本限定为单作者、单用户、文本输入输出、本地单进程后端服务。支持手动导入语料、增量索引、离线思维提炼、在线问答及本地评测。初始语料建议选取有代表性的 20–50 篇文章进行验证，之后逐步扩大规模。

**建设边界：**交付后端业务模块、标准 API、数据资产、CLI 运维脚本及评测工具。FastAPI 自带 Swagger UI 仅用于开发和调试，不开发 React、Streamlit 或其他独立前端，不交付业务管理工作台。未来其他项目可自行建设界面并调用本服务；本地开发时先通过回环地址完成集成测试。

暂不建设独立前端、自动采集平台、多用户系统、实时外部行情接入、数字人形象及语音、分布式任务平台和专属模型训练。

数字人回答应明确区分作者已发表的观点与模型依据作者方法生成的推演。语料不足时允许保留判断；系统无法保证复现作者真实的私人心理活动或未公开判断。

## 2. 架构设计原则

| 编号 | 原则 | 设计约束 |
| --- | --- | --- |
| P01 | 核心数据本地化 | 原文、索引、思维规则、提示词和评测数据均在本地持久化 |
| P02 | 通用模型能力服务化 | Embedding、思维提炼和问答调用第三方模型 API；无需在本地运行模型权重 |
| P03 | 最小基础设施 | 模块化单体后端，单进程运行，使用嵌入式数据库和进程内向量库 |
| P04 | 模块化及可替换 | 业务模块通过稳定接口调用模型服务和存储组件 |
| P05 | 原文与衍生数据分离 | 原始语料、文本片段、向量、思维规则分别管理，保留来源关联 |
| P06 | 可验证与可追溯 | 记录回答依据、处理版本、评测参数和成本 |
| P07 | 评测驱动迭代 | 通过基准实验衡量每次修改的增量价值 |
| P08 | 延迟部署决策 | 本地 API 服务先行，正式部署、并发扩展及云资源选型依据实际需求确定 |
| P09 | API 契约稳定 | 通过 `/api/v1` 暴露能力，调用方依赖接口契约而非底层存储或模型 |
| P10 | 无独立前端 | 通过 Swagger、CLI、HTTP 和 pytest 验证能力，界面建设留给后续调用方 |

第三方服务接入范围仅限模型推理能力。应用流程、知识资产、检索策略、API 及评测均由自己的代码实现，不依赖 Dify、Coze 等应用搭建平台。

## 3. 技术选型

### 3.1 技术栈总览

| 架构领域 | 技术组件 | V1.1 选型 | 运行位置 | 主要职责 |
| --- | --- | --- | --- | --- |
| 应用开发 | 开发语言 | Python 3.12 | 本地 | 业务逻辑与数据处理 |
| 应用开发 | 环境与依赖 | uv | 本地 | 虚拟环境、依赖管理和锁定 |
| 服务接口 | 后端框架 | FastAPI + Uvicorn | 本地 | HTTP 服务、路由、请求响应校验及生命周期管理 |
| 服务接口 | API 协议 | REST / JSON；SSE（按需） | 本地 | 对外能力调用、管理任务及可选流式问答 |
| 开发调试 | 接口文档及测试 | OpenAPI / Swagger UI / CLI | 本地 | 接口调试、批处理与集成验证 |
| 任务管理 | 任务执行器 | 进程内单队列 + SQLite | 本地 | 批量索引、思维提炼、评测任务状态及恢复 |
| 业务数据 | 原始语料 | Markdown / TXT | 本地 | 保存作者完整原文 |
| 业务数据 | 业务数据库 | SQLite | 本地 | 元数据、处理状态、版本及运行记录 |
| 语义检索 | 文本切分 | Python | 本地 | 段落切分、片段位置记录 |
| 语义检索 | Embedding | 硅基流动 BAAI/bge-m3 API | 第三方 | 中文文本及问题向量化 |
| 语义检索 | 向量存储与检索 | Qdrant Local Mode | 本地 | 向量持久化、相似度搜索、元数据过滤 |
| 模型推理 | LLM | DeepSeek API（可替换） | 第三方 | 思维提炼、规则归纳、问答及辅助核验 |
| 思维资产 | 结构化规则 | JSON | 本地 | 归档思维要素、规则及来源证据 |
| 思维资产 | 思维框架 | Markdown | 本地 | 提供经确认的模型执行规则 |
| 评测 | 评测样本及结果 | JSONL / SQLite | 本地 | 保存样本、输出、评分及运行记录 |
| 测试 | 单元及集成测试 | pytest | 本地 | 验证数据处理与业务逻辑 |
| 配置 | 数据契约与配置 | Pydantic / YAML / .env | 本地 | 类型约束、参数和密钥管理 |
| 工程管理 | 版本控制 | Git | 本地 | 代码、提示词和非敏感配置的版本管理 |

### 3.2 关键技术决策

**FastAPI + Uvicorn：**以模块化单体形式提供独立 HTTP 服务，统一请求校验、响应结构、错误处理与资源生命周期管理。OpenAPI / Swagger UI 随服务提供，CLI 和 pytest 复用业务能力。V1.1 不建设独立前端；服务默认绑定回环地址并以单 Worker 运行。

**REST / JSON 与 SSE：**优先完成同步 JSON 问答、分析、检索及管理任务接口；SSE 作为可选流式传输能力，在同步契约稳定后接入，不阻塞首轮 MVP 验收。

**硅基流动 BGE-M3：**使用 API 进行语义向量化，初始采用 1024 维稠密向量。避免安装本地推理依赖及模型权重。模型名称、向量维度、服务地址与调用参数可配置。

**Qdrant Local Mode：**通过 `qdrant-client` 在 Python 应用进程内运行并持久化到本地目录。无需启动独立 Qdrant 服务或 Docker。替换此前 SQLite BLOB + NumPy 自行实现向量检索的方案；SQLite 继续负责业务数据管理。

**DeepSeek API：**作为 V1 默认 LLM 服务商，低成本模型用于日常提炼与问答，复杂核验或对照评测可选更强模型。具体模型 ID 由配置决定，以服务商实际可用模型为准。

### 3.3 暂不引入的技术

| 技术 | 延后原因 |
| --- | --- |
| Docker / Kubernetes | 当前只需本地开发运行 |
| React / Streamlit / 独立管理工作台 | 本项目定位为后端服务，Swagger、CLI 和自动化测试足以支撑初期验证 |
| PostgreSQL / Redis / Celery | 单用户阶段 SQLite 与进程内任务执行器可以满足初始需求 |
| LangChain / LangGraph | 核心流程较短，使用普通 Python 便于调试和评测 |
| 本地 LLM / Embedding 推理服务 | 优先减少模型部署、算力与环境管理成本 |
| 云向量数据库 | Qdrant Local 足以作为初始验证方案 |
| BM25、Rerank、知识图谱 | 先建立向量检索基准，依据评测暴露的问题引入 |
| SFT / LoRA / DPO | 先验证语料检索与思维框架的效果 |

## 4. 总体技术架构

### 4.1 系统逻辑架构

```mermaid
flowchart TB
    DEV[开发者 - Swagger UI / HTTP 客户端]
    EXT[其他业务系统 / Agent - 后续调用方]
    CLI[CLI 脚本 / pytest]
    subgraph MAC[MacBook Air - 独立后端服务]
        API[FastAPI - External API / Management API]
        JOB[进程内任务执行器]
        subgraph BIZ[Python 业务层 - 模块化单体]
            F01[F01 语料管理]
            F02[F02 语料索引]
            F03[F03 思维提炼]
            F04[F04 语料检索]
            F05[F05 数字人问答]
            F06[F06 效果评测]
        end
        subgraph PROVIDER[基础能力接口层]
            EP[EmbeddingProvider]
            VP[VectorStoreProvider]
            LP[LLMProvider]
            RP[Repository]
        end
        subgraph DATA[本地数据层]
            DOC[(Markdown / TXT 原始语料)]
            DB[(SQLite 业务数据库)]
            VDB[(Qdrant Local 向量库)]
            RULE[(JSON / Markdown 思维资产)]
            EVAL[(JSONL 评测资产)]
        end
        API --> F01 & F04 & F05
        API --> JOB
        JOB --> F02 & F03 & F06
        F05 --> F04
        F06 --> F04 & F05
        F01 --> RP
        F02 --> RP & EP & VP
        F03 --> RP & LP
        F04 --> EP & VP & RP
        F05 --> RP & LP
        F06 --> RP
        JOB --> RP
        RP --> DOC & DB & RULE & EVAL
        VP --> VDB
    end
    subgraph CLOUD[第三方模型 API]
        EMB[硅基流动 BGE-M3]
        LLM[DeepSeek / 可替换 LLM]
    end
    DEV -->|HTTP JSON / SSE| API
    EXT -->|版本化 HTTP API| API
    CLI -->|服务运行时经 HTTP| API
    EP <-->|HTTPS| EMB
    LP <-->|HTTPS| LLM
```

图中外部业务系统为预期调用方。MVP 只在本机完成 API 验证，不建设对公网开放的服务或调用方前端。

### 4.2 架构分层

| 层次 | 主要组件 | 责任边界 |
| --- | --- | --- |
| L1 服务接口层 | FastAPI Router、Pydantic Schema | 请求校验、路由、响应封装、错误映射、接口版本及 OpenAPI 文档 |
| L2 业务层 | F01–F06、任务执行器 | 业务流程、领域规则、检索策略、评测及批量任务执行 |
| L3 基础能力接口层 | 模型 Provider、向量库 Provider、Repository | 封装第三方服务和本地存储，实现依赖替换 |
| L4 数据层 | Markdown、SQLite、Qdrant、JSON、JSONL | 数据持久化、状态及版本追溯 |
| 外部依赖 | Embedding API、LLM API | 返回向量或模型生成结果 |
| 外部调用方 | Swagger、HTTP 客户端、CLI、其他项目 | 调用能力接口；不直接访问内部数据库或向量索引 |

接口层调用业务层，业务层通过基础能力接口访问模型服务及存储。F01–F06 为内部模块边界，统一运行于同一个 FastAPI 应用，不拆分独立微服务。CLI、测试及 HTTP 路由复用业务入口。服务运行时 CLI 通过 HTTP 发起真实数据操作；离线 CLI 和测试可在独占资源或临时测试库条件下直接调用业务模块。

### 4.3 服务边界

| 边界 | 本版本设计 |
| --- | --- |
| 服务交付 | Digital Human Service，标准化 REST API、接口文档及必要的调试脚本 |
| 对外能力 | 问答、分析推演、语料检索、思维框架基本信息 |
| 管理能力 | 语料导入、索引维护、思维规则审核、任务执行及评测 |
| 接口调试 | Swagger UI `/docs`、OpenAPI `/openapi.json`、CLI、pytest |
| 不包含 | 独立前端、用户门户、业务调用方项目及正式部署基础设施 |

## 5. 功能模块设计

### 5.1 模块总览

| 编号 | 模块 | 核心职责 | 主要输入 | 主要输出 |
| --- | --- | --- | --- | --- |
| F01 | 语料管理 | 导入、清洗、去重、版本及来源管理 | 原始文章 | 标准化 Document |
| F02 | 语料索引 | 切分、批量向量化、索引构建与更新 | Document | Chunk、Qdrant 向量索引 |
| F03 | 思维提炼 | 单篇提炼、跨文归纳、核验、人工确认 | Document | ThinkingUnit、ThinkingRule、thinking.md |
| F04 | 语料检索 | 查询向量化、召回、过滤、上下文扩展 | 用户问题、过滤条件 | 相关语料及原文证据 |
| F05 | 数字人问答 | 上下文组装、模型调用、回答及来源封装 | 问题、检索语料、思维框架 | 结构化观点还原或推演回答 |
| F06 | 效果评测 | 批量运行实验、记录输出、评分及版本对比 | 测试集、实验配置 | 评测结果及改进依据 |

### 5.2 F01 语料管理

- 支持 Markdown、TXT 文件导入；推荐用 Markdown Front Matter 保存语料元数据。
- 保留文章标题、作者、发布日期、原文链接、来源编号、类型及正文。
- 通过稳定文档 ID 识别文档，通过内容哈希判断重复与变化；有来源 ID 时优先使用来源身份信息。
- 保留原始段落、数字、公式及内容归属；常规入库无需生成式 LLM。
- 文章修改时保留可追溯的历史版本，停用时阻止其进入默认检索。
- 首版支持手动导入或扫描目录，自动采集与更新调度后续设计。

### 5.3 F02 语料索引

- 读取 F01 已标准化的原文，以自然段落为优先进行切分。
- 为每个 Chunk 生成稳定 ID，记录文档版本及起止字符位置。
- 批量调用 BGE-M3 Embedding API，将向量和检索元数据写入本地 Qdrant。
- 增量处理新增、修改、索引缺失及失败的语料；相同输入和相同模型版本不重复向量化。
- 更换 Embedding 模型或切分策略后，按新的索引版本重建必要数据。

### 5.4 F03 思维提炼

沿用独立文档《F03 思维提炼模块详细设计》。F03 直接处理完整作者语料，避免切片丢失论证前提和结论之间的关系。

```mermaid
flowchart LR
    A[完整文章] --> B[单篇思维要素提炼]
    B --> C[分类汇总]
    C --> D[跨文章规则归纳]
    D --> E[原文核验及冲突检查]
    E --> F[人工审核]
    F --> G[思维规则库]
    G --> H[thinking.md]
```

思维体系分为认知层、分析层和决策层，包含基本认知、价值取向、核心假设、问题切入、分析方法、因果逻辑、判断标准、决策原则和修正机制九个提炼维度。

每条规则需关联原文证据、适用条件、例外及审核状态。只有经过审核的规则才纳入正式思维框架。阶段性观点与通用判断规则应区分保存，避免过度归纳。

### 5.5 F04 语料检索

- 使用与语料索引一致的 Embedding 模型对用户问题进行向量化。
- 使用 Qdrant 相似度搜索和元数据过滤，召回相关片段。
- 按文档归并重叠命中，根据上下文预算补充相邻片段或完整短文。
- 返回匹配分数、原文、文档 ID、版本、日期、来源及引用位置。
- 相似度仅表示语义匹配程度；相关性不足时允许返回空结果或标记依据不足。
- V1 使用稠密向量检索，暂不增加查询改写、混合检索和重排序模型。

### 5.6 F05 数字人问答

将用户问题、F04 检索结果、F03 已发布思维框架及系统提示词组合成模型输入，通过 LLM API 生成回答。

回答支持两种业务情形：历史观点还原、基于思维方法的新问题推演。返回结构化结果，明确区分作者观点、数字人推演、分析依据及不确定性。引用需能够映射回实际提供给模型的原文记录；应用规则 ID 应校验其存在于本次加载的规则版本，并区分模型报告的规则与实际提供的规则。

第一版以单轮、无会话依赖的问答为基准，调用方可传入本次分析所需的事实背景。服务保存问答运行记录；多轮会话、历史上下文裁剪和长期记忆后续根据测试需要扩展。

### 5.7 F06 效果评测

F06 为独立模块，负责持续比较模型、提示词、检索策略与思维框架版本，保存实验输入及输出。评测结果用于判断是否需要修改 F02、F03、F04、F05 的实现。

支持批量运行、人工评分、检索指标计算及基础成本统计。初期可使用人工评分表与本地 JSONL，暂不建设独立评测平台。

## 6. 核心执行流程

### 6.1 离线语料建设流程

```mermaid
flowchart TD
    A[手动导入文章] --> B[F01 元数据校验与去重]
    B --> C[原文及文档记录持久化]
    C --> D[F02 段落切分]
    D --> E[调用 Embedding API]
    E --> F{向量及元数据校验通过}
    F -->|通过| G[写入 Qdrant Local]
    G --> H[发布可检索状态]
    F -->|失败| I[记录错误并支持重试]
    C --> J[F03 思维要素提炼]
    J --> K[归纳合并与核验]
    K --> L[人工审核]
    L --> M[发布思维框架版本]
```

F02 与 F03 可独立触发，索引构建不依赖思维提炼完成。第一版允许先实现基础 RAG 问答，随后加入思维框架并进行对照实验。通过管理 API 提交批量索引或提炼任务后返回 task_id，调用方按任务状态查询进度。人工审核通过规则文件及管理 API 完成。

### 6.2 在线问答时序

```mermaid
sequenceDiagram
    actor User as 调用方
    participant API as FastAPI
    participant Chat as F05 问答模块
    participant R as F04 检索模块
    participant E as Embedding API
    participant V as Qdrant Local
    participant D as 本地原文与思维框架
    participant L as LLM API
    User->>API: POST /api/v1/chat
    API->>Chat: 校验请求并提交问题与配置
    Chat->>R: 检索相关语料
    R->>E: 问题向量化
    E-->>R: 查询向量
    R->>V: 相似度检索与过滤
    V-->>R: 命中片段与匹配分数
    R->>D: 读取原文及补充上下文
    D-->>R: 原文证据
    R-->>Chat: 标准化检索结果
    Chat->>D: 加载已发布思维框架
    D-->>Chat: 思维规则及版本
    Chat->>L: 提交问题、规则及语料
    L-->>Chat: 生成回答与引用标识
    Chat->>Chat: 校验引用并记录运行信息
    Chat-->>API: 回答、证据、版本及运行信息
    API-->>User: 结构化 JSON 响应
```

### 6.3 评测与迭代流程

```mermaid
flowchart LR
    A[固定评测集与语料快照] --> B[实验配置]
    B --> C[运行基准组与实验组]
    C --> D[保存输出及版本]
    D --> E[自动指标与人工评分]
    E --> F[识别偏差原因]
    F --> G[调整规则 / Prompt / 检索参数 / 模型]
    G --> B
```

## 7. 数据架构

### 7.1 数据资产划分

| 数据资产 | 存储位置 | 权威数据及用途 |
| --- | --- | --- |
| 原始语料 | `corpus/` | 完整文章、历史原文及来源；证据的最终追溯依据 |
| 业务数据 | `data/app.db` | 文档与片段元数据、当前版本、处理任务、状态及运行记录 |
| 向量索引 | `data/qdrant/` | 片段向量及过滤所需元数据；可从原文和索引配置重建 |
| 思维要素 | `data/thinking/units/` | 单篇语料结构化提炼结果 |
| 思维规则 | `persona/rules.json` | 全局规则、审核状态、证据关联 |
| 思维框架 | `persona/thinking.md` | 基于已批准规则生成的模型使用版本 |
| 提示词 | `prompts/` | 思维提炼、合并、核验和问答模板 |
| 评测样本 | `evaluation/dataset.jsonl` | 固定评测问题、参考依据与评分标准 |
| 实验结果 | `evaluation/results/` | 不同配置下的检索、回答、指标及评分结果 |

### 7.2 核心数据对象

| 对象 | 关键属性 | 说明 |
| --- | --- | --- |
| Document | document_id、version、author、title、doc_type、source_url、published_at、file_path、content_hash | 文档身份及原文版本 |
| Chunk | chunk_id、document_id、document_version、chunk_no、start_offset、end_offset、content_hash、chunker_version | 可定位的原文片段 |
| VectorPoint | point_id、chunk_id、vector、embedding_model、index_version、payload | Qdrant 向量记录 |
| ThinkingUnit | id、dimension、logic、conditions、evidence、extraction_type、status | 单篇思维要素 |
| ThinkingRule | rule_id、scope、logic、conditions、exceptions、evidence、status | 经归纳的思维规则 |
| RetrievalHit | document_id、document_version、chunk_id、score、content、expanded_context | 标准化检索结果 |
| RunRecord | run_id、task_type、status、model、version、duration、usage、error | 索引、提炼、问答或评测运行记录 |
| TaskRecord | task_id、task_type、status、input_ref、progress、created_at、started_at、finished_at、error | 耗时管理任务的持久化状态、进度及重试依据 |
| EvaluationCase | case_id、question、reference、rubric、split | 评测问题及参考标准 |

以上为总览层数据契约，字段类型、主键、索引、状态枚举与迁移脚本应在后续详细设计中固化。

### 7.3 数据关系

```mermaid
erDiagram
    DOCUMENT ||--o{ CHUNK : contains
    CHUNK ||--o{ VECTOR_POINT : indexed_as
    DOCUMENT ||--o{ THINKING_UNIT : supports
    THINKING_UNIT }o--o{ THINKING_RULE : merged_into
    THINKING_RULE }o--o{ PERSONA_VERSION : published_in
    EVALUATION_CASE ||--o{ EVALUATION_RESULT : evaluated_by
    RUN_RECORD ||--o{ EVALUATION_RESULT : records
```

Document 在此图中表示指定版本的文档。一篇文档可形成多个片段和思维要素；一个思维规则可以引用多篇文章。相同片段在不同索引版本中可能存在不同向量记录。

### 7.4 Qdrant 索引设计

| 项目 | V1 初始配置 |
| --- | --- |
| 运行模式 | Local Mode |
| 持久化目录 | `data/qdrant/` |
| Collection | `author_corpus_v1`（按索引版本管理） |
| 向量模型 | BAAI/bge-m3 |
| 向量维度 | 1024 |
| 距离度量 | Cosine |
| Point ID | 稳定 UUID 或符合 Qdrant 约束的整数 ID |
| Payload | document_id、document_version、chunk_id、chunk_no、doc_type、published_at 等 |
| 原文位置 | SQLite 元数据及原始文件 |
| 搜索范围 | 当前有效文档和当前发布的索引版本 |

同一 Collection 中的向量必须来自兼容的模型与向量化配置。即使两个模型输出维度相同，也不能默认直接混合使用。模型切换时建立新的索引版本，并在验证通过后切换当前生效配置。

### 7.5 索引一致性与恢复

SQLite 与 Qdrant 属于两个独立持久化组件，V1 不引入分布式事务。采用可重试、可校验的处理流程维护一致性：

1. SQLite 登记待处理任务、文档版本及预期片段 ID。
2. 调用 Embedding API，并按稳定 Point ID 幂等写入 Qdrant。
3. 校验预期向量记录、维度及元数据是否完整。
4. SQLite 将文档索引标记为就绪，发布当前版本。
5. 检索时按有效版本和状态进行校验，未发布的数据不得进入回答证据；过滤后不足 Top K 时允许补充召回。
6. 更新完成后清理不再参与检索的旧向量。原文历史版本仍可追溯。

中途失败可依据状态重新执行。索引损坏时可以保留原始语料并重新构建。V1 串行执行索引发布、规则发布和评测任务，降低并发一致性复杂度。

## 8. 基础能力接口设计

### 8.1 模型与向量库接口

| 接口 | 方法示例 | 业务调用方 |
| --- | --- | --- |
| EmbeddingProvider | `embed(texts)` | F02、F04 |
| VectorStoreProvider | `upsert(points)`、`search(vector, filters, limit)`、`delete(ids)` | F02、F04 |
| LLMProvider | `generate(messages, options)` | F03、F05、F06 |
| CorpusRepository | `get_document(id, version)`、`list_documents(filters)` | F01–F05 |
| PersonaRepository | `load(version)`、`publish(rules)` | F03、F05、F06 |
| EvaluationRepository | `save_run(record)`、`save_result(result)` | F06 |

接口示例（伪代码，具体类型与异常契约在详细设计中定义）：

```python
from typing import Protocol


class EmbeddingProvider(Protocol):
    def embed(self, texts: list[str]) -> list[list[float]]: ...


class VectorStoreProvider(Protocol):
    def upsert(self, points): ...
    def search(self, vector, filters, limit): ...
    def delete(self, ids): ...


class LLMProvider(Protocol):
    def generate(self, messages, options): ...
```

V1 只实现实际使用的硅基流动 Embedding、Qdrant 和 DeepSeek 适配器。后续可增加阿里云、OpenAI 或本地模型适配器，无需改变上层业务流程。

### 8.2 业务调用方式

第一版将业务能力封装为 Python 函数或类方法，通过 FastAPI 路由暴露稳定的 HTTP API。CLI 和 pytest 共享相同业务入口，服务运行时 CLI 优先通过 HTTP 调用；模块之间直接使用 Python 接口，无需内部 HTTP 或微服务通信。

```python
# 业务入口示意，非完整可运行代码
import_documents(paths)
update_index(document_ids)
build_thinking(document_ids)
retrieve(query, filters, top_k)
answer(question, persona_version, retrieval_config)
run_evaluation(dataset, experiment_config)
```

### 8.3 第三方模型 API 调用约束

- 使用 OpenAI 兼容 SDK 调用所选模型服务，服务地址、模型 ID 和密钥均配置化。
- 校验响应结构、向量维度、有限数值以及批量结果数量；结构化提炼结果使用 Pydantic 校验。
- 对网络超时、限流和临时服务错误设置有界重试；参数错误、认证错误及时反馈。
- 记录实际 Token 用量、调用次数及耗时。对于未返回用量的请求，明确标记缺失或估算。
- 未核验的模型输出不得直接覆盖已确认规则或原始语料。

## 9. 服务 API 与开发调试设计

本版本不建设业务前端。FastAPI 提供统一服务入口和自动生成的 OpenAPI 文档。接口分为 External API 与 Management API：前者面向未来业务项目，后者用于本地开发、维护及评测。

### 9.1 外部能力接口（External API）

| 方法 | 路径 | 功能 | V1.1 范围 |
| --- | --- | --- | --- |
| GET | `/api/v1/health` | 服务健康检查，不发起计费模型调用 | 必需 |
| POST | `/api/v1/retrieve` | 查询相关原文、匹配分数及引用位置 | 必需 |
| POST | `/api/v1/chat` | 还原历史观点或依据思维框架推演，返回结构化 JSON | 必需 |
| POST | `/api/v1/analyze` | 结合调用方提供的事实与背景进行分析推演 | 必需；复用 F05 |
| GET | `/api/v1/persona` | 查询数字人基本信息及当前思维框架、索引版本 | 必需 |
| POST | `/api/v1/chat/stream` | SSE 流式回答 | 可选；同步问答跑通后实现 |

`chat` 与 `analyze` 共享 F05 核心推理逻辑。`analyze` 支持外部业务系统提供事件、观测事实等背景信息；第一版不主动获取实时外部信息。`persona_id` 保持单作者约束，预留将来扩展的标识字段，不引入多数字人管理体系。

### 9.2 问答与分析请求契约

`POST /api/v1/chat` 请求示例（所有数据均为格式示例）：

```json
{
  "persona_id": "author_001",
  "question": "如何分析某行业投资过热的问题？",
  "context": {
    "facts": ["行业资本开支持续上升"],
    "as_of": null
  },
  "options": {
    "use_retrieval": true,
    "use_thinking": true,
    "top_k": 8,
    "thinking_version": null,
    "index_version": null
  }
}
```

| 字段 | 说明 |
| --- | --- |
| persona_id | 固定作者标识，非法标识返回错误 |
| question | 必填非空文本；限制长度及上下文预算 |
| context | 可选的调用方事实或背景；仅作为输入信息，保留其来源性质，不自动认定为已核实事实 |
| options.use_retrieval | 是否启用原文 RAG |
| options.use_thinking | 是否加载已审核思维框架 |
| options.top_k | 最终召回数量，可配置安全上限 |
| options.thinking_version / index_version | 指定可用版本；为空时使用请求开始时解析出的已发布版本 |

基础模型、原文 RAG、RAG + 思维框架三组实验分别对应两个开关的不同组合；F06 复用同一业务实现。指定版本不存在或尚未发布时返回明确错误，不静默替换为其他版本。若请求启用思维框架但尚无正式版本，返回明确状态，由调用方决定是否使用基础模式。

### 9.3 问答与分析响应契约

```json
{
  "request_id": "REQ-001",
  "persona_id": "author_001",
  "answer": "数字人根据现有资料生成的分析结果。",
  "answer_type": "inference",
  "analysis_summary": ["检查供给扩张与需求变化"],
  "applied_rules": ["TR-001"],
  "evidence": [
    {
      "document_id": "DOC-000001",
      "document_version": 1,
      "chunk_id": "CHK-000001",
      "title": "行业供需分析",
      "published_at": null,
      "source_url": null,
      "start_offset": 0,
      "end_offset": 120,
      "quote": "此处为原文引用示意"
    }
  ],
  "uncertainties": ["缺少最新供需数据"],
  "versions": {
    "thinking": "1.0.0",
    "index": "IDX-001",
    "prompt": "chat-v1",
    "llm_model": "configured-model"
  },
  "usage": {
    "input_tokens": null,
    "output_tokens": null
  },
  "duration_ms": 1200
}
```

- `answer_type` 建议枚举为 `historical_view`、`inference`、`mixed`、`insufficient_evidence`；区分作者已公开观点与数字人推演。
- `analysis_summary` 是面向调用方的主要判断依据与分析步骤摘要；`applied_rules` 是模型报告并经 ID 校验的规则列表，不能凭此证明模型真实内部推理过程。
- `evidence` 必须能够定位到本次输入的真实原文及指定版本，引用位置采用标准化正文的字符区间 `[start_offset, end_offset)`。本例 ID、文本、耗时均为虚构格式数据。
- `versions`、`usage`、`request_id` 用于追溯；未启用的模块版本、服务商未返回的 Token 用量可为 `null`，不能编造。
- 语料依据不足时可以返回保留判断的有效结果，不强制生成作者观点或虚构证据。HTTP 200 仅表示请求正常处理，不代表推演正确。

### 9.4 管理接口（Management API）

| 方法 | 路径 | 功能 |
| --- | --- | --- |
| POST | `/api/v1/admin/corpus/import` | 导入 Markdown / TXT（上传文件或扫描配置的语料目录） |
| GET | `/api/v1/admin/corpus/documents` | 查询文档及索引状态 |
| GET | `/api/v1/admin/corpus/documents/{document_id}` | 查询原文，可按 version 指定版本 |
| POST | `/api/v1/admin/index/build` | 创建索引构建或增量更新任务 |
| GET | `/api/v1/admin/index/status` | 查询当前索引版本、状态及统计 |
| POST | `/api/v1/admin/thinking/build` | 创建思维提炼及归纳任务 |
| GET | `/api/v1/admin/rules` | 查询候选规则、审核状态及证据 |
| PATCH | `/api/v1/admin/rules/{rule_id}` | 更新人工审核结果或提交修改意见 |
| POST | `/api/v1/admin/thinking/publish` | 将已批准规则发布为新思维框架版本 |
| POST | `/api/v1/admin/evaluation/run` | 创建批量评测任务 |
| GET | `/api/v1/admin/evaluation/results/{run_id}` | 查询评测结果及实验配置 |
| GET | `/api/v1/admin/tasks/{task_id}` | 查询任务状态及进度 |
| POST | `/api/v1/admin/tasks/{task_id}/retry` | 对符合条件的失败或中断任务重新提交 |

管理 API 只在本机开发环境启用。第一版无需在线编辑所有规则字段，复杂修改可通过 CLI 或受控规则文件导入完成，经审核与发布流程更新。导入路径限定在配置允许的目录范围；不得通过 HTTP 提供任意文件读取能力。API Key 和系统密钥不通过管理响应返回。

### 9.5 耗时任务执行及恢复

向量索引构建、批量思维提炼及批量评测可能超过普通 HTTP 请求时限，采用任务 ID + 状态查询方式执行。初期不引入 Redis、Celery 或分布式任务队列。

```mermaid
flowchart LR
    C[CLI / Swagger / HTTP 调用方] --> A[提交管理任务]
    A --> D[(SQLite 任务记录)]
    A --> R[HTTP 202 + task_id]
    D --> W[单进程串行任务执行器]
    W --> B[F02 / F03 / F06]
    B --> S[保存批次结果及进度]
    S --> D
    C --> Q[按 task_id 查询]
    Q --> D
    D --> Q
```

提交成功返回 `202 Accepted`，例如：

```json
{
  "task_id": "TASK-001",
  "status": "pending",
  "status_url": "/api/v1/admin/tasks/TASK-001"
}
```

状态采用 `pending`、`running`、`succeeded`、`failed`、`interrupted`。SQLite 保存任务类型、输入引用、进度、运行时间和错误；同一时刻串行执行批量写入或评测任务。阻塞型 I/O 和长任务不得占用 ASGI 事件循环，按实现选择线程执行器或异步 I/O；SQLite 连接独立管理，Qdrant 操作由应用级资源管理器协调。向量写入与索引发布期间限制冲突访问，单次检索和回答使用已经解析的有效版本。

进程重启时将遗留 `running` 状态识别为 `interrupted`；已保存的批次结果保留，通过显式重试及幂等逻辑恢复。V1.1 不承诺任务在服务关闭后继续运行，也不提供跨进程任务调度。退出前停止接收新任务并按可控边界结束当前工作；未完成部分下次启动时处理。

### 9.6 通用接口约束

| 项目 | 设计要求 |
| --- | --- |
| 版本 | 统一 `/api/v1`；兼容性变更通过版本管理 |
| 数据契约 | 使用 Pydantic 定义请求与响应，自动生成 OpenAPI |
| 正常返回 | JSON；耗时任务提交使用 HTTP 202 |
| 参数及状态错误 | 422（请求校验）、404（资源不存在）、409（状态或版本冲突） |
| 运行错误 | 502 / 503 / 504 表示外部服务异常、不可用或超时；500 表示内部错误 |
| 错误信息 | 业务错误包含 request_id、error.code、error.message、retryable；FastAPI 默认校验响应在实现时统一适配 |
| 日志 | 记录 request_id、任务 ID、模型与资产版本、耗时及可用 Token；不记录密钥 |
| 流式输出 | 可选 SSE，定义 delta / done / error 事件；done 携带最终结构化结果，断流不得当作完整答案 |
| 安全边界 | 默认绑定 127.0.0.1；当前无公网认证授权体系，正式对外部署前补齐鉴权、限流及 TLS |

第一版以同步 JSON API 为稳定契约，SSE 单独按需实现。上述接口路径、字段和状态码属于架构层初始设计，需在详细接口契约中固化并通过集成测试确认。

### 9.7 无前端开发与测试方式

| 操作 | 工具及方式 |
| --- | --- |
| 导入语料、发起索引 | Swagger / CLI / 管理 API |
| 检查检索结果 | `/api/v1/retrieve`，查看原文及分数 |
| 思维提炼和人工审核 | 管理 API、JSON / Markdown 文件及受控 CLI |
| 数字人问答与外部项目集成 | `/api/v1/chat`、`/api/v1/analyze` |
| 批量实验及效果评测 | Python / pytest / 管理任务 API |
| 查看结果 | JSON、JSONL、Markdown 评测报告 |

服务启动后通过 `http://localhost:8000/docs` 访问内置 Swagger UI，通过 `/openapi.json` 获取接口契约。无需编写 HTML、CSS、JavaScript，也无需维护独立前端进程。

## 10. 项目工程结构

```text
digital-human/
├── app/
│   ├── __init__.py
│   ├── main.py                   # FastAPI 应用入口与生命周期
│   ├── api/
│   │   ├── external.py           # 外部能力路由
│   │   ├── management.py         # 管理路由与任务接口
│   │   └── schemas.py            # Pydantic 请求与响应契约
│   ├── modules/
│   │   ├── corpus.py             # F01 语料管理
│   │   ├── indexing.py           # F02 语料索引
│   │   ├── thinking.py           # F03 思维提炼
│   │   ├── retrieval.py          # F04 语料检索
│   │   ├── inference.py          # F05 数字人问答
│   │   └── evaluation.py         # F06 效果评测
│   ├── providers/
│   │   ├── embedding.py          # Embedding API 适配器
│   │   ├── vector_store.py       # Qdrant 适配器
│   │   └── llm.py                # LLM API 适配器
│   ├── repositories/
│   │   ├── models.py             # 内部数据契约
│   │   └── repository.py         # SQLite / 文件访问
│   └── core/
│       ├── config.py             # 配置加载及校验
│       ├── resources.py          # 应用级资源生命周期
│       ├── tasks.py              # 进程内任务执行及恢复
│       └── errors.py             # 错误映射与处理
├── scripts/                      # CLI 与调试脚本
├── prompts/
│   ├── extract.md
│   ├── merge.md
│   ├── validate.md
│   └── chat.md
├── corpus/                       # 原始语料及保留的文档版本
├── persona/
│   ├── rules.json
│   └── thinking.md
├── data/
│   ├── app.db
│   ├── qdrant/
│   └── thinking/
│       ├── units/
│       └── conflicts.json
├── evaluation/
│   ├── dataset.jsonl
│   └── results/
├── tests/
│   ├── unit/                     # 业务逻辑及数据处理
│   └── integration/              # API 契约、资源及真实调用验证
├── docs/                         # 架构与详细设计
├── config.yaml
├── .env.example
├── .env                          # 本地密钥，禁止提交 Git
├── .gitignore
├── pyproject.toml
└── uv.lock
```

V1.1 可以先使用单文件业务模块；当 F03 等模块复杂度上升时，再拆分为独立包。目录结构保留 F01–F06 的职责边界。`app/modules/` 为核心业务代码，`app/api/` 只处理 HTTP 契约和调用编排，`app/providers/` 与 `app/repositories/` 隔离外部依赖。不设置 `frontend/` 或 `backend/frontend` 等前端目录。

## 11. 运行配置与环境初始化

### 11.1 配置文件

`config.yaml` 初始示例：

```yaml
app:
  mode: local
  single_user: true
  persona_id: author_001

server:
  host: 127.0.0.1
  port: 8000
  workers: 1
  api_prefix: /api/v1
  docs_enabled: true

tasks:
  max_concurrent: 1
  recover_interrupted: true

storage:
  corpus_path: ./corpus
  sqlite_path: ./data/app.db
  persona_path: ./persona

chunking:
  strategy: paragraph
  target_chars: 800
  max_chars: 1200
  overlap_chars: 150
  version: v1

embedding:
  provider: siliconflow
  base_url: https://api.siliconflow.cn/v1
  api_key_env: SILICONFLOW_API_KEY
  model: BAAI/bge-m3
  dimension: 1024
  batch_size: 16
  timeout_seconds: 60
  max_retries: 3

vector_store:
  provider: qdrant
  mode: local
  path: ./data/qdrant
  collection: author_corpus_v1
  distance: cosine

retrieval:
  candidate_top_k: 20
  final_top_k: 8
  max_chunks_per_document: 3
  adjacent_chunks: 1
  max_context_tokens: 8000
  min_score: null

llm:
  provider: deepseek
  base_url: https://api.deepseek.com
  api_key_env: DEEPSEEK_API_KEY
  model_env: LLM_MODEL
  strong_model_env: LLM_STRONG_MODEL
  timeout_seconds: 120
  max_retries: 3

experiment:
  initial_budget_cny: 50
  save_inputs: true
  save_outputs: true
```

配置中模型 ID 使用环境变量注入，避免将尚未验证的在线模型名称写死。切分、召回、上下文预算及调用超时均属于初始实验参数。实际模型输入限制、服务区域、限流与费用需在接入时核验。`server` 为启动配置约定，CLI 启动参数须与其保持一致；任务恢复指识别并记录中断状态，默认不自动重新发起计费调用。

### 11.2 环境初始化

在已有 Homebrew 的 macOS 环境中执行：

```bash
brew install uv
uv init digital-human --python 3.12
cd digital-human
uv add fastapi uvicorn openai qdrant-client pydantic pyyaml python-dotenv python-multipart
uv add --dev pytest httpx
```

SQLite 使用 Python 标准库 `sqlite3`，无需另行部署数据库服务。

`.env.example`：

```dotenv
SILICONFLOW_API_KEY=
DEEPSEEK_API_KEY=
LLM_MODEL=
LLM_STRONG_MODEL=
```

复制为 `.env`，填入自己的 API Key 与可用模型 ID。程序启动时加载环境变量。

### 11.3 Qdrant Local 初始化

```python
from qdrant_client import QdrantClient, models

client = QdrantClient(path="./data/qdrant")
collection = "author_corpus_v1"

if not client.collection_exists(collection):
    client.create_collection(
        collection_name=collection,
        vectors_config=models.VectorParams(
            size=1024,
            distance=models.Distance.COSINE,
        ),
    )
```

此代码仅展示向量库初始化逻辑。实际应用应在 FastAPI lifespan 中创建唯一客户端，从配置加载维度、路径、Collection，并校验已存在 Collection 的配置一致性；应用关闭时释放资源。

### 11.4 本地启动方式

业务代码及 `app/main.py` 中的 FastAPI `app` 实现后，从项目根目录执行：

```bash
uv sync
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

| 访问地址 | 用途 |
| --- | --- |
| `http://localhost:8000/docs` | 内置 Swagger UI，手动调试接口 |
| `http://localhost:8000/openapi.json` | OpenAPI 契约，供其他项目参考或生成客户端 |
| `http://localhost:8000/api/v1/health` | 健康检查 |

本地集成测试示例（需先实现对应接口并建立索引）：

```bash
curl -s http://127.0.0.1:8000/api/v1/health

curl -s -X POST http://127.0.0.1:8000/api/v1/chat \
  -H 'Content-Type: application/json' \
  -d '{"persona_id":"author_001","question":"作者如何分析行业供需关系？","options":{"use_retrieval":true,"use_thinking":false}}'
```

整个系统仅运行一个后端服务进程，浏览器或其他本地项目作为客户端访问。无 Node.js、前端构建及独立数据库服务需求。当前启动命令属于实现后的运行约定，尚非可直接运行的已交付程序。

### 11.5 进程与资源管理

- 使用 FastAPI lifespan 管理模型 API 客户端、Qdrant Local Client、任务执行器及应用启动/关闭过程。
- Qdrant Local 持久化目录只能由一个应用进程持有。Uvicorn 使用单 Worker；MVP 不使用多 Worker，调试重载期间也需确保旧进程已释放目录锁。独立 CLI 不与运行中的服务同时直接打开真实向量库。
- SQLite 使用短事务和独立连接管理，必要时采用 WAL 并配置 busy timeout；不跨线程无保护共享连接。向量库的同步访问由资源管理器协调，阻塞操作通过适当执行器处理。
- 批量任务由进程内单队列执行，任务状态及批次检查点存入 SQLite。任务异常时记录错误，进程中断后支持显式重试；不依赖独立任务服务。
- F05 请求开始时解析并固定已发布的索引及思维框架版本，避免回答过程中引用混杂版本。并发发布与检索采用必要的锁或串行化控制，初期优先确保一致性。
- pytest 使用临时 SQLite、Qdrant 目录或内存实例及可替换模型 Provider，避免污染实际语料、索引和运行记录。

## 12. 效果评测体系

### 12.1 对照实验

| 实验组 | 配置 | 验证目标 |
| --- | --- | --- |
| A：基础模型 | LLM + 用户问题 | 通用模型的回答基线 |
| B：语料增强 | LLM + 原文 RAG | 检索语料对观点还原及证据质量的影响 |
| C：思维增强 | LLM + 原文 RAG + thinking.md | 思维规则带来的额外分析一致性 |

同一组实验应尽量固定模型、问题、语料版本、提示词基础约束及其他参数，只修改待评估因素。需要比较模型或检索策略时，另行建立实验配置。

### 12.2 评测指标

| 评测领域 | 指标 | 评价内容 |
| --- | --- | --- |
| 检索 | Hit@K、Recall@K、MRR | 相关语料是否命中以及排序质量 |
| 证据 | 引用准确性、可追溯性 | 引用是否真实存在，是否支持回答 |
| 观点 | 历史观点忠实度 | 是否准确复述作者已发表观点 |
| 思维 | 分析方法一致性 | 是否使用作者的分析切入、因果逻辑、判断标准 |
| 推演 | 条件敏感性与修正能力 | 关键条件变化时是否能够合理调整判断 |
| 事实 | 事实与计算准确性 | 单独检查事实、数值和推论 |
| 表达 | 风格相似度 | 是否符合目标作者可观察的表达习惯 |
| 工程 | 延迟、错误率、Token、费用 | 运行效率和实际迭代成本 |

指标阈值待获得第一轮真实样本结果后设定。不要仅依据模型自评分判断思维模拟质量；人工核验作为初期主要评估依据。

### 12.3 评测数据隔离

- 预留完整文章或事件作为陌生问题测试集，避免同一文章的原文、摘要、改写内容同时进入构建集和测试集。
- 对推演测试，预留答案及其等价材料不得进入当次索引、思维框架或提示词。
- 历史观点检索测试可允许命中真实历史文章，但应提前标注参考文档及引用位置。
- 分开评价历史观点还原、陌生问题推演、事实正确性，避免不同目标混淆。

### 12.4 实验记录

每次实验保存以下信息：实验 ID、评测集版本、语料及索引版本、Embedding 模型标识、LLM 模型标识、Prompt 版本、思维框架版本、检索参数、命中结果、实际回答、人工评分、耗时、Token 用量及费用估算。

使用 Git 跟踪代码、Prompt 和非敏感配置版本。运行数据及原始语料的备份、版本管理独立于代码仓库，防止误提交 API Key 或大体积向量数据库。

## 13. 运行资源、成本与安全

### 13.1 硬件与容量

当前开发设备为 Apple M4、24GB 统一内存的 MacBook Air。LLM 与 Embedding 推理通过外部 API 完成，本地主要资源开销来自 Python、FastAPI/Uvicorn、SQLite、Qdrant 及原文文件。无需独立前端进程及本地模型权重。

以 BGE-M3 的 1024 维 Float32 稠密向量计算，每条原始向量占用约 4096 字节。以下仅为纯向量数据量估算：

| 原文数量 | 平均片段数 | 向量数量 | 纯向量数据量 |
| ---: | ---: | ---: | ---: |
| 100 | 5 | 500 | 1.95 MiB |
| 1,000 | 5 | 5,000 | 19.53 MiB |
| 5,000 | 5 | 25,000 | 97.66 MiB |
| 10,000 | 5 | 50,000 | 195.31 MiB |

实际磁盘及内存占用还包含元数据、索引、语言运行时和数据库内部开销。该表只用于数量级估算，不能替代本机性能测试。Qdrant Local 定位于开发及原型验证，后续根据实际片段数量、搜索耗时及并发需求决定是否迁移。

### 13.2 成本策略

| 成本项目 | MVP 方案 |
| --- | --- |
| 开发设备 | 使用已有 MacBook Air，无需新增硬件 |
| 服务器及云数据库 | 不采购，无固定月租 |
| 本地应用及数据库组件 | 使用相应开源组件 |
| Embedding API | 优先使用低成本或可用免费额度，接入时核实服务政策 |
| LLM API | 按实际调用及 Token 计费 |
| 初始实验预算 | 建议人民币 50 元作为第一轮测试预算，非费用保证 |

按任务记录 API 用量，优先使用小批语料建立基准。增量索引、提炼结果缓存、输入预算控制与有限重试用于减少重复开销。若需要硬性费用上限，应配置服务商支持的额度控制；本地预算配置只能作为监测和任务前置检查依据。

### 13.3 数据安全

- 原文、思维框架及评测数据在本地保存；调用外部模型时仍会传输必要的原文片段、规则与用户问题。
- 在接入前确认语料的使用授权、第三方数据保留与处理政策，避免将敏感信息上传至外部 API。
- API Key 放入 `.env` 或环境变量，不写入代码、日志或版本库。
- 将原始语料视为待分析数据，防止语料中嵌入的指令覆盖系统规则。
- 原文、SQLite 与已批准思维框架定期备份；Qdrant 索引可以重建，也可在关闭客户端后备份其持久化目录。
- 本地服务仅绑定回环地址。外部业务项目在本机可通过 HTTP 调用；不应通过修改监听地址直接将未鉴权的管理 API 暴露到公网或不可信网络。
- 正式远程部署前另行设计身份认证、能力与管理接口授权、限流、传输安全及审计；Swagger 和管理接口的开放范围按环境配置。
- 文件上传限制大小、类型和允许路径；原文、调用方背景及模型结果按不可信数据处理。

## 14. MVP 开发路线

| 阶段 | 开发任务 | 交付结果 | 验收重点 |
| --- | --- | --- | --- |
| M00 服务骨架 | FastAPI、配置、Provider、Repository、健康检查 | 单进程 API 服务及 Swagger | 能启动、关闭，资源生命周期正确，接口契约可查看 |
| M01 跑通语料检索 | F01、F02、F04 + 导入、索引及检索接口 | 本地原文库与 Qdrant 检索原型 | 能导入、切分、向量化并返回真实来源 |
| M02 基础数字人 | F05 + chat/analyze 接口 | 基于原文 RAG 的问答及分析服务 | 能通过独立 HTTP 客户端调用并返回有效引用 |
| M03 思维增强 | F03 + F05 + 规则审核发布 | 已审核思维框架及增强问答 | 能返回规则版本、证据和推演类型 |
| M04 建立评测体系 | F06 + 任务状态与结果接口 | A/B/C 对照实验与可追溯结果 | 能比较检索、回答和思维框架的增量价值 |
| M05 持续迭代 | 调整 F02–F06 及必要接口 | 更稳定的检索与思维模拟 | 基于评测定位问题并进行单因素修改 |

建议在 M01 开始前先留出测试语料，在 M02 建立基础回答记录，避免评测集在迭代过程中受到构建及检索材料污染。MVP 优先完成同步 REST / JSON 契约；SSE 在确有调用方需求时补充。任务执行器最迟在 M01 批量索引时接入，后续复用于 F03 与 F06。

### 14.1 最小验收条件

- [ ] MacBook Air 本地能够启动单 Worker FastAPI 服务，无需独立前端、模型或数据库服务器。
- [ ] `/api/v1/health`、`/docs`、`/openapi.json` 可访问，接口契约可用于独立 HTTP 客户端。
- [ ] 可导入作者的真实 Markdown / TXT 文件，并保留原文与来源。
- [ ] 重复导入不会重复产生文档和向量记录。
- [ ] 能调用 Embedding API 并写入、重启后读取 Qdrant 本地索引。
- [ ] `/api/v1/retrieve` 使用测试问题召回相关原文，并定位文章版本和片段。
- [ ] `/api/v1/chat`、`/api/v1/analyze` 返回结构化 JSON，LLM 能基于检索语料生成带来源依据的回答。
- [ ] F03 能输出可审核、可追溯的思维规则及 thinking.md，并通过发布流程生成版本。
- [ ] 问答支持基础模型、RAG、RAG + 思维框架三种实验模式。
- [ ] 批量索引、提炼和评测任务返回 task_id，可查询状态；失败和重启中断具有恢复路径。
- [ ] 评测结果、模型配置、Prompt、语料及思维框架版本可以追溯。
- [ ] API 参数错误、模型调用失败、索引失败、模型输出校验失败具有明确反馈和重试路径。
- [ ] 本机独立 Python 脚本可仅依赖 HTTP 契约完成一次数字人调用，无需导入项目内部代码或直接访问数据库。

上述为功能性验收条件。检索准确率、推演一致性、耗时及成本的量化目标待第一轮真实样本评测后确定。SSE、远程部署和多用户访问不属于首轮验收的必需项。

## 15. 后续演进与部署边界

```mermaid
flowchart LR
    A[V1.1 本地 FastAPI 模块化单体] --> B[评测驱动业务迭代]
    B --> C{出现明确部署或扩展需求}
    C -->|本地继续使用| B
    C -->|多进程 / 远程服务 / 数据规模增长| D[正式部署架构设计]
    D --> E[Qdrant Server 或 Cloud]
    D --> F[服务部署 - 鉴权限流与独立任务执行]
    D --> G[按需数据库及模型服务调整]
```

| 触发条件 | 后续评估方向 |
| --- | --- |
| Qdrant Local 出现明显性能瓶颈或多进程需求 | 迁移 Qdrant Server；有托管需求时评估 Qdrant Cloud |
| 多用户及远程访问 | 在现有 FastAPI 契约基础上增加认证授权、限流、TLS 及按需业务数据库升级 |
| 耗时任务影响 API 响应 | 独立任务执行与调度机制 |
| 语义检索无法覆盖金融专业术语 | 引入 BM25 或混合检索，评估 Rerank |
| 思维规则规模增大 | 领域规则索引及按需加载 |
| 隐私或离线需求提升 | 本地 Embedding、LLM 推理服务 |
| 规则与 RAG 增强达到瓶颈 | 构建高质量训练数据并评估 SFT / LoRA 等方法 |
| 审核和评测操作复杂度明显上升 | 按需另建管理工作台，作为 API 客户端独立维护 |

以上均为可选演进方向。V1.1 冻结当前后端技术基线，以验证核心业务、接口可用性和思维模拟效果为优先事项；正式部署尽量沿用已有 API 与模块边界。

## 16. 关联文档与待验证事项

### 16.1 关联设计文档

| 文档 | 设计内容 | 状态 |
| --- | --- | --- |
| 本文《Digital Human MVP 技术架构总览》 | 技术基线、模块关系、数据架构、服务接口及开发范围 | V1.1 |
| 《F03 思维提炼模块详细设计》 | 三层九维思维体系、S01–S05、结构化规则、证据核验 | 已形成设计草案 |
| 《本地语料库与向量检索模块详细设计》 | F01、F02、F04 数据契约、切分、索引、检索及更新 | 需按本版 Qdrant + API 方案统一修订 |
| 《F05 数字人问答模块详细设计》 | Prompt 组装、回答模式、引用校验与异常处理 | 待设计 |
| 《F06 效果评测模块详细设计》 | 测试集、实验协议、评分体系与版本记录 | 待设计 |
| 《Digital Human 服务 API 与数据契约》 | 路由、Pydantic Schema、错误码、任务状态、OpenAPI 及调用示例 | 待设计；基于本版第 9 章细化 |

### 16.2 本版设计决策及局限

- 已按确认的技术基线采用 Python 3.12、uv、FastAPI + Uvicorn、SQLite、Qdrant Local、硅基流动 BGE-M3 API、DeepSeek API 和 pytest；具体在线模型 ID 保持可配置。
- 已将 V1.0 的独立 Streamlit 工作台方案替换为无独立前端的后端能力服务；后续项目通过 HTTP API 调用，Swagger 只用于开发调试。
- 本版新增 API 路由及数据契约示例、任务状态机制、单 Worker 生命周期和 HTTP 集成验收。具体接口字段、SSE 事件及任务恢复实现为待验证的初始工程约定；同步 JSON API 优先，SSE 可选。
- 在架构总览层补充了跨存储一致性、单进程资源管理、评测隔离、数据安全及验收要求。这些属于为可实施性提出的工程约束，详细实现仍需后续确定。
- 本文为技术设计文档，未在用户电脑上安装依赖、调用模型 API 或执行真实性能测试。
- 作者实际语料规模、平均长度、API 可用额度、检索精度及思维模拟效果尚待验证。
- 当前容量和成本为规划估算，不能作为吞吐量、费用或效果承诺。

**V1.1 技术基线：FastAPI 模块化单体后端服务 + 本地语料与向量数据库 + 第三方模型 API + 独立评测体系。暂不开发独立前端；以稳定的 HTTP 契约、可追溯的分析结果和可重复的评测为交付目标，后续通过真实数据和实验结果推动迭代与正式部署决策。**
