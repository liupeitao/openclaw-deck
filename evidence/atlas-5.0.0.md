# v5.0.0 · 星港全舆图验证

2026-12-22，在 Linux 桌面构建和复测。重跑命令见[开发与验证](../docs/development.md)。[三地指南](../docs/realms.md)中的截图使用隔离浏览器与模拟数据。

## 本地构建与浏览器

`npm run build` 完成 TypeScript 检查和正式构建。`npm test` 通过 60 项，覆盖目录边界、硬链接、无效来源、缓存合并、失败回退、任务字段、飞靶弹道和计分等。

| 命令 | 复核内容 |
| --- | --- |
| [scroll-map](../tests/scroll-map.mjs) | 1440 × 940 与 390 × 844 下的地图、键盘搜索、飞抵三处地标、F 入场、单独找讲师搭话，全程未调用发送 |
| [academy](../tests/academy.mjs) | 选择本地模拟仓库、切课、定位符号原文、按需引用、讲解草稿和进度恢复 |
| [bounties](../tests/bounties.mjs) | 模拟 Gitee 与 JSON 多来源，延迟刷新保留旧列表，Markdown 表格、脚本隔离、起草范围、返回搜索结果和离线导入 |
| [range](../tests/range.mjs) | 完整 45 秒对局、瞄准、命中、失焦暂停、纪录、重玩与返回 |
| [flight](../tests/flight.mjs)、[district](../tests/district.mjs) | 原有角色导航、Esc 保持位置、穿环、分层目录、移动布局与工作站入口 |
| [codex](../tests/codex.mjs)、[keyboard](../tests/keyboard.mjs)、[reading](../tests/reading.mjs)、[smoke](../tests/browser.mjs) | Clawdex 草稿与回报、焦点、工具导航、阅读、附件、会话和降级视图 |

[绘制采样](../tests/render-speed.mjs)使用 Chrome、SwiftShader、1280 × 800。甲板、步行、对话三个场景采样帧的 WebGL 提交次数分别为 113、175、46，监视器显示 111、176、46，偏差通过脚本校验。该测试只核对计数，不能推断实体显卡帧率或新区峰值性能。

## 真实接口与边界

- 本机用 Deck 自己的仓库复核导读。入口命中 `package.json` 中的 `node server/main.mjs`，沿导入进入 `server/board.mjs`、`server/resolve.mjs`、`server/media.mjs`，验理解章节落到 `tests/media.test.mjs`。这是一次静态采样结果。
- OpenClaw 2026.12.17 验证并预演本地模板，创建独立的 `yanzhou`，回查名称、DeepSeek V4.1 Flash 模型与新会话只读设置。提供方连通性探测通过。没有向真实模型发送项目材料，真实讲解的质量和角色能读取哪些项目仍需按实际工作区复核。
- 用本机已有 Gitee 登录只读验证近 30 天推送仓库的分页、开放 Issue、开放 PR 和详情读取。此次未触及分页上限。未提交来源配置、仓库名单、单据内容或凭据。未连接 GitLab 和小西项管。
- [模板工作区](../templates/yanzhou/workspace/AGENTS.md)与本机来源配置独立于 Git 版本。回退代码不会卸载网关角色，也不会改动来源配置。
