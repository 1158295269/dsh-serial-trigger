---
name: dsh-serial-trigger
description: 抓串口、自动化落盘、文本查询、HEX 解码和波形查看。当需要观察真实串口数据、回查一段录制、把无结构字节流变成通道、或让 agent 自己写协议解析规则时使用。
---

# dsh-serial-trigger

## 何时使用

- 用户说“打开串口/录一段/抓一下串口日志/看波形/解析这个 HEX 协议”。
- 需要在不把整份日志塞进上下文的前提下，了解日志里有什么、有没有异常、数值范围如何。
- 需要基于真实串口数据做调试、对比、复现。

## 硬规则

1. **端口开关归人。** 你只能读、查询、解码、画图、发送；不能打开或关闭端口。没有打开端口时，让用户在左侧栏“串口”面板里打开并选保存目录。
2. **一次一个端口。** 用户关闭端口即结束本次录制，不要试图换端口。
3. **先看再抓。** 不要一上来就要求把日志贴进对话；优先用 `serial_query` 的模板聚类和 `serial_decode` 的统计。
4. **不要猜协议。** 拿不准帧结构时，先解码少量样本、看 preview、再调整 spec；不要硬编 CRC 或长度含义。
5. **发送是真实硬件动作。** 发之前确认端口和内容；未知设备不要随便发可能改变状态的命令。

## 快速流程

1. `serial_status` —— 获取端口列表、当前打开的端口、文件路径、字节数、已激活适配器。
2. 如果没有打开端口：请用户在“串口”面板选择端口/波特率/保存目录并开始录制。
3. 有数据后：
   - 先 `serial_query({mode:"summary"})` 看模板和速率；
   - 再 `serial_query({mode:"search", pattern:"..."})` 定位异常行；
   - 需要数值通道时写 adapter spec，`serial_decode` 验证；
   - 需要看形态时 `serial_wave` 生成 PNG，再用 `read_image` 查看。
4. 需要发指令时 `serial_send`（text 或 hex，可 append cr/lf/crlf）。
5. 需要长时间实时观察时，提醒用户保持面板打开；录制结束后可以继续查询文件。

## 工具选择

| 想知道 | 用 |
| --- | --- |
| 端口/文件/字节数 | `serial_status` |
| 日志里有哪些行、多频繁、有没有变化 | `serial_query({mode:"summary"})` |
| 搜异常关键字/错误码 | `serial_query({mode:"search", pattern:"ERROR|timeout"})` |
| 文本协议变成温度/电压等通道 | `serial_decode` + line spec |
| HEX 帧协议变成字段和通道 | `serial_decode` + frame spec |
| 看波形/振荡/毛刺 | `serial_wave` + `read_image` |
| 给设备发命令 | `serial_send` |

## Adapter spec 写法

### 文本行

```json
{
  "type": "line",
  "name": "telemetry",
  "pattern": "T=([-0-9.]+)\\s+H=([-0-9.]+)",
  "includeTx": true,
  "channels": [
    { "id": "temp", "label": "温度", "unit": "C", "group": 1 },
    { "id": "hum",  "label": "湿度", "unit": "%", "group": 2 }
  ]
}
```

- pattern 是 JavaScript 正则；group 是 1-based 捕获组。
- 有缩放时用 `scale`/`offset`，例如 0.1 表示原始值乘 0.1。
- 如果日志是纯 RX 而你想同时解析 TX 回显，加 `"includeTx": true`。

### HEX 帧

```json
{
  "type": "frame",
  "name": "sensor",
  "sync": [170, 85],
  "length": { "offset": 2, "size": 1, "endian": "le", "includesHeader": false },
  "headerSize": 3,
  "tailSize": 1,
  "fields": {
    "temp": { "offset": 3, "type": "i16le" },
    "hum":  { "offset": 5, "type": "u8" }
  },
  "channels": [
    { "id": "temp", "label": "温度", "unit": "C", "field": "temp", "scale": 0.1 },
    { "id": "hum",  "label": "湿度", "unit": "%", "field": "hum" }
  ],
  "checksum": { "algorithm": "sum8", "from": 0, "to": -2, "storedAt": -1 }
}
```

- `length.includesHeader=false` 表示长度字段是“负载长度”，总帧长 = headerSize + 负载 + tailSize；`true` 表示长度字段直接给总帧长（可用 `adjust` 微调）。
- 字段 offset 相对帧首；负索引从帧尾算（如 `-1` 是最后一字节）。
- 支持类型：u8/i8/u16le/u16be/i16le/i16be/u32le/u32be/i32le/i32be/f32le/f32be。
- 校验：sum8 / xor8 / crc16modbus；`from`/`to`/`storedAt` 支持负索引。

### 复用 spec 文件

把 spec 写到工作区（例如 `.serial/adapters/my-proto.json`），工具用 `specPath` 传路径。这样用户可以审查、你可以迭代，面板也会复用同一个 active adapter。

## 约定

- 文件是 `<端口>-<时间戳>.slog`，用户选目录；不要建议插件改名或归档。
- 录制文件是用户资产；不要删除、移动或改写。
- 波形 PNG 默认写到临时目录；需要交付时用 `out` 指定工作区路径。
- 查询有扫描预算（默认 20 万行）；大文件先 summary，再缩小 pattern 或用 `maxLines`。
- 面板的“波形”页只显示你最近一次 `serial_decode` 激活的 adapter；换协议时重新 decode 即可。

## 常见错误

| 错误 | 原因 | 处理 |
| --- | --- | --- |
| `E_NO_FILE` | 还没有录制 | 让用户先打开端口录一段 |
| `E_PORT_NOT_OPEN` | 端口已关闭 | 让用户重新打开；不能自己开 |
| `E_BAD_SPEC` | spec 字段不合法 | 按提示修 pattern/fields/channels |
| `E_SEND_TIMEOUT` | 驱动写回调没返回 | 检查设备是否在收、是否需要流控；可重试 |
| `E_NO_ADAPTER` | 面板还没有解析规则 | 先 `serial_decode` |
