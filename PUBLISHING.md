# 发布

发布前检查：

```bash
node --test --test-force-exit "test/*.test.mjs"
node --check client/client.js
npm pack --dry-run
```

- 版本按 semver：本次为 `1.0.0`（行为与工具集有破坏性变化）。
- `files` 只包含 `src client cordis.patch.yml docs SKILL.md README...`；不要包含本地录制、`.local`、测试输出或 `bin` 开发脚本。
- 发布后同步更新市场条目（description / 分类 / README 链接）。
- 市场描述不要声称首版没有的能力（归档、索引、FSM、回放）。
