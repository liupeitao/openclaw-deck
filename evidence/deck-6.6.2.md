# v6.6.2 · 对话历史自动翻页

2026-12-26。使用 Linux、Node.js 24、Chrome 和 Playwright。测试仅使用[模拟会话](../tests/fixture.mjs)，未连接日常网关。

## 交互验证

[自动翻页用例](../tests/history-scroll.mjs)在桌面用鼠标滚轮到达对话顶部，让上一页延迟返回。等待期间重复上滚三次，随后向下滚 186 像素。服务只收到一次该页请求，加载结束后测量同一条消息的纵向位置，偏移约 0.41 像素，断言上限为 2 像素。重复边界消息只出现一次，草稿和输入框焦点保留。

用 Home 到达顶部后模拟读取失败，确认重试按钮仍在可见区域，继续上滚不会循环请求。点击重试后到达最早一页，共 64 条消息。再次上滚没有新增请求。另用 390 像素宽视口和合成触摸事件，验证只有一条消息、不足一屏的对话也可下拉读取更早消息。

[会话回归](../tests/conversation.mjs)另测 Ctrl+F、取消定位和 Alt+PageUp。单轮视图和搜索结果继续由各自的定位逻辑控制。

## 复核

按[开发与验证](../docs/development.md)配置浏览器和 FFmpeg。构建通过，主包仍有超过 600 kB 的提示。113 项单测和以下浏览器回归通过。

```bash
npm run build
npm test
npm run history-scroll
npm run conversation
npm run keyboard
npm run session-rail
npm run reading
npm run work
npm run rewind
```
