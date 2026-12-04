# dsh-serial-trigger

面向 [DSH](https://github.com/deepseek-ai/dsh) 的极简串口调试插件：人来打开一个串口并选择保存目录，原始字节自动流式落盘；agent 只读数据、按需解码和画图，不把整份日志塞进上下文。

## 为什么

串口日志通常既**太大**（塞不进模型上下文）又**太原始**（文本、二进制、HEX 帧混在一起）。这个插件把字节留在磁盘上，只给 agent 小而准的视图：

- 模板聚类与出现速率，而不是原始行；
- 解码后的具名通道，而不是无结构字节流；
- 渲染好的波形图片，而不是几千个采样点；
- 需要细看时，给有限样本和精确坐标范围。

## 设计

- **端口开关归人。** 面板负责打开/关闭；agent 只读生命周期，只能发送字节。
- **单端口、单文件。** 首版一次只录一个端口；关闭端口即结束文件。
- **选目录，不选文件名。** 文件名为 `<端口>-<时间戳>.slog`，冲突时自动 `-1`、`-2`。
- **字节是真相。** `.slog` 保存原始 RX/TX 字节和单调/墙钟时间戳，所有视图都由它派生。
- **没有索引、清理和归档。** 录制就是用户自己目录里的普通文件，插件之后不会扫描或删除。
- **没有 FSM、没有扫描规则。** 解析由 agent 针对具体协议写的小 JSON 解码器承担。

## 安装

从 DSH 插件市场搜索 "serial" 安装，或加入 profile：

```bash
dsh plugin add dsh-serial-trigger
```

也可以把工作副本链接进 profile 的 `node_modules`，再在 profile bundle 列表里挂载。

## 使用

1. 点击左侧栏 **串口**。
2. 选择端口、波特率和保存目录，点 **开始录制**。
3. **终端** 页实时显示收发；点 **结束录制** 会刷新并关闭文件。
4. 让 agent 处理这次录制：先 `serial_status`，再按需 `serial_query` / `serial_decode` / `serial_wave` / `serial_send`。

agent 激活解码器后，面板出现 **波形** 页：滚轮缩放、拖动平移、双击全览、勾选通道。agent 端 `serial_wave` 生成同源 PNG 供 `read_image` 查看。

## 工具

| 工具 | 作用 |
| --- | --- |
| `serial_status` | 列出真实端口、当前打开的端口、当前/上次录制、激活的解码器。 |
| `serial_query` | 模板聚类（计数/速率）或有限正则命中；永远不返回整份文件。 |
| `serial_decode` | 运行文本行或 HEX 帧解码器，返回紧凑统计和通道范围，并激活面板适配器。 |
| `serial_wave` | 把解码后的通道渲染成 PNG，可指定时间/Y 范围，供 `read_image`。 |
| `serial_send` | 在打开的端口上发文本或 HEX 字节（可加 CR/LF）。 |

agent 不能打开或关闭端口。

## 解码器 spec

spec 是一个 JSON 对象（或 JSON 文件路径），支持两种。

### 文本行

```json
{
  "type": "line",
  "name": "demo-telemetry",
  "pattern": "T=([-0-9.]+) H=([-0-9.]+)",
  "lineEnding": "any",
  "includeTx": true,
  "channels": [
    { "id": "temp", "label": "温度", "unit": "C", "group": 1 },
    { "id": "hum", "label": "湿度", "unit": "%", "group": 2 }
  ]
}
```

每行用 JavaScript 正则匹配，每个通道取一个捕获组，再应用 `scale`/`offset`。

### HEX 帧

```json
{
  "type": "frame",
  "name": "sensor-frame",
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

字段类型：`u8 i8 u16le u16be i16le i16be u32le u32be i32le i32be f32le f32be`。
校验：`sum8`、`xor8`、`crc16modbus`；负索引从帧尾算。

`serial_decode` / `serial_wave` 也可以用 `specPath` 传 JSON 文件。

## 录制格式

`.slog` 是追加写入的小端容器：64 字节头（magic `DSHSLOG1`、版本、创建时间、端口、波特率）+ 记录（负载长度、单调微秒、墙钟毫秒、kind（RX/TX）、flags、原始字节）。录制被截断时，读取端能恢复完整记录前缀。格式是内部实现，不需要用户编辑。

## 限制与安全

- 一次一个端口。
- HTTP 路由是面板自己的同源接口，不是通用远程 API；不要把 DSH Web 服务暴露到不可信网络。
- 打开/关闭端口、发送字节都作用于真实硬件；录制前确认端口选对。

## 开发

```bash
node --test --test-force-exit "test/*.test.mjs"   # 59 项
```

更多说明见 [docs/](docs/README.md)。

## 许可证

MIT
