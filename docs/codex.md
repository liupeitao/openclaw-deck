# 代码工程师 Ken 与待机角色

[项目首页](../README.md) · [项目大厦](city.md) · [已发指令和汇报](tasks.md)

在甲板按 **Alt+C**，或点击智能体栏的 `</>`，呼叫已在网关配置的 Ken（ID 为 `ken`）。若未配置，快捷入口隐藏。选“审查代码”“定位故障”或“设计测试”会填入一段可编辑的草稿。按 **Enter** 才会创建会话并发送。离开后按 **U** 看进度、按 **L** 查原文，任务结束后可以点汇报气泡里的文件。

![从甲板呼叫 Ken，选择审查代码、定位故障或设计测试。画面来自模拟网关](ken.webp)

## 从项目发起审查

1. 按 **P** 去项目大厦，或按 **O** 进文件馆。进入目标目录，按 **Alt+C** 或点击“Ken 审查”。
2. 核对路径，补充关注点。原有 Ken 草稿会保留。按 **Esc** 回到原目录，退出街区后也可以在甲板重新打开草稿。
3. 草稿里的路径仅供讨论和定位文件，工作目录与权限保持不变。“只读审查”是给模型的文字要求。需要强制只读时请使用网关的只读权限。无权访问项目时，可以选取适合分享的文件作为附件。

快捷入口保留当前操控的角色。想用 Clawdex 漫游，按 **1**，搜索 `clawdex` 并选中。按 **J** 查它的会话。Deck 以只读模式运行时，甲板上的 **Alt+C** 进入会话列表。

## 旧版 Clawdex 配置存档

[旧版独立会话截图](clawdex.webp)

从 v5.4.0 起，Deck 暂停向 `clawdex` 和旧 ID `codex` 派发任务。下列步骤仅记录过去的接入方式，执行脚本不会解除待机。

Deck 通过本机 OpenClaw 网关调用独立智能体 `clawdex`。首次发送使用 `sessions.create` 和 `chat.send`。默认模型指定原生 Codex 运行时。整个流程无须安装 ACP 后端，也不会导入桌面端或 CLI 的历史会话。

v4.6.1 版本中，**Alt+C** 优先选择 `clawdex`，仅有旧角色 `codex` 时仍可呼叫它。创建新角色不会迁移旧会话、复制登录凭据或删除旧角色。插件和运行时的 ID 仍为 `codex`。

已有同名智能体时只执行检查。请使用与本机网关匹配的 CLI，可用 `OPENCLAW_CLI` 指定可执行文件。以下命令在仓库根目录运行。

```bash
npm run clawdex:setup
```

新建前先确保配置使用本机单文件 JSON 和 `agents.entries`。手工维护多个配置文件时，请按[配置脚本](../scripts/codex.mjs)中的 `entry` 核对目标角色。确认尚无同名角色、同名会话目录和工作区，再依次预检和创建。

```bash
npm run clawdex:setup -- --dry-run
npm run clawdex:setup -- --apply
```

- 默认模型为 `openai/gpt-6.3-astra`，思考等级为中等（`medium`）。若账号支持其他兼容模型，预检和创建时使用同一个 `DECK_CODEX_MODEL` 环境变量指定完整的 `openai/gpt-*` 标识。新角色使用 `guarded`，未配置回退模型。手动更换会话模型后，运行时由相应模型配置决定。
- 脚本调用官方 CLI 新增 `agents.entries.clawdex`，回读其他角色、默认值和插件设置。新建的 `workspace-clawdex` 使用[工程师引导文件](codex-agent.md)。预检期间 OpenClaw 可能初始化本机运行时目录。
- 脚本不会修改插件策略。若检查提示禁用，先由网关管理员核对 `codex`、`openai` 和插件允许列表。启用插件会影响整个网关。确认允许后再通过 OpenClaw 管理界面或 `openclaw plugins enable` 操作。

## 登录与核实

在本机终端为该智能体单独登录。浏览器验证码、令牌和登录链接仅在本机受信任的登录流程中使用。

```bash
openclaw models auth login --agent clawdex --provider openai --method oauth
npm run clawdex:setup
```

重启 Deck 重新读取插件状态。角色出现表示网关注册成功。登录数量只统计 OpenClaw 的配置，无法证明模型可用。历史版本可先发一条无敏感内容的短消息，收到回复后用 `/status` 核对实际运行时。若失败，先按 **L** 确认该轮状态，再检查登录和模型可用性，避免重复派发。

[验证条件](../evidence/clawdex-4.6.1.md) · [权限与排障](operations.md)
