# 贡献

## 分支与提交

- 从 `main` 建分支开发；合并前 rebase，合并用 `--no-ff`。
- 提交信息用中文 conventional 前缀（`feat(范围): ...`、`fix(范围): ...`、`docs: ...`、`test: ...`、`chore: ...`）。

## 开发

```bash
node --test --test-force-exit "test/*.test.mjs"
node --check client/client.js
npm pack --dry-run
```

- 新增/修改行为必须有测试，覆盖成功路径和错误信封（`ok:false` + code/hint/fix）。
- 工具结果必须是无损 JSON（不出现 undefined/NaN/Buffer）。
- 服务/测试不得泄漏打开的端口或文件句柄；`SerialService.dispose()` 必须能收尾。
- 面板改动后手动验证：打开串口 → 终端 → 结束录制 → agent decode → 波形 → 发送。

## 文档

- 用户向：`README.md`、`README.zh-CN.md`、`docs/`。
- 模型向：`SKILL.md`（工具契约、spec、错误处理变化时同步）。
- 行为变化写进 `CHANGELOG.md`。

## 硬件

- 无真机时跑 mock backend 测试即可；真机验证请在 PR 描述中写清端口、芯片、接线和“未验真机”/“已验真机”。
- 不要提交真实设备日志中的凭据。
