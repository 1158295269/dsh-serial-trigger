## What

<!-- 一段话：改了什么、为什么。 -->

## Checklist

- [ ] 测试已加/更新（成功路径和错误信封）。
- [ ] 工具结果是 lossless JSON（无 `undefined`/`NaN`/`Buffer`）。
- [ ] 测试收尾关闭端口/文件句柄，无泄漏。
- [ ] 录制文件不被自动删除/移动；`.slog` 兼容性说明。
- [ ] 文档同步：`README` / `docs/` / `SKILL.md`（模型契约变化时）。
- [ ] 无真机时说明 mock 覆盖；真机验证写明端口/芯片/接线。
- [ ] `npm pack --dry-run` 只包含预期文件。

## Test evidence

<!-- 命令与结果摘要。 -->
