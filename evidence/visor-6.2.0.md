# v6.2.0 · 目镜和返回路径验证

[使用指南](../docs/usage.md) · [快捷键](../docs/keyboard.md) · [版本记录](../memory/2026-12-25.md)

2026-12-25，在 Linux 上使用独立 Chrome、[模拟网关](../tests/fixture.mjs)和本地构建。三维用 SwiftShader 绘制，返回测试另覆盖无 WebGL 模式。没有连接日常网关，结果不代表实体显卡帧率。

## 复核内容

- [目镜](../tests/visor.mjs)使用 27 个模拟角色，检查巡航中打开四个入口、名单筛选、空结果、方向键和 Enter。通过雷达指针核对打开档案再返回时位置保持，收起后位置继续变化。切换页签后只有一个可见弹窗。另验证点击非高亮会话后原路返回、随行、T 展开和 Esc 停航。检查窗口为 1480 × 840、390 × 844、844 × 390 和 1366 × 850。
- [返回路径](../tests/back.mjs)用长消息、草稿和待发文本附件还原「会话列表 → 对话 → 已发指令 → 对话」。另测在同一角色的第二个列表中改搜索词、用 Alt+N 进入新对话，再逐层返回。断言外层查询、草稿、附件和正文滚动位置保留。另测全局会话选择、调度详情和「全局搜索 → 设置 → 操作指南」。
- 两条新脚本均检查没有触发创建会话、发送消息或执行定时任务。使用真实权限的写入仍需通过网关。切换期间的附件只在本页内存中保存。
- 构建和 98 项单元测试通过。[已发指令](../tests/orders.mjs)、[甲板操作](../tests/browser.mjs)、[飞行](../tests/flight.mjs)、[首轮对话](../tests/first-turn.mjs)与[任务汇报](../tests/return.mjs)另有独立回归。

## 复测

```bash
npm run build
npm test
export CHROME=/opt/google/chrome/chrome
npm run visor
npm run back
npm run orders
npm run smoke
npm run flight
npm run district
npm run first-turn
npm run return
```

可将 `SHOTS` 指向仓库外的临时目录，保存目镜测试时的桌面、手机和横屏画面。
