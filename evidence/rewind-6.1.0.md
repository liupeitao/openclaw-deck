# v6.1.0 消息回退与会话版本

2026-12-24 在 lptos 验证。界面测试用模拟数据，集成测试使用临时 HOME、本机 OpenClaw 2026.12.12 和确定性本机模型。没有回退或重发日常对话。

## 回退后改写，再找回原对话

[隔离网关测试](../tests/gateway.mjs)发送一条带 PNG、PDF、DOCX 和 XLSX 的消息，等工具调用和回复结束后回退首句。当前分支变空，编辑器收到原文和四份附件，文件逐字节比对通过。修改文字再发，待新回复结束后打开版本列表，切回原路径。原回复和附件可见，改写内容未混入。

[浏览器测试](../tests/rewind.mjs)覆盖消息按钮、右键正文、单轮定位、快捷键、斜杠命令、手机窄屏、取消和切回。回退不会自动发送。已有文字和附件默认保留。模拟其他客户端切换版本后，当前页面更新对话并保留待发草稿。

[服务测试](../tests/rewind.test.mjs)覆盖误选助手消息、未确认、版本过期、跨会话、忙碌、网关待发输入、只读、归档、后台、重复提交、并发发送、旧页复核及不符合要求的附件。失败后会释放会话锁。

## 复核命令

按[开发与验证](../docs/development.md)准备环境。本次构建、89 项单元测试、隔离网关和以下浏览器回归通过。

```bash
npm run build
npm test
npm run integration
export CHROME=/opt/google/chrome/chrome
npm run rewind
npm run first-turn
npm run conversation
npm run keyboard
npm run reading
npm run cache
npm run orders
npm run return
npm run smoke
```

[操作说明](../docs/usage.md)包含回退前的确认步骤。文件与工具产生的外部影响不随对话版本改变。能否恢复旧版本取决于实际网关和存储。
