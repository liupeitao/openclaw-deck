# v4.6.1 · Clawdex 接入验证

2026-12-22 在 Linux 上验证。[接入与使用](../docs/codex.md) · [开发环境与命令](../docs/development.md) · [上一版验证](codex-4.6.0.md)

## 本机网关

- OpenClaw 2026.12.17 返回角色 `clawdex`，名称与身份均为 Clawdex。旧 ID 已从名单移除。对照更改前的配置，其余 25 个角色、全局默认值、插件和 ACP 设置保持一致。
- Deck 读到默认模型 `openai/gpt-6.3-astra`、思考等级 `medium`、新会话权限 `guarded` 和原生运行时 `codex`。工作区的身份文件和[工程师引导](../docs/codex-agent.md)已核对。
- 新角色的独立 OAuth 登录正常。模型在 Deck 的目录中可用，网关 `models.probe` 对 OpenAI 的一次检查返回 `ok`。此次检查未向日常会话发消息，未验证真实项目文件权限或首轮任务的最终回复。

## 隔离测试

| 验证方式 | 结果 |
| --- | --- |
| `npm run build` 和 `npm test` | 构建成功，52 项通过。覆盖新旧角色并存时的优先级、仅有旧角色时的兼容、同名角色识别和配置保护 |
| `npm run codex` | 26 个模拟角色，Alt+C 打开 Clawdex。会话创建和单次发送的目标均为 `clawdex`。项目草稿、进度、飞回汇报、文件预览、登录提示和只读模式通过 |
| `npm run integration` | 临时网关和本机模拟模型验证建会话、模型选择、流式回复、工具、附件、回执和定时任务 |
| 其余浏览器回归 | `smoke`、`return`、`district`、`keyboard`、`vault`、`flight` 均通过 |

[会话画面](../docs/clawdex.webp)来自[浏览器测试](../tests/codex.mjs)的模拟数据。复核时将 `SHOTS` 指向临时目录，运行 `npm run codex`，查看 `codex-call.png`。
