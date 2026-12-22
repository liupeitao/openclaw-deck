# OpenClaw Deck · 星港工程师

## Motivation

把任务交给几位智能体后，怎么知道谁还在忙、谁已经交了报告？OpenClaw Deck 把本机 OpenClaw 的会话、任务和文件放进一座 3D 城市。你可以离开对话去做别的事，等智能体飞回来汇报。

## Effect

[观看 24.5 秒演示 · MP4](docs/demo.mp4)　三个智能体分别核对潮位数据。Orbit 发现东港潮峰提前了 18 分钟，飞到身边交回日报。点气泡里的文件就能核对原表。演示全程使用模拟数据。

[![Orbit 飞回汇报，右侧仍能看到其他两位成员的进度。点击观看演示](docs/demo.jpg)](docs/demo.mp4)

## Highlight

| 想做什么 | 在甲板上怎么做 |
| --- | --- |
| 继续上次对话，或者另开话题 | 按 **X** 搭话，按 **Shift+X** 新开会话 |
| 找到某个智能体的记录和能力 | 按 **J** 搜会话，按 **I** 查档案、技能和 MCP 工具 |
| 同时交给几个人处理 | 按 **G** 组队，最多 4 位成员各自执行，按 **U** 看进度 |
| 找回发过的指令和交付文件 | 按 **L** 定位原对话，在完整对话中按 **Alt+B** 查附件和产物 |
| 请 Clawdex 审查代码 | [接入 Clawdex](docs/codex.md) 后按 **Alt+C** 搭话，在项目目录按同一组键起草审查请求 |
| 从本机项目开始讨论 | 按 **P** 去项目大厦，或按 **O** 进文件馆，选好文件再起草问题 |

## Usage

在 Linux 桌面准备 Node.js ≥ 22.16、可从 PATH 调用的 OpenClaw CLI 和已运行的本机非 TLS 网关。仓库自带前端构建产物，在仓库根目录执行即可。

```bash
./start.sh --read-only
```

首次建议只读浏览，按 **?** 查快捷键。要发送消息，先在终端按 **Ctrl+C** 停止只读进程，再运行 `./start.sh`。实际派发会使用智能体的工具权限，可能产生模型费用。请勿分享一次性启动地址。

## Link

- [启动与对话](docs/usage.md) · [快捷键速查](docs/keyboard.md) · [档案与转达](docs/agents.md) · [协作与汇报](docs/tasks.md)
- [街区与飞行](docs/city.md) · [附件与预览](docs/files.md) · [权限、缓存与排障](docs/operations.md)
- [开发与验证](docs/development.md) · [验证记录](evidence/2026-12-22.md) · [美术资源](ASSETS.md)
- [里程碑](MILESTONES.md) · [维护约定](AGENTS.md) · [当前基线](MEMORY.md) · [版本沿革](memory/2026-12-22.md)
