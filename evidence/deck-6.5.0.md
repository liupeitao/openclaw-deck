# v6.5.0 · 会话侧栏与管理验证

2026-12-26。Linux、Node.js 24.22.1、Chrome 和 Playwright。浏览器测试使用[模拟数据](../tests/fixture.mjs)。协议验证使用临时 HOME、OpenClaw 2026.12.12 和本地模拟模型，未接入日常网关。

## 复测结果

| 范围 | 结果 |
| --- | --- |
| 构建和单元测试 | 类型检查和生产构建通过，108 项单元测试通过。Vite 提示主包压缩前超过 600 kB。 |
| [桌面与窄屏](../tests/session-rail.mjs) | 1440 × 900 和 390 × 844 下检查了会话树、任务追踪、右键菜单与抽屉。智能体的操作行排在正文后。切换会话后原草稿、附件仍在，无自动发信。 |
| 输入与导出 | `aig` 按 Tab 得到 `aigc`，直接 Enter 创建 `aig` 并移入，输入法组字时不提交。复制得到完整会话 ID，导出两页 Markdown 时旧消息在前。 |
| [管理保护](../tests/session-actions.test.mjs) | 验证只读、未确认、会话已切换、并发写入和删除失败。删除仅使用 `archivedOnly`，被拒后不提升权限。导出过滤工具内容与思考记录，拒绝游标重复。 |
| [隔离网关](../tests/gateway.mjs) | 验证同组新建、父子会话、重命名、归档、恢复和删除。归档响应可能省略状态，测试回读已归档列表核实。 |
| [输入性能](../tests/performance.mjs) | 显示至少 100 条消息时连续输入 24 个字符，时间格式化调用 0 次。会话台连续按 10 次方向键，调用 10 次。 |
| [绘制](../tests/render-speed.mjs) | Chrome SwiftShader 下，对话稳定后输入文字，随后观察 1 秒，背景新增 WebGL 绘制为 0。退出对话后恢复绘制。 |

## 复核

按[开发与验证](../docs/development.md)准备环境。在仓库根目录执行以下命令。

```bash
npm run build
npm test
export CHROME=/opt/google/chrome/chrome FFMPEG=/usr/bin/ffmpeg
for test in session-rail conversation back keyboard work vault search streaming first-turn attachments rewind orders visor smoke bench:performance bench:render
do
  npm run "$test" || exit 1
done
npm run integration
```

导出只含网关可读取的正文与附件名，翻页最多 1000 页，累计正文超过 3200 万字符后停止继续读取。导出文件无法恢复工具记录或原始附件。性能数字仅对应上述测试环境。
