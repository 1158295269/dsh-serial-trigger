# 更新日志

## 1.0.0

极简重写：从“抓取/索引/状态机”收敛为“人开一次端口 → 一份文件 → agent 按需看”。

### 新增

- 全局面板（左侧栏“串口”，`sidebar.panellist` + `main` key），不依赖会话。
- 人工打开单端口并选择保存目录，自动命名 `<端口>-<时间戳>.slog`。
- 录制流式落盘：原始 RX/TX 字节 + 单调微秒 + 墙钟毫秒；关闭端口即结束。
- `serial_status`：端口、当前/上次录制、字节数、active adapter。
- `serial_query`：模板聚类/计数/速率/方向分布、有限正则命中；不把整份日志塞进上下文。
- `serial_decode`：line（正则捕获组）与 frame（sync/长度/字段/校验）两种 JSON spec；支持 sum8/xor8/crc16modbus。
- `serial_wave`：纯 JS PNG 渲染；可指定时间/Y 范围、通道；agent 用 `read_image` 查看。
- 面板波形页：canvas 缩放/平移/双击复位/通道开关；与 agent PNG 同源。
- `serial_send`：文本或 HEX，可加行尾；agent 可发送但不能开/关端口。
- 写串口超时（2.5s），避免驱动不回调把面板/工具挂死。

### 移除

- FSM、scan 规则、marks、SQLite 索引、captures 历史、归档/清理/所有权。
- 会话内 `conversation.view` 面板（改为全局面板）。
- 旧的 capture/replay/export 工具与对应文档。

### 变更

- 版本改为 1.0.0；文件格式仍是 `.slog`，但不再建索引。
- 面板需先填写/选择保存目录；“浏览…”走系统目录选择器。
- 测试重写为 59 项：record/service/query/decode/wave/tools/api/entry + codec/backend。

## 0.3.13

- 修复归档删除面板录制与 `.marks` 侧车清理的文档/行为不一致。

更早版本见 git 历史。
