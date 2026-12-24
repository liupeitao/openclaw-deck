# v6.1.1 对话图片和文件预览

2026-12-24 在 lptos 验证。界面使用模拟消息与生成的测试图片，网关测试使用临时 HOME、本机 OpenClaw 2026.12.12 和确定性本机模型。未读取日常会话或用户原图。

## 复现和结果

- [浏览器测试](../tests/attachments.mjs)在 1366 × 830 的对话中选择带中文、空格和括号的 PNG。点开大图再退出，草稿保留且未发送。发送后核对上传字节。模拟空历史、仅回显正文、补齐附件三个阶段。仅回显正文时原实现丢失缩略图，修复后本页图片仍可用，网关补齐附件后只保留一张卡片。重开会话后原图、产物、工作区报告和临时导出均能点开。390 像素宽度下也能查看大图。
- [隔离网关](../tests/gateway.mjs)核对 PNG、PDF、DOCX、XLSX 和 MP4 上传及回读字节，检查网关附件索引、托管地址、携带消息位置的工作区文件与临时导出。回退、改写、切回原版本后原附件列表恢复。
- [服务测试](../tests/media.test.mjs)覆盖近期历史以外的附件、候选重名、部分结果、过期引用、跨会话、隐藏文件、权限拒绝、下载授权与缩略图参数兼容。无法确认归属的文件不能通过拼接地址直接读取。

## 复核

按[开发与验证](../docs/development.md)准备环境。本轮构建、92 项单元测试、隔离网关和以下浏览器回归通过。

```bash
npm run build
npm test
npm run integration
export CHROME=/opt/google/chrome/chrome
for task in attachments reading first-turn rewind cache orders conversation keyboard smoke
do
  npm run "$task" || exit 1
done
```

[附件与预览说明](../docs/files.md) · [上一版回退验证](rewind-6.1.0.md)
