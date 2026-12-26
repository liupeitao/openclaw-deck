# 开发与验证

[返回项目首页](../README.md) · [使用指南](usage.md) · [快捷键](keyboard.md)

## 构建

预编译版本可直接启动。开发时建议用 Node.js 24。在仓库根目录安装锁定的依赖，执行类型检查、构建和单元测试。`npm run build` 会更新仓库跟踪的 `dist/`。

```bash
npm ci --ignore-scripts
npm run build
npm test
```

## 浏览器与网关验证

浏览器脚本使用 Playwright。下面以 Linux 安装路径为例，按实际情况设置 Chrome 和 FFmpeg 路径。集成测试还依赖能从 PATH 启动的 OpenClaw CLI。请在独立测试环境中运行。

```bash
CHROME=/opt/google/chrome/chrome npm run scroll-map
CHROME=/opt/google/chrome/chrome npm run academy
CHROME=/opt/google/chrome/chrome npm run bounties
CHROME=/opt/google/chrome/chrome npm run range
CHROME=/opt/google/chrome/chrome npm run codex
CHROME=/opt/google/chrome/chrome npm run cache
CHROME=/opt/google/chrome/chrome npm run bench:reopen
CHROME=/opt/google/chrome/chrome npm run bench:profile
CHROME=/opt/google/chrome/chrome npm run bench:search
CHROME=/opt/google/chrome/chrome npm run bench:performance
CHROME=/opt/google/chrome/chrome npm run bench:render
CHROME=/opt/google/chrome/chrome FFMPEG=/usr/bin/ffmpeg npm run reading
CHROME=/opt/google/chrome/chrome npm run keyboard
CHROME=/opt/google/chrome/chrome npm run conversation
CHROME=/opt/google/chrome/chrome npm run history-scroll
CHROME=/opt/google/chrome/chrome npm run session-rail
CHROME=/opt/google/chrome/chrome npm run side-panels
CHROME=/opt/google/chrome/chrome npm run first-turn
CHROME=/opt/google/chrome/chrome npm run rewind
CHROME=/opt/google/chrome/chrome npm run attachments
CHROME=/opt/google/chrome/chrome npm run visor
CHROME=/opt/google/chrome/chrome npm run back
CHROME=/opt/google/chrome/chrome FFMPEG=/usr/bin/ffmpeg npm run composer
CHROME=/opt/google/chrome/chrome npm run streaming
CHROME=/opt/google/chrome/chrome DECK_TEST_WEBGL=1 npm run streaming
CHROME=/opt/google/chrome/chrome npm run smoke
CHROME=/opt/google/chrome/chrome npm run orders
CHROME=/opt/google/chrome/chrome npm run return
CHROME=/opt/google/chrome/chrome npm run search
CHROME=/opt/google/chrome/chrome npm run flight
CHROME=/opt/google/chrome/chrome npm run sky
CHROME=/opt/google/chrome/chrome npm run district
CHROME=/opt/google/chrome/chrome npm run vault
CHROME=/opt/google/chrome/chrome npm run catalog
FFMPEG=/usr/bin/ffmpeg npm run integration
```

## 验证范围

[会话验证](../evidence/deck-6.7.0.md)用[模拟浏览器数据](../tests/composer.mjs)验证命令目录、Tab、会话统计、视频播放、提问回传和侧栏稳定性。视频测试需要带 libx264 的 FFmpeg 和能解码 H.264 的浏览器。[边界测试](../tests/composer.test.mjs)核对问题权限、历史统计和视频归属。[隔离网关](../tests/gateway.mjs)检查实际的命令目录及问题事件与回答。

[历史翻页验证](../evidence/deck-6.6.2.md)使用[浏览器用例](../tests/history-scroll.mjs)检查顶部自动加载、等待期间继续滚动、网络中断重试、重叠消息、末页和触屏上翻。

[归档与右栏验证](../evidence/deck-6.6.1.md)使用[浏览器用例](../tests/side-panels.mjs)单独延迟文件变更，检查其余内容能否先显示，更新进度是否重复读取其他数据。还覆盖切换会话、归档分组、分页失败重试和窄屏选择分类。

[会话详情与搜索验证](../evidence/deck-6.6.0.md)覆盖三栏布局、角色切换和对话内检索。[会话详情测试](../tests/session-context.test.mjs)检查分组与版本隔离。用 `npm run conversation` 验证查找历史、预览与取消，用 `npm run work` 验证折叠内容与异步代码着色，用 `npm run session-rail` 验证左右栏、表格定位、输入法和移动端。

[会话侧栏验证](../evidence/deck-6.5.0.md)覆盖桌面与窄屏的树形切换、草稿、工具栏和菜单。用[浏览器用例](../tests/session-rail.mjs)检查键盘、分组和多页导出，用[管理操作测试](../tests/session-actions.test.mjs)检查只读、版本不符及中断，再运行隔离网关测试核对真实协议。

[导航与执行摘要验证](../evidence/deck-6.4.0.md)覆盖甲板、悬停和回复收尾。用 `npm run work` 检查完成、阅读保护、键盘与检索，用 `npm run bench:performance` 检查选行和输入时的时间格式化次数。用 `npm run bench:navigation` 单独测量 100 条会话的首屏和选行耗时。

[目镜时间线](../evidence/timeline-6.3.0.md)验证排序、分栏切换、窄屏和背景绘制。调度台用网关摘要的 `runningAtMs`、`lastRunAtMs`、`nextRunAtMs`，浏览列表不会逐个读取任务历史。

[目镜与逐层返回](../evidence/visor-6.2.0.md)覆盖巡航悬停、四个入口、触屏布局、原路返回和随行。更新角色模型时按[美术资源](../ASSETS.md)重新生成目镜图集并构建。

[开发接力测试](../tests/chain.mjs)由 `npm run chain` 启动，使用模拟网关验证依赖、重试和交接范围。

[星港驿站验证](../evidence/station-5.4.0.md)覆盖审批、队列恢复以及 Ken 路由。`npm run integration` 在临时网关内另建测试发起端，检查接收审批事件、列出命令和拒绝请求。只在专用连接声明 `exec-approvals`，不增加主连接权限。

[v5.3.0 会话验证](../evidence/conversation-5.3.0.md)覆盖分页、分组、权限、连续发送、搜索和飞行。浏览器测试走[模拟网关](../tests/conversation.mjs)，[隔离网关测试](../tests/gateway.mjs)以临时 HOME 和本地模拟模型验证真实协议。

[v5.2.0 索引验证](../evidence/codegraph-5.2.0.md)使用锁文件中的 CodeGraph 平台包。[解析测试](../tests/codegraph.test.mjs)会启动受限的 Node 子进程，需要保留对应平台的 optional 依赖。不要在被分析的仓库安装依赖。

[v5.1.0 书院验证](../evidence/academy-5.1.0.md)覆盖代码脑图、最短路径、讲师回传和标注越界处理。对应[浏览器流程](../tests/academy.mjs)与[图谱单元测试](../tests/courseGraph.test.mjs)。

[v5.0.0 验证记录](../evidence/atlas-5.0.0.md)覆盖地图导航、书院与讲师、悬赏令、飞靶和原场景回归。测试使用模拟网关、临时目录和替代请求函数。接入新来源前先看[任务接口说明](realms.md)。

[v4.6.1 验证记录](../evidence/clawdex-4.6.1.md)覆盖 [Clawdex 浏览器测试](../tests/codex.mjs)和[配置脚本测试](../tests/codex-setup.test.mjs)。前者使用模拟网关，后者使用临时目录与模拟 CLI。

[v4.5.0 验证记录](../evidence/2026-12-22.md)列出了测试环境、测量条件、结果和演示视频复核命令。

- server/ 提供回环 HTTP、认证、事件订阅、审计和网关适配。src/ 是前端与实时 3D 源码。dist/ 包括构建后资源与第三方许可。public/ 保存原始运行素材。
- [tests/missions.test.mjs](../tests/missions.test.mjs) 与 [tests/return.mjs](../tests/return.mjs) 验证并行追踪、飞回排队、文件预览、飞行中异常提醒、原会话追问、会话命令、权限复核和并发互斥。
- [tests/reopen.mjs](../tests/reopen.mjs) 在关闭 WebGL 的隔离浏览器中使用 100 条模拟消息，记录三次从点击到末条回复进入可视区的耗时和累计历史请求次数。可用 DECK_DELAY_MS 修改模拟网关延迟，默认 25 毫秒。
- [tests/cache.test.mjs](../tests/cache.test.mjs) 与 [tests/cache.mjs](../tests/cache.mjs) 检查会话重进、后台同步、晚到响应、跨会话隔离、清空和隐私显示。
- [tests/orders.test.mjs](../tests/orders.test.mjs) 和 [tests/orders.mjs](../tests/orders.mjs) 检查跨轮次匹配、重启恢复、晚到事件、现场续聊、键盘与手机触点、按角色筛选和隐私模式。
- [tests/board.test.mjs](../tests/board.test.mjs) 与 [tests/http.test.mjs](../tests/http.test.mjs) 覆盖分页、去重、权限、断线恢复、版本复核及请求隔离。[tests/browser.mjs](../tests/browser.mjs) 和 [tests/flight.mjs](../tests/flight.mjs) 使用隔离数据检查浏览器操作、网关模拟事件、PDF 渲染、自动飞行、穿环和无 WebGL 降级，测试数据不会打包到应用。
- [tests/library.test.mjs](../tests/library.test.mjs) 与 [tests/district.mjs](../tests/district.mjs) 校验目录边界、真实 3D 屏幕点击、楼层、深搜、草稿、工具合并、文件与行号、随行、返回原会话和竖屏布局。
- [tests/gait.test.mjs](../tests/gait.test.mjs) 验证不同帧率下的支撑脚位置、朝向、起跳和落地。
- [tests/catalog.mjs](../tests/catalog.mjs) 检查 MCP 空清单、会话隔离、异步加载与跨页键盘浏览。
- [tests/profile.test.mjs](../tests/profile.test.mjs) 与 [tests/vault.mjs](../tests/vault.mjs) 检查档案归属、会话筛选与返回、技能和 MCP、文件名定位、预览与转达权限。
- [tests/gateway.mjs](../tests/gateway.mjs) 使用临时目录、随机本机端口、独立 OpenClaw 进程和本机模拟模型测试真实协议写入。不会在日常网关中建会话或执行任务。使用完毕会终止临时进程。临时目录仅含测试数据。
- [tests/profile-speed.mjs](../tests/profile-speed.mjs) 使用 280 毫秒模拟延迟，记录角色停留后首次打开档案、会话、技能、MCP 和重新打开的耗时、请求次数。
- [tests/reading.mjs](../tests/reading.mjs) 和 [tests/media.test.mjs](../tests/media.test.mjs) 验证阅读按键、窄屏、工具展示、上传、同名文件和跨会话隔离。[tests/gateway.mjs](../tests/gateway.mjs) 在临时网关和本机模拟模型间逐字节核对附件。设置 FFMPEG 后加入 MP4 样本。

- [即时搜索](../tests/instant-search.mjs)检查网关延迟、乱序和失败时本地命中与键盘选择的保留。[性能回归](../tests/performance.mjs)覆盖总览分批返回、MCP 并行预取和性能监视器。[绘制统计](../tests/render-speed.mjs)按帧记录 WebGL 提交次数与三角面数，数据受场景与环境影响。
- [演示](demo.mp4)使用[模拟网关](../tests/fixture.mjs)提供的角色，按[汇报测试](../tests/return.mjs)的方式注入工具事件与完成回复。录制时使用临时目录、独立浏览器和虚构的潮位报告。录制画面仅包含应用页面和操作字幕。

## 设计与素材

设计参考 [HackMatrix](https://github.com/collinalexbell/HackMatrix) 的空间导航方式。保留网页的文本输入和快捷键。对接参考 [OpenClaw Gateway 协议](https://docs.openclaw.ai/gateway/protocol) 以及本机安装的 SDK。城市远景生成说明见[美术资源](../ASSETS.md)，第三方许可见[构建许可清单](../dist/bundled-licenses.md)。
