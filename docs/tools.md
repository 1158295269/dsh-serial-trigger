# 工具与解码器

## serial_status

无参数。返回：

```json
{
  "ports": [{ "path": "COM6", "friendlyName": "USB Serial Port (COM6)", "open": false }],
  "open": { "path": "COM6", "baud": 115200, "filePath": "D:\\logs\\COM6-20261205-010203.slog", "bytesRx": 1234, "bytesTx": 0, "durationSec": 42.1 },
  "lastFile": null,
  "adapter": { "name": "telemetry", "type": "line", "channels": [{ "id": "temp" }], "source": "file" }
}
```

## serial_query

```json
{ "mode": "summary", "pattern": "ERROR|timeout", "maxLines": 200000, "top": 15, "samples": 8 }
```

- `summary`：把相似行归一成模板，返回计数、速率、方向分布、少量样本。适合先了解日志构成。
- `search`：正则检索，返回有限命中（及可选上下文）；必须给 `pattern`。
- 扫描是流式的，不会把整份文件读进内存；默认 20 万行预算，超出会标 `truncated`。

## serial_decode

输入一个 adapter spec（对象或 `specPath`）：

```json
{
  "type": "line",
  "name": "telemetry",
  "pattern": "T=([-0-9.]+)\\s+H=([-0-9.]+)",
  "includeTx": true,
  "channels": [
    { "id": "temp", "label": "温度", "unit": "C", "group": 1 },
    { "id": "hum", "label": "湿度", "unit": "%", "group": 2 }
  ]
}
```

或 HEX 帧：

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
    "hum": { "offset": 5, "type": "u8" }
  },
  "channels": [
    { "id": "temp", "label": "温度", "unit": "C", "field": "temp", "scale": 0.1 },
    { "id": "hum", "label": "湿度", "unit": "%", "field": "hum" }
  ],
  "checksum": { "algorithm": "sum8", "from": 0, "to": -2, "storedAt": -1 }
}
```

返回紧凑结果：`adapter`、`source`、`stats`（帧数/匹配/校验失败/重同步/样本数）、`channels`（min/max/mean/last/points）、`preview`（前 10 帧或行）。默认激活为面板的 adapter；`activate:false` 可只试解析。

### 帧长度语义

- `includesHeader:true`：长度字段的值就是总帧长（可加 `adjust`）。
- `includesHeader:false`：总帧长 = `headerSize + 长度值 + tailSize + adjust`。
- 不写 `length` 时用 `fixedLength`。
- 找不到同步字会丢弃垃圾字节并计 `resyncs`；长度非法会逐字节重同步并计 `lengthErrors`；校验失败只计数，不丢帧。

### 字段与校验

- 字段 `offset` 相对帧首；负偏移不支持（用 `tailSize` 预留尾部）。
- 负索引：`from:-1` 表示最后一字节；`to:-2` 表示倒数第二；`storedAt:-1` 表示校验值在最后一字节（CRC16 用 `-2` 起两字节）。
- 校验算法：`sum8`（累加和 8 位）、`xor8`、`crc16modbus`（小端存放）。

## serial_wave

```json
{ "width": 1100, "height": 460, "tMinSec": 0, "tMaxSec": 10, "yMin": 0, "yMax": 5, "channels": ["temp"], "out": "D:\\work\\wave.png" }
```

- 使用 active adapter，除非传 `spec`/`specPath`。
- 时间单位：秒，相对第一个样本。
- 不传 `out` 时写到系统临时目录，返回路径；agent 用 `read_image` 查看。
- 返回实际使用的坐标范围，便于下一次精确放大。

## serial_send

```json
{ "text": "AT", "append": "crlf" }
{ "hex": "AA 55 01 02" }
```

- `hex` 优先于 `text`；要求偶数个十六进制字符。
- 行尾：`none`/`cr`/`lf`/`crlf`。
- 写回调超过 2.5 秒会返回 `E_SEND_TIMEOUT`，但尝试发送的字节仍会记入录制，便于回查。

## 数据来源

- `source:"file"`（默认）读当前录制或最后一个录制文件。
- `source:"live"` 读内存里最近的实时窗口（4 MiB），不落盘。
- adapter 会记住 `source`，面板波形据此选择实时/文件。
