# v5.1.0 · 问津书院验证

2026-12-23，Linux 桌面，使用本机 Chrome、Playwright、模拟网关与临时仓库。复核入口见[开发与验证](../docs/development.md)。

## 复现

```bash
npm run build
npm test
CHROME=/opt/google/chrome/chrome npm run academy
DECK_ACADEMY_LARGE=1 CHROME=/opt/google/chrome/chrome npm run academy
```

- 构建通过，64 项单测通过。[图谱测试](../tests/courseGraph.test.mjs)核对有环图、同名文件、单向最短路径、导入行归属及讲师标注的范围。[分析测试](../tests/academy.test.mjs)覆盖目录边界、单行具名导入和长文件中声明的筛选。
- [书院浏览器测试](../tests/academy.mjs)在普通仓库和含 616 个文件的临时仓库分别进行。后者命中 600 文件采样上限，按文件名前缀命中 574 份结果，方向键选第二条后进入对应节点。
- 在 1380 × 940 视口核对图谱缩放、拖动、目录展开、章节跳转、悬浮提示、源码行定位。四个引用方和十个导入项在同一视图内显示。1100 × 670 下通过翻组进入第十个导入项，390 × 844 下检查竖向布局和对话框横向溢出。
- 未确认草稿前，未发起新会话或发送请求。关闭后重新打开同一草稿，向模拟网关发送一次。模拟讲师返回三处标注，两处匹配，越界路径被忽略。从第二处标注回跳到源码，再按 Esc 逐层返回藏书阁和地图。
- `npm run keyboard`、`npm run reading`、`npm run smoke` 及 `npm run bounties` 通过。检查原对话快捷键、文件阅读、导航和悬赏草稿。

[操作说明与截图](../docs/realms.md)采用模拟项目。测试验证文件和行号归属，不保证讲师的解释正确。没有向真实模型发送仓库内容，未测真实模型的回答质量。
