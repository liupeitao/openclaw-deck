# 维护 OpenClaw Deck

先看[当前基线](MEMORY.md)、[使用指南](docs/usage.md)和[开发与验证](docs/development.md)。用 `git status -sb`、`git log -1 --oneline` 和 `git remote -v` 核对工作树与目标仓库，保留已有的本地修改。

## 先确定改动位置

- [前端入口](src/main.tsx)负责场景和窗口切换。[快捷键帮助](src/help.tsx)和[阅读键位](src/readKeys.ts)要与实际处理逻辑一致。修改键位后检查中文输入法、草稿、弹窗返回和搜索焦点。
- [本机服务](server/main.mjs)启动 HTTP 和网关客户端。[HTTP 层](server/http.mjs)校验入口和请求，[Board](server/board.mjs)分发操作，[网关适配器](server/gateway.mjs)处理连接与短时授权。
- [本机文件库](server/library.mjs)和[会话文件解析](server/resolve.mjs)分别处理目录边界和会话归属。修复预览时同时检查越界路径、同名文件和跨会话访问。
- 前端从 `src/` 和 `public/` 构建。仓库跟踪 `dist/`，前端变更后运行 `npm run build` 并核对产物。只改文档时保留原构建产物。

## 如何验证

1. 用 [fixture](tests/fixture.mjs) 和临时文件做浏览器测试。需要协议写入时参考[隔离网关测试](tests/gateway.mjs)，避免操作日常网关、真实任务和用户文件。
2. 运行 `npm test`，再按[测试范围](docs/development.md)选择浏览器或集成测试。改权限、文件读取或写操作时验证拒绝路径，保留只读模式和管理操作的二次确认。
3. README 面向用户，按 Motivation、Effect、Highlight、Usage、Link 排列，尽量控制在 80 行内。AGENTS.md 保持在 100 行内。详细步骤写在 `docs/`。
4. [MEMORY.md](MEMORY.md) 记录当前基线，[MILESTONES.md](MILESTONES.md) 区分已交付能力和待验证项。按日期将变更过程放在 `memory/`，脱敏验证结果放在 `evidence/`，注明对应版本、条件和复核方法。更新入口后检查相对链接和命令。
5. 录屏使用独立浏览器和模拟数据。隐私显示仍可能露出名称和完整正文。检查视频、封面及 `git diff --cached`，排除配置、启动地址、凭据、真实会话及 `.local/`。用 `git diff --cached --check` 检查格式。
