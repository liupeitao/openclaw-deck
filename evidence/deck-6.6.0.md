# v6.6.0 · 会话详情与搜索验证

2026-12-26。使用 Linux、Node.js 24.22.1、Chrome 和 Playwright。页面使用[模拟会话](../tests/fixture.mjs)，协议测试使用临时 HOME、OpenClaw 2026.12.12 和本地模拟模型。未连接日常网关，未读取真实对话。

## 交互与数据

对照本机 OpenClaw Control UI 发行包中的 `chat-search-runtime`、`chat-search-table-pans`、`chat-details` 和 `session-progress` 模块，采用顶部检索、正文筛选、向前查找历史和按会话读取详情。Deck 还提供逐处预览、确认后保留高亮与取消还原阅读位置。

| 范围 | 检查结果 |
| --- | --- |
| [桌面和窄屏](../tests/session-rail.mjs) | 1280、1440、1720 像素宽度下会话树、正文与任务分栏，正文与输入区合计高度对齐会话树。F 新建会话沿用布局。390 × 844 下的详情、搜索、会话树均可独立关闭。 |
| 选择智能体 | Alt+A 打开头像列表，按名称、ID、模型筛选，方向键和 Enter 选人。验证不同角色的分组与移动候选互不串用，切回原角色恢复草稿，未自动发送。 |
| [对话检索](../tests/conversation.mjs) | 自动读取前页，保留书签和已展开过程。22 条匹配逐处预览，Esc 后滚动误差小于 2 像素。Enter 定位后 J 清除高亮。再次搜索或输入草稿也会清除高亮。 |
| [执行过程与代码](../tests/work.mjs) | 搜索可定位到已折叠的说明，跨行内代码、加粗文字的短语可命中。33 行代码块在异步语法着色后仍定位至命中行。表格和正文中的同一关键词可分别定位，输入法组字时回车不提交。 |
| [会话详情](../tests/session-context.test.mjs) | 验证拒绝失效版本、过滤不相干的子会话与输入附件、忽略其他会话的变更，以及部分接口不可用时保留其他数据。页面使用模拟数据展开增删行数和预览产物，刷新只读取已有进度。 |
| [隔离网关](../tests/gateway.mjs) | 回读当前角色的分组、直接子会话和已写入的测试计划，确认新建、归档、恢复、重命名和删除。测试计划仅写入临时网关。 |
| 性能 | [档案切页](../tests/profile-speed.mjs)复用首屏，会话列表只请求一次。[连续输入](../tests/performance.mjs)没有重复格式化历史时间。[渲染测试](../tests/render-speed.mjs)对话打字期间新增 WebGL 绘制为 0。 |

一次复测中，档案近景切换时 F8 仍显示过渡画面的 163 次绘制，采样窗口的中位数已变为 46 次。场景按动画帧累计时间后复用背景，软件渲染下固定等 1.8 秒可能还在过渡期。测试改为等待至少 21 帧后开始采样，保留原有误差判定。此调整仅影响测试。

## 复核

按[开发指南](../docs/development.md)准备浏览器和隔离环境。运行 `npm run build` 和 `npm test`，类型检查、生产构建及 111 项单元测试通过。Vite 提示主包压缩前超过 600 kB。

```bash
npm run session-rail
npm run conversation
npm run work
npm run keyboard
npm run search
npm run back
npm run vault
npm run smoke
npm run reading
npm run streaming
npm run first-turn
npm run attachments
npm run rewind
npm run bench:profile
npm run bench:performance
npm run bench:render
npm run integration
```

浏览器测试不能代替实体显卡帧率测试。精确文字高亮使用 CSS Custom Highlight API，缺少该能力时仍定位并标出整条消息。工作区变更只读取统计，最多展示 200 个文件。子会话最多取 50 条，产物最多取 200 项，任务计划最多显示 50 步。具体内容取决于网关支持和当前会话已有记录。
