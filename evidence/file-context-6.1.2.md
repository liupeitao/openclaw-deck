# v6.1.2 会话中的同名文件

2026-12-24 在 lptos 验证。以下用模拟项目说明复核步骤。网关集成测试使用临时 HOME 和本机模型。

## 如何复现

1. 在较早的回复中附上一份索引文件，稍后在另一个回复里给出项目报告的完整链接，并单独写出索引文件名。让工作区列表返回多个目录的同名结果和未搜索完的标记。
2. 点击后一个回复中的文件名。旧逻辑把目录搜索结果和早期产物并排列出。修复后，项目目录明确且已知工作区根目录时，用一次工作区文件请求直接打开当前内容。
3. 点击早期回复的附件卡，核对打开的是随消息保存的原件。按 **Alt+B** 搜索索引，检查其他消息里的路径不会干扰当前引用。
4. 删除目录线索或增加另一个可能的目录，再次点击。在无法唯一定位且搜索不完整时保留候选。网关拒绝访问时停止读取。

## 验证范围

- [浏览器回归](../tests/attachments.mjs)验证正文、附件卡、附件搜索和回到对话。
- [文件与媒体测试](../tests/media.test.mjs)验证原消息和工作区的优先顺序、历史版本、会话隔离、临时授权路径及拒绝分支。回退后仅有相同序号的另一条消息不能替代原消息。
- 按[开发与验证](../docs/development.md)准备环境。本轮构建、95 项单元测试、隔离网关和下列浏览器测试通过。

```bash
npm run build
npm test
npm run integration
export CHROME=/opt/google/chrome/chrome
for task in attachments reading rewind conversation cache first-turn keyboard
do
  npm run "$task" || exit 1
done
```

[附件与预览说明](../docs/files.md) · [上一版验证](attachments-6.1.1.md)
