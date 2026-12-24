# v6.0.2 对话、会话列表与任务追踪验证

2026-12-24 在 lptos 构建并验证。浏览器测试使用独立 Chrome、模拟会话和本机临时服务。网关集成使用隔离环境和本机测试模型。没有向日常会话发消息。

## 复现与结果

在 [首轮测试](../tests/first-turn.mjs) 中延迟受理首句，让历史接口先返回空记录，再返回部分记录。统计从新建到显示第一段流式回复期间的 `chat.history` 调用，手动刷新和结束后的核对单独测试。

| 情形 | v6.0.1 复现 | v6.0.2 复测 |
| --- | --- | --- |
| 首句到首段回复 | 请求 4 次，每次上限 100 条，首句一度消失 | 请求 0 次，受理前显示发送状态，受理后保留首句 |
| 同一轮补充 | 追加一句就显示两个任务和两份汇报 | 追加两句后 U 显示一个任务和一份汇报，L 可查三条回执 |
| 角色会话列表 | 显示“新建会话” | 以本轮原指令识别，网关搜索为空时仍能从已加载列表命中 |

- 两条相同的消息分别保留。历史补齐后逐条核对，无重复显示。手动刷新、退出重开、结束后迟到的流式片段均通过。网关明确拒绝时可编辑原草稿，消息区没有虚假的已发送记录。
- 重置同一会话后，原窗口只允许复制草稿。重开后旧标题、草稿、回复均未带入。完成事件先于补充指令确认时，回执能显示同一轮结果。见[进度测试](../tests/progress.test.mjs)。
- 模拟搜索中输入 `xi` 后，本地匹配约 4 毫秒可见，完整结果约 518 毫秒返回。该时间仅为一次本机模拟，不能推算实际组网延迟。

## 复核

按[开发与验证](../docs/development.md)准备依赖和浏览器。运行 `npm run build` 和 `npm test`，本次 85 项单元测试全部通过。以下测试也通过。

```bash
export CHROME=/opt/google/chrome/chrome
npm run first-turn
npm run conversation
npm run orders
npm run return
npm run cache
npm run vault
npm run search
npm run bench:search
npm run bench:reopen
npm run keyboard
npm run smoke
npm run integration
```

[运行与排障](../docs/operations.md)说明历史读取的范围和时机。首轮期间的零请求结论限定于上述测试窗口。长任务仍有后台核对，已有会话仍可读取和翻页。
