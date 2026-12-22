# v5.2.0 · 问津书院调用链验证

2026-12-23，Linux x64，Node.js 24.22.1，CodeGraph 1.6.7。前端使用本地 Chrome、Playwright、模拟网关和临时项目。[操作与截图](../docs/realms.md) · [上版验证](academy-5.1.0.md)

## 复现

按[构建说明](../docs/development.md)安装依赖后，在 Deck 根目录执行。

```bash
npm run build
npm test
CHROME=/opt/google/chrome/chrome npm run academy
DECK_ACADEMY_LARGE=1 CHROME=/opt/google/chrome/chrome npm run academy
openclaw templates validate ./templates/yanzhou
```

- 构建和 66 项单测通过。[解析测试](../tests/codegraph.test.mjs)使用真实 CodeGraph 核对多行别名导入、箭头函数、Python 跨函数调用和文件顶层调用。只导入未调用的符号不在调用链中，字符串中的假导入也被排除。索引期间修改源文件，验证结果仍与最初读取的一致，重新分析后才出现新定义。
- 符号链接、隐藏文件和凭据文件未进入结果。不同 Board 实例、错误目录和无效任务编号不能取走结果。无源码和不支持的语言会返回基础分析。测试仓库根目录未出现索引目录。
- [浏览器脚本](../tests/academy.mjs)使用 26 和 616 文件的临时项目。搜索函数和点击关键函数都能进入调用链。核对四处来向、三处去向，同一文件换函数、跳转调用处和定义处。1380 × 940、1920 × 1080、390 × 844 下检查放大、还原与布局，1100 × 670 下检查分组。连续 Esc 能从预览返回图谱、还原窗口、返回前一节点。
- 砚舟模板校验通过。草稿携带静态调用线索，未勾选的源码节选不进入草稿。用模拟回复验证标注回跳，未向真实模型发送代码。另通过 `npm run keyboard`、`npm run reading` 和 `npm run smoke`。

## 本机单次计时

以下为 Board 请求起点到相应结果就绪的耗时，不含网络和绘制时间。不同语言和文件大小会影响耗时。

- 临时生成 32 个目录，每个目录 100 个 TypeScript 文件。目录内第一个文件导出常量函数，随后每个文件导入并调用前一个函数。采样 3,000 个文件，基础结果 155 毫秒，CodeGraph 结果 2,155 毫秒，得到预期的 2,970 处调用。界面标明部分采样。
- 复制本项目的 src、server 源码和 package.json 至临时项目，基础结果 36 毫秒，CodeGraph 结果 1,305 毫秒。73 份源码共提取 1,953 处静态调用，抽查 [Board.handle](../server/board.mjs) 到 [inspectRepo](../server/academy.mjs) 和 [Course](../src/academy.tsx) 到 [graphIndex](../src/courseGraph.ts) 的位置。未逐条验证全部关系。
