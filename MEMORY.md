# OpenClaw Deck 项目记忆

应用基线为 **v6.7.0**，与 [package.json](package.json) 和[网关客户端版本](server/gateway.mjs)一致。使用文档和模拟演示于 `5b47b58` 加入。已交付能力和后续验证候选见[里程碑](MILESTONES.md)，逐版提交见[版本沿革](memory/2026-12-22.md)和[本版记录](memory/2026-12-26.md)，实测条件与数据见[会话验证](evidence/deck-6.7.0.md)、[历史翻页验证](evidence/deck-6.6.2.md)、[归档与右栏验证](evidence/deck-6.6.1.md)、[会话详情与搜索验证](evidence/deck-6.6.0.md)、[会话侧栏验证](evidence/deck-6.5.0.md)、[导航与执行摘要验证](evidence/deck-6.4.0.md)、[时间线验证](evidence/timeline-6.3.0.md)、[目镜与返回验证](evidence/visor-6.2.0.md)、[流式回复验证](evidence/streaming-6.1.3.md)、[同名文件验证](evidence/file-context-6.1.2.md)、[附件验证](evidence/attachments-6.1.1.md)、[回退与恢复验证](evidence/rewind-6.1.0.md)、[对话与任务验证](evidence/chat-6.0.2.md)、[键位与天色验证](evidence/controls-6.0.1.md)、[星港昼夜验证](evidence/world-6.0.0.md)、[研习室验证](evidence/lab-5.8.0.md)、[记忆星图验证](evidence/memory-5.7.0.md)、[接力验证](evidence/chain-5.6.0.md)、[版本轨迹验证](evidence/git-5.5.0.md)、[驿站验证](evidence/station-5.4.0.md)、[会话验证](evidence/conversation-5.3.0.md)、[调用链验证](evidence/codegraph-5.2.0.md)、[书院验证](evidence/academy-5.1.0.md)、[全舆图验证](evidence/atlas-5.0.0.md)、[Clawdex 接入验证](evidence/clawdex-4.6.1.md)和[前版验证记录](evidence/2026-12-22.md)。

## 运行方式

- 主导航按 1 至 4 打开智能体、会话台、调度台、实时动态。5 进驿站，6 进开发接力，R 复位。保持[键位表](docs/keyboard.md)和[帮助](src/help.tsx)同步。
- [对话外框](src/chat.tsx)在同一角色内保留会话树，只重建正文和草稿。输入 / 时[补全](src/slash.tsx)合并网关命令，Tab 只填入。Alt+Y 打开[会话信息](src/sessionInfo.tsx)，[统计](server/metrics.mjs)按原始消息计量。视频进入视区后再读取。
- [提问](server/questions.mjs)由待答列表授权，事件只通知刷新。可写连接请求 operator.questions，答题前复查会话版本和问题内容。历史中的工具卡不授予回传权限。

- [智能体选择器](src/agentPicker.tsx)和[分组目录](src/agentGroups.ts)跟随当前角色。归档视图按同一角色的两份目录区分“仅归档”和“另有未归档”。[右栏](src/taskDock.tsx)在一个请求里按完成顺序接收变更摘要、子会话、产物和已有进度，按会话版本分项缓存。检索由[顶部搜索条](src/readerIndex.tsx)筛选匹配消息，[原文定位](src/findInChat.ts)负责高亮与恢复阅读位置。
- [对话侧栏](src/sessionRail.tsx)和[角色会话列表](src/vault.tsx)共用会话树分组规则与任务追踪。[右键菜单](src/sessionActions.tsx)也用于时间线中的会话。切换对话时用会话标识和版本区分草稿，附件仅保留在内存中。归档和删除由[本机服务](server/board.mjs)校验版本，删除只请求网关删除已归档的会话。
- [对话](src/chat.tsx)把有最终答复的一轮按[执行过程](src/workGroup.tsx)聚合。保留原始消息序号供检索和回退。正在阅读时保持展开，过程带附件时保留原布局。
- 甲板和外出共用[目镜](src/visor.tsx)，沿用甲板数据，打开时虚化并保留一帧场景。智能体用弧形选择器，其余入口用[纵向列表](src/timeList.tsx)。[调度时间线](src/timeline.ts)以每个任务的本次或上次执行、下次计划为准，详情另查历史。
- [窗口切换](src/main.tsx)记录来路，关闭退一层。随行、选择智能体、主动导航和复位直接回现场。返回旧对话时禁用自动发送。见[使用指南](docs/usage.md)。
- [启动脚本](start.sh)调用 [Node 服务](server/main.mjs)，从提交到仓库的 `dist/` 加载前端。服务只监听本机回环地址，连接 PATH 中 OpenClaw 提供的 GatewayClient。面向一名已授权的 Linux 桌面用户。
- [会话与任务](docs/tasks.md)由网关提供。已受理的指令可借助本机审计索引重新定位，重启后能否恢复原文取决于可读的会话记录。界面没有模拟数据回退。
- [网关流式消息](server/chat-stream.mjs)按会话和原始运行编号还原正文，看到完整消息时不重复追加增量。[对话显示](src/streamText.ts)只对打开的回复分帧，任务状态、队列和终止操作直接处理网关事件。
- [对话历史](src/history.ts)按会话版本和展示方式隔离。完整对话滚到顶部自动翻页，合并前记录原消息位置，提交后补偿高度变化。网关受理后先显示用户消息，待历史写入再核对。[任务追踪](src/progress.ts)按会话版本和运行编号归并补充指令，[回执](server/orders.mjs)逐条保留。
- [会话回退与版本](server/rewind.mjs)使用网关保存的消息标识和对话分支。切换路径时同一会话标识可能不变，需要同时更新历史、分页和流式回复。见[回退窗口](src/rewind.tsx)。
- [预览](docs/files.md)区分本机目录、会话工作区和网关附件。[附件读取](server/media.mjs)按当前会话复查原消息页或网关索引。[文件定位](server/resolve.mjs)使用服务端保存的消息位置。裸文件名优先核对消息附件和同一回复给出的目录，禁止按搜索返回顺序猜测项目。将路径带进草稿不会扩大智能体的文件权限。

## 排查入口

- 场景里的 F 先用[世界坐标](src/world.ts)判断入口，再由[场景界面](src/main.tsx)选择新会话的角色。有关联消息时用 T 展开。天色的默认值和时段见[时间计算](src/skyTime.ts)。排查固定夜景先核对顶栏模式和当前浏览器的设置。

- [历史分页](src/history.ts)和[待发送队列](src/turnQueue.ts)按会话隔离。补充指令可能获得新的运行编号，[服务端](server/board.mjs)合并同一轮事件并核对会话版本。完全访问仅在明确确认后使用单次授权。

| 现象 | 优先查看 |
| --- | --- |
| 代码脑图分枝或讲师标注异常 | [仓库分析](server/academy.mjs)、[后台索引](server/codegraph.mjs)、[CodeGraph 解析](server/codegraph-worker.cjs)、[图谱数据](src/courseGraph.ts)、[画布](src/mindMap.tsx)和[导读界面](src/academy.tsx)。仅允许回跳采样过的文件和有效行号 |
| 新地区导航、读码、待办或飞靶异常 | [三地指南](docs/realms.md)、[地标](src/realms.ts)、[静态分析](server/academy.mjs)、[任务适配器](server/bounties.mjs)、[靶场物理](src/rangePhysics.ts) |
| 工程师入口切换至 Ken，Clawdex 待机 | [接入说明](docs/codex.md)、[插件提示](server/codex.mjs)、[角色动作](src/engineer.ts)。角色 ID 为 `clawdex`，运行时 ID 为 `codex`。配置与实际推理分开核对 |
| 首屏、缓存或跨页搜索慢 | [缓存](src/cache.ts)、[标题匹配](src/sessionSearch.ts)、[智能体档案](src/vault.tsx)和[性能监视器](docs/operations.md) |
| 流式回复或工具显示异常 | [消息转换](server/conversation.mjs)、[流式文本](src/streamText.ts)、[对话框](src/chat.tsx) |
| 任务和飞回汇报状态不一致 | [指令索引](server/orders.mjs)、[追踪与队列](src/missions.tsx)、[角色动画](src/fleet.ts) |
| 场景绘制或操控异常 | [三维场景](src/world.ts)、[步态](src/gait.ts)、[批量灯光](src/sceneLights.ts) |

[项目首页](README.md) · [维护约定](AGENTS.md) · [开发与验证](docs/development.md)
