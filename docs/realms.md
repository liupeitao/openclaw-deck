# 星港全舆图

[首页](../README.md) · [键位](keyboard.md) · [飞行](city.md) · [验证记录](../evidence/atlas-5.0.0.md)

按 **M**，直接打字搜地点。按 **Enter** 直达，或选地名旁的飞机图标走空中航线。也可以搜 `academy`，按 **↓** 再按 **Enter**，到门前按 **F**。输入角色名字则飞到角色身边。以下截图使用模拟数据。

![全舆图上的三处目的地和自动航线](atlas.webp)

## 西北 · 问津书院

![飞抵书院，遇到头戴斗笠、手持卷轴的砚舟](approach.webp)

1. 在藏书阁选一个本机仓库，也可以在项目大厦或文件馆进入项目目录后按 **Alt+A**。找不到项目时，先核对[允许浏览的目录](files.md)。若希望开放自己的工作目录，可按需用 `DECK_LIBRARY_ROOTS="$HOME/work" ./start.sh` 启动。
2. 选一件想弄明白的事。以 Deck 的文件预览为例，先猜请求进了哪个文件，再依次看 README、启动清单、入口和引用关系。**← →** 换课。右侧可搜文件与符号，也能沿导入和反向引用走到路线之外。
3. **V** 读原文。点符号或引用行号，核对它具体做了什么。用最后的测试题检验判断。进度记在当前浏览器来源，项目变化后可点右上角重新分析。
4. **T** 起草给砚舟的问题。默认包含项目路径、课次、文件、符号和导入线索。展开预读、确认并勾选后，才会另附当前文件前 40 行内的节选，最多 2,400 个字符。可编辑、删减，按 **Enter** 才发送。智能体能读到的文件另受它自身的权限约束。

![问津书院的章节、代码位置和引用图谱](academy.webp)

[本地分析](../server/academy.mjs)只读已开放的目录，无需执行 Git、安装依赖或运行项目。优先看清单显式声明的入口和简单的 Node 等启动命令，再参考文件名。支持部分 JS/TS、Python、Rust 和 C/C++ 静态引用。动态加载、别名和多行语法可能漏掉，导入链不能证明运行时调用顺序。

一次分析最多访问 100 个目录、130 页目录列表，记录 600 个候选文件，读取总量最多 8 MiB，单文件超过 192 KiB 跳过。触及限制或部分文件不可读时会提示采样。课程元数据可在当前标签页复用一分钟。想看更深的模块，可以直接从子目录再进书院。

### 独立讲师砚舟

![与砚舟当面对话，选择找入口、追请求或练习题](lecturer.webp)

未安装讲师也可以独立读码。安装前阅读 [OpenClaw 模板说明](https://docs.openclaw.ai/cli/templates)、[模板清单](../templates/yanzhou/CLAW.md)、[授课契约](../templates/yanzhou/workspace/AGENTS.md)和[身份](../templates/yanzhou/workspace/IDENTITY.md)。已安装 `yanzhou` 的环境请跳过创建。

在项目根目录执行以下检查。模板使用 `sub2api-opencodego/deepseek-v4.1-flash`，需本机已有相应提供方和模型访问权限。其他环境需先修改模板副本的模型 ID。

```bash
openclaw templates validate ./templates/yanzhou
openclaw templates add "$PWD/templates/yanzhou" --agent-id yanzhou --dry-run --json
```

确认计划只新增一个独立角色与工作区，没有额外插件、MCP 或自动化。审阅源码并信任本地模板后，再按 CLI 提示确认安装，随后设置新会话只读。

```bash
openclaw templates add "$PWD/templates/yanzhou" --agent-id yanzhou
openclaw config set agents.entries.yanzhou.newSessionPermissionMode read-only
```

部分 CLI 会对未发布的本地模板要求额外确认。请先核对上述预演结果。刷新 Deck，搜索 `yanzhou`，到达后按 **F** 对话。讲师按「先猜、循迹、验证」讲解，契约要求每轮最多新读三个相关文件。契约用于约束讲解行为，实际权限仍由 OpenClaw 控制。

## 东北 · 云阙关

![按来源、仓库或任务类型筛选悬赏令](bounties.webp)

**↑ ↓** 选择，**Enter** 读令。按项目、类型或文字筛选，按 **J / K** 滚动，**D / U** 翻半屏。可以打开原单，或选一位智能体起草分析请求。草稿只带项目、编号、标题和链接，正文留在详情中。Deck 不会自动派发、评论、关闭或合并。

**最近一个月**按仓库最近 30 天是否有推送判断。符合条件的仓库会列出仍开放的 Issue 和 PR，包括一个月前创建的老单。按更新时间排序，读取过程中逐仓更新。每个来源同时核对两座仓库，最多发现 300 座，每仓每类最多 200 条。遇到限流会暂停该来源并提示。

### 在本机接入 Gitee

在仓库根目录的 `.local/sources.json` 中登记来源，重启 Deck 后进云阙关。文件不随 Git 分发。以下配置引用已有的本机 Gitee CLI 凭据，读取位置是 `~/.config/gitee/token`。

```json
{
  "sources": [
    { "id": "recent", "kind": "gitee", "name": "近月仓库", "recent": true, "credential": "gitee-cli" }
  ]
}
```

也可以用 `"tokenEnv": "DECK_FEED_GITEE"` 替换 `credential` 字段，由服务进程读取环境变量。只授予所需的读取权限。Gitee 请求固定发往官方 HTTPS 主机，浏览器只接收来源描述与任务信息。目录缓存 5 分钟，仓库任务缓存 1 分钟，完整列表在标签页内可直接复用 30 秒。右上角刷新可强制重新核对。

### 离线试用与新增来源

点「导入 JSON」选择不超过 4 MiB 的文件，在浏览器本地解析。可用以下模拟数据试读。

```json
[
  { "number": "I01", "title": "检查观测站时钟", "project": "demo/tides", "kind": "issue", "body": "## 验收\n\n确认跨日曲线连续。" },
  { "number": "12", "title": "增加午夜回归测试", "project": "demo/tides", "kind": "pr" }
]
```

[任务适配器](../server/bounties.mjs)通过 `registerSource(kind, list, discoverProjects?)` 注册。固定来源实现 `list(config, request)`，返回 `{ items, warning? }`。动态来源可另提供 `discoverProjects(config, request, page)`，返回 `{ projects, next, partial }`。列表隐藏正文，按来源和任务键从服务缓存读详情。前端按来源类型绘制建筑、配色和名称。

简单 HTTPS JSON 源可用 `kind: "json"`、`endpoint`、`list` 和 `fields` 映射嵌套字段，复用[归一化逻辑](../server/feed.mjs)及[任务字段](../server/feed.d.mts)。浏览器不能指定远程接口。实际启用哪些来源取决于本机配置。

## 南方 · 鸣镝泽

![湖光、远山和飞靶起始画面](range.webp)

**空格** 开始 45 秒挑战。鼠标或触屏直接点靶，键盘用方向键或 WASD 移动，**Tab** 切换锁定目标，**空格** 射击。普通靶 100 分，金靶 250 分，靶心加 50 分，连续命中还有加成。**P** 暂停或继续，失焦自动暂停。进行中按 **Esc** 暂停，再按一次离开。最佳成绩保存在当前浏览器来源。
