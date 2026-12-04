---
name: cjw-xueqiu-daily-monitor
description: 抓取、归档和汇总雪球、微信公众号、微博等平台文章；抓取后自动预处理、比较历史判断，更新或创建所属知识库的 Timeline。也用于增量补抓或重新整理已保存原文。用户提供链接时只处理本次输入，不合并默认账号；明确只抓取时跳过后处理。
---

# 文章抓取、预处理与 Timeline 整理

面向指定链接或已配置账号的单轮抓取与知识整理流程。

使用这个 skill 时，先判断输入模式。只有默认配置模式才从 `EXTEND.md` 读取各平台启用项；用户提供链接时，以本次链接为唯一抓取输入。每次手动启动执行一轮抓取，在同日重跑时复用既有状态，并基于已保存的原始文本生成每位作者的 Markdown 汇总。

`EXTEND.md` 是默认抓取项和运行偏好的唯一配置来源，包括输出根目录等运行偏好。主流程文档不得另行定义与 `EXTEND.md` 冲突的固定路径。

抓取后默认开启 Timeline 预处理、更新与自动建页；满足至少三个可追溯时间点等成页条件时直接创建，不限于现有主题。脚本准备证据和安全写入，调用本技能的 Agent 负责阅读原文、比较历史、生成修改计划并执行发布，不得把“已生成处理清单”视为完成。

## 输入模式路由（第 0 步）

在读取或展示默认账号之前，先按用户本次输入选择一个模式：

1. **本次输入模式**：用户提供一个或多个文章、帖子、主页或历史页链接时，只处理这些链接。不要加载、询问、追加或抓取 `EXTEND.md` 中其他平台的默认启用项。
2. **默认配置模式**：只有当用户明确说“抓取默认配置”或同义表达时，才读取 `EXTEND.md` 中雪球、微博、微信公众号及其他已配置平台的全部 `enabled` 项，并对每个平台执行一轮抓取。“抓取默认配置”本身即为对这些启用项的确认，不再重复询问是否按默认账号抓取。
3. **未明确模式**：用户既未提供链接，也未明确要求默认配置时，才进入原有的配置确认流程。

如果同一请求同时出现链接和“默认配置”，默认采用本次输入模式；只有用户明确要求“链接和默认配置都抓取”时才合并两类输入。

## 范围边界

本技能覆盖原文抓取和所属知识库的 Timeline 后处理：

- 账号配置与操作者确认
- 目标日期解析
- 同日重跑识别与去重
- 原始文件和汇总输出要求
- 原文预处理、主题归组、历史比较及 Timeline 自动更新／建页

也支持微信公众号抓取：用户提供一个或多个 `mp.weixin.qq.com/s...` 文章链接时，使用 `scripts/extract_wechat_articles.mjs` 提取结构化 JSON；用户提供可访问的公众号主页/历史消息页面时，使用 `--history-url` 先发现文章链接，再复用现有保存流程写入原始 `.txt` 文件。

当任务需要访问主页、复用登录态、进行页面交互或从雪球页面提取内容时，必须使用本 skill 自带的浏览器访问层：

- `scripts/start_automation_chrome.sh`：启动或复用固定自动化 Chrome/CDP 实例
- `scripts/extract_xueqiu_posts.mjs`：通过本地 CDP 连接访问雪球页面并提取结构化 JSON

这个 skill 现在自带浏览器访问能力，不再依赖外部浏览器访问 skill。

## 工作流

```text
- [ ] 第 0 步：判定本次输入模式
- [ ] 第 1 步：预检 `EXTEND.md` 并确认任务输入
- [ ] 第 2 步：确认目标日期和运行模式
- [ ] 第 2.5 步：实际抓取前识别抓取数量与风控风险，必要时自动降频
- [ ] 第 3 步：按输入范围和平台逐项执行一轮抓取
- [ ] 第 4 步：同日重跑时复用既有状态
- [ ] 第 5 步：基于已保存的原始文本生成 Markdown 汇总
- [ ] 第 5.5 步：预处理原文、比较历史并更新或自动创建 Timeline
- [ ] 第 6 步：分别报告抓取、汇总和 Timeline 处理结果
```

## 第 1 步：预检

### 1.1 读取 `EXTEND.md` ⛔ 阻塞项

第 0 步选择默认配置模式时：

- 读取 `EXTEND.md` 中各平台的全部 `enabled` 项
- 列出本轮将处理的平台、账号或链接、日期规则和输出偏好
- 直接继续预检，不再要求用户重复确认默认账号

第 0 步选择本次输入模式时：

- 只校验本次提供的链接
- 不列出、不询问、不追加 `EXTEND.md` 中的默认账号或链接
- 只从 `EXTEND.md` 读取输出根目录、日期规则和运行环境等非输入配置

只有第 0 步无法判定输入模式时，才执行原有确认流程：

- 读取 `EXTEND.md`
- 列出当前启用账号、禁用账号、URL、备注、手动规则、日期规则和输出偏好
- 询问用户是否需要补充或更正配置
- 提供标准确认选项：
  - `1. 需要补充或更正配置`
  - `2. 不需要修改，按指定日期抓取 YYYY-MM-DD`
  - `3. 不需要修改，按今天抓取`

在用户明确确认其中一个允许结果，或 `EXTEND.md` 更新完成之前，不要继续。

完整流程见：[references/workflow.md](references/workflow.md#step-1-pre-check)

### 1.2 校验任务输入与环境

确认：

- 默认配置模式至少存在一个有效的 `enabled` 项，各平台启用项的 URL 与其平台类型匹配
- 本次输入模式至少存在一个有效链接；不要求 `EXTEND.md` 中存在启用账号
- 目标日期是明确的，或选项 `3` 已经被解析成绝对日期

在进入任何雪球页面抓取前，必须先确认浏览器环境可用。

如果配置或环境不完整，停止执行并要求用户先修正。

### 1.3 浏览器自动检测与启动

在调用 `scripts/extract_xueqiu_posts.mjs` 前，必须先检测固定自动化 Chrome/CDP 实例是否可用，并将其作为后续抓取复用的 `自动化专用 Chrome 实例`。

macOS 上该实例必须使用 Chrome for Testing 或 Chromium；启动器与提取器共用 [scripts/automation_browser.mjs](scripts/automation_browser.mjs) 的选择与校验逻辑，不得新启动日常 Google Chrome，也不得在专用浏览器缺失时回退。新实例默认使用 `scripts/.xueqiu-automation-profile`；旧 `scripts/.xueqiu-chrome-profile` 保留，不自动复制或降级打开，首次使用新目录可能需要重新登录。专用浏览器在后台启动，登录和人工验证仍在专用窗口完成。

如重试后仍失败，必须停止当前任务，并将该项记录为待人工跟进。
完整流程见：[references/workflow.md](references/workflow.md#step-1-pre-check)




## 第 2 步：确认运行模式

判断本次启动属于：

- 当天首次抓取，或
- 必须复用既有当日输出的同日重跑

如果用户选择了 `3. 不需要修改，按今天抓取`，必须在判断运行模式前先把 `today` 解析成当前绝对日期。

使用现有的作者-日期目录，尤其是 `state.json`、`task.log` 和已保存的原始 `.txt` 文件，作为判断是否重跑的事实来源。

完整流程见：[references/workflow.md](references/workflow.md#step-2-choose-date-and-run-mode)

## 第 2.5 步：抓取数量与风控预检

进入详情页实际抓取前，先完成候选发现并统计本轮抓取数量。数量预检只是风险估计，不保证平台一定触发或不触发风控，但可以避免用高频、固定节奏连续访问大量详情页。

- 默认使用 `--request-pacing auto`。
- 候选详情页少于 15 篇时，按现有正常节奏执行。
- 候选详情页达到 15 篇时，按高风险任务处理：详情页之间增加 4–8 秒随机间隔；每抓取 10 篇再增加 30–60 秒随机冷却。
- 操作者可用 `--request-pacing cautious` 主动启用谨慎节奏；只有明确判断当前环境安全时才使用 `normal` 跳过自动降频。
- 必须先记录抓取数量、风险等级和采用的节奏，再开始打开详情页。

完整流程见：[references/workflow.md](references/workflow.md#step-25-estimate-capture-volume-and-choose-pacing)

## 第 3 步：抓取

每次手动启动只执行一轮抓取。

- 默认配置模式：按平台处理 `EXTEND.md` 中全部 `enabled` 项
- 本次输入模式：只处理第 0 步保留的本次链接列表
- 除非用户明确要求合并，否则不得把两种模式的输入放进同一轮任务

- 第 3 步必须 `复用第 1.3 步` 已准备好的 `自动化专用 Chrome 实例`
- 第 3 步必须复用第 2.5 步的抓取数量与节奏计划，不得在高风险任务中恢复为固定高频访问
- 使用 `scripts/extract_xueqiu_posts.mjs` 处理主页访问、页面交互、登录态复用、验证页自动尝试与人工回退，以及帖子内容提取
- 使用 `scripts/task_store.py` 处理状态、去重和日志
- 只处理目标日期的帖子
- 保存原始 `.txt` 文件和日志
- 不要启动自动循环或按小时扫描

### 平台模板动态过滤（保存前执行）

- 对所有本轮来源，在确认完整正文后、长短文分类及保存前，识别平台／App 自动生成的模板动态。仅当可核验正文全部为预约、开播提醒、分享等平台固定提示或操作按钮文案，没有作者独立文字、观点或有效资料时跳过。例如仅有“点击预约按钮，不错过直播”的动态不保存，不收入短文合集，不进入后处理。
- 不能只凭出现“直播”“预约”“分享”或正文短就过滤。作者自行撰写的直播说明、主题介绍、观点、文字稿，以及模板提示之外存在作者补充的动态均保留完整原文。图片／视频可能承载作者内容或来源不明确时，不判为模板垃圾；按完整性规则处理并报告待核实。
- 动态中的链接文章须独立核验；模板外壳符合跳过条件，不代表所链接的有效文章也应跳过。继续按原有日期、来源与完整性要求处理文章。
- 跳过项在该作者现有任务日志追加 `post_skipped`，记录 `reason=platform_template`、平台、实际账号、URL／内容ID、可得的发布时间、正文版本哈希及命中的模板依据；不记为抓取失败或成功保存。报告单列“平台模板过滤数”，并从符合条件、新增长文／短文和合集计数中排除。只过滤后没有短文时不创建空合集；明确报告过滤结果，不称账号无帖。
- 重跑按来源身份和正文版本识别已跳过项，正文修订须重新判断；不得仅按ID永久屏蔽。已有原文和合集不自动删除或改写。

## 第 4 步：同日重跑

同日重跑只能做增量补抓。

- 读取现有作者-日期输出目录
- 优先复用 `state.json`，只有在需要手动重建状态时才回退到已保存的原始 `.txt` 文件
- 只保存新发现的帖子
- 不要覆盖已有原始文件
- 同一帖子内容修订时保存独立版本，并重新整理受影响主题；同版本重跑不重复插入。

完整流程见：[references/workflow.md](references/workflow.md#step-4-same-day-rerun)

## 第 5 步：生成汇总

当某个作者当天的抓取已经足够完整后：

- 从已保存的原始 `.txt` 文件准备作者输入
- 构建 `references/workflow.md` 中定义的作者汇总提示词
- 将最终 Markdown 与中间文件分开保存

汇总格式见：[references/summary-format.md](references/summary-format.md)

每份最终作者汇总都必须保留 `总观点` 和 `分观点` 这两个必需章节。

## 第 5.5 步：Timeline 后处理（默认开启）

必须读取并执行 [references/timeline-processing.md](references/timeline-processing.md)。从保存入口返回的 manifest 开始，或对已保存原文执行 `scripts/timeline_postprocess.py prepare`；完成原文核对、既有主题检索、跨日期候选合并和历史比较后，生成 plan 与候选全文，再执行 `apply`。

- `EXTEND.md` 已开启后处理、更新已有页和自动建页；知识库按配置映射或用户明确指定，不跨库猜测。
- 只有本地原文可作证据，不能仅分析 summary；原文在库外时先归档，不修改旧原文。
- 保留已有页面结构和人工内容，采用增量插入；未达到新建门槛的主题记录为候选，后续自动评估。
- 明确“只抓取／不整理”时传 `--capture-only`；重新整理已保存资料不需要联网。
- 未知归属、正文缺失、校验失败、写入冲突和待收尾结果须报告；不把 AI 整理完成标为人工已读。
- 不恢复 view 或 reading_queue，不顺带创建其他类型知识页。

## 第 6 步：收尾

需要汇报：

- 目标日期
- 已处理作者数量
- 输出根目录
- 每位作者的汇总文件位置
- 每位作者的 processing 目录
- 仍需人工跟进的失败项
- Timeline 新增／更新页、候选积累、无变化、待补全、失败或待收尾项；必须完成 apply 或明确记录未完成原因。

## 输出目录

抓取、汇总及中间产物组织在 `EXTEND.md` 的 `preferred output root` 下；归档来源和最终 Timeline 使用该文件的知识库配置。

```text
{output-root}/
└── {yyyymmdd}/
    ├── {author}/
    │   ├── *.txt
    │   ├── state.json
    │   ├── task.log
    │   ├── processing/
    │   └── summary.md
```

详细规则见：[references/output-layout.md](references/output-layout.md)

如存在中间分析产物，必须放在 `{yyyymmdd}/{author}/processing/` 下。

## 不要这样做

- 不要在普通手动 skill 调用中循环启动；但允许 Codex cron 自动化按配置单轮执行
- 不要假设存在调度系统
- 不要把同日重跑当作全新任务
- 不要把中间文件混放在 `{yyyymmdd}/{author}/summary.md` 旁边
- 不要声称存在超出当前汇总启发式范围的 `spec` 匹配能力
- 不要在登录、页面、保存或风控失败后静默继续

## 站内 API 抓取通道（批量或历史回溯）

页面逐篇浏览只适合当日少量帖子。当需要「某个账号的全部帖子」或一次性回溯几十篇时，改用站内 JSON 接口，在已登录页面上下文里同源 `fetch`，可显著降低风控风险：

1. `scripts/extract_xueqiu_timeline_api.mjs --user-id UID --max-pages N --output-file F`
   调用 `/v4/statuses/user_timeline.json`，分页拿全量时间线（id、title、created_at）。
   时间线里的 `text` 会被截断到约 220 字，**不能直接当全文**。
2. `scripts/extract_xueqiu_status_detail.mjs --ids-file F --output-file F --delay-min 3500 --delay-max 7000`
   对筛选出的 id 调 `/statuses/show.json?id=...` 取未截断全文。

两个脚本都复用 `自动化专用 Chrome 实例`（默认 9333），必须先确认 CDP 可用。

数十篇规模仍按第 2.5 步处理：详情页间隔保持 3–7 秒随机延迟，不要压成固定高频。

## 参考资料

| File | Purpose |
|------|---------|
| [EXTEND.md](EXTEND.md) | 手动账号配置与任务启动确认来源 |
| [scripts/extract_xueqiu_timeline_api.mjs](scripts/extract_xueqiu_timeline_api.mjs) | 分页拉取账号全量时间线（文本被截断） |
| [scripts/extract_xueqiu_status_detail.mjs](scripts/extract_xueqiu_status_detail.mjs) | 按 id 批量取帖子未截断全文 |
| [references/workflow.md](references/workflow.md) | 详细操作流程 |
| [references/output-layout.md](references/output-layout.md) | 输出根目录和目录层级规则 |
| [references/summary-format.md](references/summary-format.md) | 必需的 Markdown 汇总结构 |
| [references/error-policy.md](references/error-policy.md) | 失败处理与停止条件 |
| [references/file-layout.md](references/file-layout.md) | 原始文件命名和单文件内容格式 |
| [references/timeline-processing.md](references/timeline-processing.md) | 默认启用的证据预处理、主题比较、自动建页及发布协议 |
| [scripts/timeline_postprocess.py](scripts/timeline_postprocess.py) | prepare / apply；原文归档、候选状态、校验与安全写入 |
| [scripts/start_automation_chrome.sh](scripts/start_automation_chrome.sh) | 启动固定自动化 Chrome/CDP 实例 |
| [scripts/extract_xueqiu_posts.mjs](scripts/extract_xueqiu_posts.mjs) | 通过本地 CDP 访问雪球主页并提取结构化帖子 JSON |
| [scripts/extract_wechat_articles.mjs](scripts/extract_wechat_articles.mjs) | 从微信公众号文章链接提取结构化文章 JSON |
| [scripts/task_store.py](scripts/task_store.py) | 状态与去重工具 |
## Weibo Extension

This skill also supports 微博 homepage capture through `scripts/extract_weibo_posts.mjs`.
Saved raw files are Markdown documents that later feed `summary.md`.

## Daily Brief Extension

After the per-author summaries are complete for one target date, also write one date-level brief to `{yyyymmdd}/daily_brief.md`.
This brief must be based on the current saved articles for that date and should follow the structure reference in `demo.md`.
Keep the existing per-author `summary.md` outputs unchanged; `daily_brief.md` is an additional whole-day synthesis.


## 技能变更记录

修改本技能的说明、模板、references、脚本或其他随附文件后，在同目录 [log.md](log.md) 追加记录，写明日期、版本（或未设版本号）、修改原因、涉及文件、具体变更和验证结果。保留已有记录；未经核实不补写历史，不把技能运行生成的业务报告当作技能变更。若调整版本号，记录旧版本 → 新版本；未调整时明确写“版本号不变”。
