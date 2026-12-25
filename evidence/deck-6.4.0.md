# v6.4.0 · 导航、执行摘要与性能验证

[使用指南](../docs/usage.md) · [键位速查](../docs/keyboard.md) · [版本记录](../memory/2026-12-25.md)

2026-12-25，Linux、Node.js 24、独立 Chrome、[模拟网关](../tests/fixture.mjs)。场景测试使用 SwiftShader。未向日常网关派发任务。已回读本机服务的页面标题，核对主脚本和样式表与构建产物逐字节一致。

## 导航与对话

- [目镜测试](../tests/visor.mjs)从甲板及巡航中打开四个入口，验证直接输入、方向键、回车、Alt 切换、原路返回和继续巡航。打开甲板会话台后移动选中行，记录的 WebGL 绘制调用数保持不变。
- [布局测试](../tests/sky.mjs)在 360 至 1440 像素的 13 个宽度检查按钮中心可点击。宽度超过 760 像素时主导航显示六个键帽。窄屏保留原来的紧凑导航。
- 对照本机 OpenClaw 控制台中完成分组和阅读位置的处理。[执行摘要测试](../tests/work.mjs)模拟 73 秒、三次工具调用、一次异常的回复。运行时逐条看进度，完成后只挂载摘要和答复。点击或按 T 展开，按 ] 定位下一组，Shift+T 收起。Ctrl+F 命中中间说明后自动展开。
- 覆盖完成事件自带正文、仅通知完成再从历史取回正文、阅读时不自动收起、不同运行编号、中断和缺少最终答复。过程带附件的示例由[阅读测试](../tests/reading.mjs)覆盖。时间采用提问时间至最后答复记录的间隔，缺少有效时间时省略。
- 构建和 104 项单元测试通过。本轮还运行了 `smoke`、`flight`、`district`、`search`、`back`、`orders`、`codex`、`conversation`、`keyboard`、`streaming`、`first-turn`、`attachments`、`rewind` 和 `bench:performance`。

## 同机比较

[导航基准](../tests/navigation-speed.mjs)用同一套模拟数据载入 100 条会话。窗口为 1440 × 840，关闭 WebGL，按 3 打开，连续下移 10 次并验证选中位置，再关闭。共八轮，耗时舍弃首轮，取中位数。节点数为打开时弹窗内的元素数，格式化为最后一轮十次选行期间读取 `Intl.DateTimeFormat.format` 的次数。

| 版本 | 打开至布局 | 单次下移至布局 | 元素数 | 格式化 |
| --- | ---: | ---: | ---: | ---: |
| v6.1.3 | 11.7 ms | 0.5 ms | 1332 | 0 |
| v6.3.0 | 11.5 ms | 2.3 ms | 1333 | 1130 |
| v6.4.0 | 8.9 ms | 1.1 ms | 599 | 10 |

v6.1.3、v6.3.0 在甲板上打开旧列表，v6.4.0 打开时间线。新版将选行留在面板内，按 24 行分批挂载会话和动态的详细列。相对 v6.3.0，两项耗时均下降。下移耗时仍高于 v6.1.3。数据只涵盖本机前端至布局的开销，未测用户网络、模型响应或实际显卡帧率。

另在 1050 × 720 下以 SwiftShader 起飞、刹停，等待 1.4 秒后观测 2.5 秒。位置不变时，同一计数由 v6.3.0 的 247 次降至 0 次。两边均观测到 20 帧。飞行仪表只提交变化的状态，城市动画继续绘制。

## 复核

按[开发与验证](../docs/development.md)准备浏览器。仅复核当前构建可直接运行 `npm run bench:navigation`。本地有旧标签时也可在临时目录解出旧版前端，比较时共用当前模拟服务。

```bash
npm run build
npm test
npm run work
npm run visor
npm run bench:performance
base=$(mktemp -d)
for v in v6.1.3 v6.3.0; do
  mkdir "$base/$v"
  git archive "$v" dist | tar -xf - -C "$base/$v"
done
npm run bench:navigation -- "$base/v6.1.3/dist" "$base/v6.3.0/dist" dist
```
