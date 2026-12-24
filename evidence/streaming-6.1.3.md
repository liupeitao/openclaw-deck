# v6.1.3 · 对话流式回复验证

在 lptos 用临时 HOME、本地模拟模型和 OpenClaw 2026.12.12 做协议对照。浏览器测试另用独立模拟会话，没有向日常会话发消息。

## 复现「只出一个字」

在[隔离网关测试](../tests/gateway.mjs)的本地模型中，初始片段后每隔 42 毫秒发送一个带序号的中文片段，共追加 36 次。分别在网关回调和 Deck 的 chat 事件出口统计更新次数及长度。

| 同一组输入 | v6.1.2 | v6.1.3 |
| --- | ---: | ---: |
| 网关发出的正文更新 | 21 | 21 |
| 最终消息前 Deck 转发的正文更新 | 1 | 21 |
| 最终正文长度 | 174 | 174 |

首包同时带完整消息与新增文字，随后 20 包只含 `deltaText`。两轮还有一次空的 `replace` 通知，用于清空增量前缀，不计入正文。以前只转发带完整消息的包。[流式处理](../server/chat-stream.mjs)现在按会话和运行编号还原正文，保留空格、换行和缩进。自动回归用更短的两段输入，断言最终消息之前两次更新均已到达。

## 浏览器复核

- [浏览器脚本](../tests/streaming.mjs)在 1366 × 840 窗口按浏览器动画帧记录正文变化。先显示「我」，分批追加短句，再一次追加 174 个中文字及标点。关闭 WebGL 时观测到 14 个中间状态。开启 SwiftShader 后，优化前曾直接跳到末尾，优化后连续三轮各记录 14 个中间状态。实际帧数取决于设备和调度。
- 大段文字在[对话框](../src/streamText.ts)内逐帧跟进。单次动画预算最多 240 毫秒，收到最终消息后收尾预算最多 128 毫秒。[场景](../src/world.ts)连续掉帧时暂缓绘制角色，测试在文字停下后检查 WebGL 恢复绘制。上述预算不包括等待模型、工具和网络的时间。
- 检查密集到包时正文继续增长，最终消息与历史记录只显示一次，输入焦点保留，Markdown 和文件链接可用。覆盖减少动态效果、中止和迟到的更新。[单元测试](../tests/stream.test.mjs)另覆盖顺序、并发、工具穿插、替换、长度上限及组合字符。

## 复测命令

按[开发与验证](../docs/development.md)准备环境。构建、98 项单元测试、隔离网关和以下浏览器回归通过。

```bash
npm run build
npm test
export CHROME=/opt/google/chrome/chrome FFMPEG=/usr/bin/ffmpeg
npm run integration
npm run streaming
DECK_TEST_WEBGL=1 npm run streaming
for task in bench:performance bench:render first-turn keyboard conversation cache rewind return orders attachments reading
do
  npm run "$task" || exit 1
done
```
