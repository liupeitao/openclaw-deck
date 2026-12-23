# v6.0.0 · 星港昼夜验证

[使用说明](../docs/city.md) · [本版记录](../memory/2026-12-24.md)

- lptos 上 `npm run build` 通过，`npm test` 79 项通过。以下浏览器测试使用模拟角色、仓库与会话，不连接用户的日常网关。文档内新截图来自同一隔离测试环境。
- `npm run flight` 覆盖飞抵角色、拖动视角不打断巡航、Esc 刹停、手动接管、穿环和天色选择。对比晨曦、白昼、夜景截图，核对设置写入与着色器错误日志。在星火工坊用 F 打开开发接力，退出后再点雷达进入。在 720 × 540 窗口依次按功能名导航到浮光庭院、潮汐中枢、星轨塔、天穹港。点击标记或按 F 进入对应窗口，Esc 关闭后确认停靠标记仍在。未创建会话或发送消息。
- `npm run codex` 验证同时存在 26 个角色时的待机标记、Ken 入口和交付文件。`npm run chain` 检查六步交接、失败重试和并行验收。`npm run smoke`、`npm run district`、`npm run vault`、`npm run orders`、`npm run conversation`、`npm run academy`、`npm run keyboard` 和 `npm run reading` 通过。阅读测试主动禁用 WebGL 以验证降级界面。
- `npm run integration` 使用临时 HOME、OpenClaw 2026.12.12 和本地模拟模型。审批通知、列表、拒绝及回查、会话权限、历史翻页、分组、子会话、运行中补充和临时定时任务通过。未批准真实命令，未派发日常任务，未核验生产设备权限。
- `npm run bench:search` 在模拟延迟下输入 `xi` 后约 5 ms 出现首条本地命中，约 520 ms 完成补全。`npm run bench:performance` 验证渐进加载与 MCP 并行请求。`npm run bench:render` 在隔离浏览器采样时甲板、步行、对话的绘制调用数分别为 113、173、46。数值只描述当次测试条件，不代表硬件帧率或真实网络速度。
