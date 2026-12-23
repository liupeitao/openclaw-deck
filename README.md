# OpenClaw Deck · 星港全舆图

## Motivation

把任务交给几位智能体后，怎么知道谁还在忙、谁已经交了报告？OpenClaw Deck 把本机 OpenClaw 的会话、任务和文件放进一座 3D 城市。你可以离开对话去做别的事，等智能体飞回来汇报。

## Effect

按 **M** 搜「开发接力」，飞抵星火工坊后按 **F**。让 Ken 写代码，再分别验收审查和测试结果。也可以直接按 **7** 打开[六步接力](docs/tasks.md)。

[![星港全舆图，西北问津书院、东北云阙关、南面鸣镝泽。点击查看三地指南](docs/atlas.webp)](docs/realms.md)

[观看 24.5 秒协作演示 · v4.5 · MP4](docs/demo.mp4)　三个智能体分别核对潮位数据。Orbit 发现东港潮峰提前了 18 分钟，飞到身边交回日报。点气泡里的文件就能核对原表。演示全程使用模拟数据。

## Highlight

| 想做什么 | 在甲板上怎么做 |
| --- | --- |
| 看懂手头的代码 | 在项目目录按 **Alt+A** 展开[代码脑图](docs/realms.md)，按 **Alt+4** 追踪函数调用，按 **T** 请砚舟讲解 |
| 查看近期项目的 Issue 和 PR | 在[云阙关](docs/realms.md)接入 Gitee，搜索、读详情、选智能体起草分析请求 |
| 休息一下 | 去鸣镝泽打 45 秒飞靶，**Tab** 瞄准、**空格** 射击 |
| 继续上次对话，或者另开话题 | 按 **X** 搭话，按 **Shift+X** 新开会话 |
| 在回复中追加要求 | 完整对话按 **Enter** 补充，**Ctrl+Enter** 排队，按 **Alt+P** 选会话权限 |
| 按项目整理会话 | 在 **J** 列表选中会话后按 **Alt+G** 分组，在对话里用 `/branch` 新建子会话 |
| 找到某个智能体的记录和能力 | 按 **J** 搜会话，按 **I** 查档案、技能和 MCP 工具 |
| 同时交给几个人处理 | 按 **G** 组队，最多 4 位成员各自执行，按 **U** 看进度 |
| 找回发过的指令和交付文件 | 按 **L** 定位原对话，在完整对话中按 **Alt+B** 查附件和产物 |
| 处理审批、待发消息和回顾 | 按 **6** 打开[星港驿站](docs/station.md)，在对话按 **Ctrl+F** 查消息、书签 |
| 查看项目改动 | 进入目录按 **Alt+G** 查看[版本轨迹](docs/city.md)，切换比较基线，逐文件看差异 |
| 把任务分给多人 | 按 **7** 开始[开发接力](docs/tasks.md)，逐步验收，审查与验证可以并行 |
| 整理经验 | 按 **I** 再按 **Alt+M** 看[记忆星图](docs/agents.md)，按 **L** 从回复整理技能草稿 |
| 核对理解与改动影响 | 书院内按 **Alt+Q** 进入[研习室](docs/realms.md)，答题并查看源码依据 |
| 在城市中办事 | 按 **M** 搜「星港驿站」并出发，到站按 **F** 进入。设置里可切换[星港天色](docs/city.md) |
| 请 Ken 审查代码 | [配置好 Ken](docs/codex.md) 后按 **Alt+C** 搭话，在项目目录按同一组键起草审查请求 |
| 从本机项目开始讨论 | 按 **P** 去项目大厦，或按 **O** 进文件馆，选好文件再起草问题 |

## Usage

在 Linux 桌面准备 Node.js ≥ 22.16、可从 PATH 调用的 OpenClaw CLI 和已运行的本机非 TLS 网关。仓库自带前端构建产物，在仓库根目录执行即可。

```bash
./start.sh --read-only
```

首次建议只读浏览，按 **?** 查快捷键。要发送消息，先在终端按 **Ctrl+C** 停止只读进程，再运行 `./start.sh`。实际派发会使用智能体的工具权限，可能产生模型费用。请勿分享一次性启动地址。

启用本地 [CodeGraph 调用链](docs/realms.md)时，首次在 Deck 根目录执行 `npm ci --omit=dev --ignore-scripts`。未安装也能浏览基础图谱。

## Link

- [启动与对话](docs/usage.md) · [快捷键速查](docs/keyboard.md) · [档案与转达](docs/agents.md) · [协作与汇报](docs/tasks.md)
- [书院、悬赏与飞靶](docs/realms.md) · [街区与飞行](docs/city.md) · [附件与预览](docs/files.md) · [权限、缓存与排障](docs/operations.md)
- [开发与验证](docs/development.md) · [验证记录](evidence/world-6.0.0.md) · [美术资源](ASSETS.md)
- [里程碑](MILESTONES.md) · [维护约定](AGENTS.md) · [当前基线](MEMORY.md) · [版本沿革](memory/2026-12-24.md)
