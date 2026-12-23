# v5.5.0 · 项目版本轨迹

[操作说明](../docs/city.md) · [本版记录](../memory/2026-12-24.md)

- lptos 上 `npm run build` 和 `npm test` 通过，76 项。临时 Git 仓库验证中文文件名、子目录、首提交、指定版本比较、工作树与 index 不变。越界路径、外部过滤器和旧 HEAD 被拒绝。见[项目测试](../tests/project.test.mjs)。
- `npm run codex` 使用模拟网关与临时仓库，验证 Alt+G 打开版本轨迹、文件差异与 Ken 审查草稿，确认发送前未创建会话。未触发真实 Gitee 或网关写操作。
