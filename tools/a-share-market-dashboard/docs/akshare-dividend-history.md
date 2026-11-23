# 中证红利 AKShare 日线接口

2026-11-16：红利信号策略页从固定示例改为读取已收盘日线，基于日线计算 MA、Wilder RSI 与 ΔRSI。固定指数为中证红利000922，切换其他分析标的不改变本卡片。

## 调用

```http
GET /api/dividend-index-history?code=000922
GET /api/dividend-index-history?code=000922&refresh=1
```

接口返回日线，技术指标由前端同一套策略计算器计算，以便参数修改后即时重算。它不直接提供上游网站的预计算RSI，也不获取股息率或国债收益率。

code可省略，默认000922；refresh可省略，默认0。仅允许上述参数且每项唯一，其他标的、任意上游URL或非法参数返回400。

| 字段 | 含义 |
| --- | --- |
| instrumentId / symbol | 000922 / sh000922 |
| provider / sourceKey / source | akshare、tencent或sina、中文来源 |
| status | updated读取成功；cached刷新失败但有历史缓存；missing没有可用数据 |
| data | 按日期升序排列的date、close数组 |
| firstDate / lastDate | 实际返回的首末收盘日期，不以抓取时间代替 |
| fetchedAt | 最近一次成功读取时间，含时区 |
| lastAttemptAt | 最近一次尝试读取时间 |
| cacheHit | 是否复用缓存 |
| warnings | 上游切换、缓存保存失败等信息 |

updated和cached返回200，missing返回503。updated表示请求及校验成功，不承诺上游已公布最新交易日。页面显示实际日期；盘中不使用尚未收盘的当天K线。

## 来源与缓存

优先腾讯，失败后使用新浪。当前固定AKShare1.19.1使用stock_zh_index_daily_tx、stock_zh_index_daily；适配层也兼容存在index_zh_daily_tx、index_zh_daily_sina的新命名。腾讯请求近六个自然年的历史；切换源时整体使用单一来源，不拼接两家收盘。

每个上游工作进程最多25秒。成功缓存10分钟，失败短暂缓存30秒；refresh=1跳过缓存时效。日期异常、同日价格冲突、非正数或非有限价格拒绝更新；丢弃未来日期及北京时间15:15前的当日日线。已有缓存时拒绝最新日期倒退、历史长度明显缩短。这里检查周末，不补造缺失交易日或节假日记录。

缓存独立保存在data/红利信号/中证红利AKShare日线.json，使用临时文件原子替换；失败保留上次成功文件及读取时间。未覆盖旧图表日线、每日Excel、评分记录或Tushare路由。

运行环境优先使用AKSHARE_PYTHON指定的解释器，其次项目.venv-akshare，最后服务当前Python；AKShare仅在工作进程中导入。本机已使用项目环境实测，无需Token。新机器可在项目目录执行：

```bash
python3 -m venv .venv-akshare
.venv-akshare/bin/python -m pip install -r requirements-akshare.txt
```

## 页面行为

- 进入红利信号策略页读取日线；“刷新数据”强制更新，并重新读取已有估值记录。请求中按钮禁用，失败可再次刷新。
- 01中的MA周期与评分RSI周期即时重算；03的ΔRSI固定使用Wilder RSI(14)，买卖回看N、阈值独立配置。N按有效日线条数回看，不按自然日减日期。
- 技术确认均线按各自配置周期计算连续两日状态。启用规则之间仍为OR，综合温区门槛保持原规则。
- 股息率、国债使用现有记录，分别显示日期；日期与指数收盘未对齐、请求进行中或刷新失败，暂停输出确认交易信号。历史不足不填零、不回退固定示例。
- 参数仍只保存在当前浏览器，尚未应用每日任务；页面不下单、不记录首笔交易。

## 验证

2026-11-16本机真实请求：腾讯1458条，覆盖2020-11-11至2026-11-16，末日收盘5589.29；默认RSI(14)55.2966598749，ΔRSI_1为8.2444873147，MA250偏离率−0.0275293694%。估值记录股息率和国债日期均为2026-11-11，页面据此显示待核对。

8项Python专项测试、24项策略计算测试通过；独立Chrome for Testing验证实际端点数据、参数联动、强刷失败保留读取时间、阻止确认、恢复、桌面和390px手机布局，无脚本异常。证据在.impeccable/review/dividend-temperature/akshare-live-verification.json及对应截图。

扩展回归：local_proxy加新接口合计70项，69通过、1项历史监控文件404；用HEAD版本local_proxy单独运行相同用例也出现同一404。build.test.mjs为35/43通过，失败集中于旧报告路径、既有页面断言及单文件2MB限制；该轮构建约2.13MB，最终构建约2.31MB。构建执行、单文档及运行脚本可解析检查通过。本次未修改这些无关测试的断言或数据文件。

```bash
python3 -m unittest tests.test_akshare_dividend_history
node --test tests/dividend-temperature.test.mjs
npm run build
```
