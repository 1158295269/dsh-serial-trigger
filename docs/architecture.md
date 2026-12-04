# 架构

首版刻意保持很小：一个端口服务、一个录制写入器、一个解码器运行时、一个面板。

## 模块

| 文件 | 职责 |
| --- | --- |
| `src/index.mjs` | DSH 入口：挂载工具和面板 HTTP 路由，注册 dispose。 |
| `src/service.mjs` | 单端口状态机：打开、写入、发送、关闭、实时行窗口、adapter 激活。 |
| `src/record.mjs` | 选目录、生成文件名、创建 `.slog` writer。 |
| `src/codec.mjs` | `.slog` 二进制读写、截断恢复。 |
| `src/serial-backend.mjs` | serialport 适配层，错误翻译。 |
| `src/lines.mjs` | 串口字节流到行的增量装配（any/crlf/lf）。 |
| `src/query.mjs` | 模板聚类、正则检索、行统计；流式扫描。 |
| `src/decode.mjs` | line/frame 解码器 spec 校验与运行时。 |
| `src/wave.mjs` | 纯 JS PNG 波形渲染（zlib，无原生依赖）。 |
| `src/tools.mjs` | 5 个 agent 工具与统一错误信封。 |
| `src/api.mjs` | 面板 HTTP 路由。 |
| `client/client.js` | 全局面板 React 组件（终端 + canvas 波形）。 |

## 数据流

```
serial driver
   └─ onData ─▶ service._record ─┬─▶ SlogWriter.append (raw bytes + timestamps)
                                 ├─▶ live ring (4 MiB, for source:"live")
                                 └─▶ LineAssembler ─▶ live line ring (panel /tail)
```

- 文件是唯一持久数据；live 只为面板实时显示和解码服务。
- 关闭端口时 flush writer 并保留 `lastFile`；没有索引/数据库。
- agent 工具不持有磁盘句柄，查询/解码时打开文件、流式读取、关闭。

## 并发与错误

- 打开/关闭串行化；同一时刻只允许一个端口。
- 写串口有超时，避免驱动不回调把工具/面板拖死。
- 所有工具返回 `{ok:true,data}` 或 `{ok:false,error:{code,message,hint,fix,retryable}}`。

## 为什么砍掉旧东西

FSM、扫描规则、marks、SQLite 索引、归档/清理/所有权都服务“长期自动抓取 + 回查”。首版把它收敛成“人开一次端口 → 一份文件 → agent 按需看”，少一层状态就少一类 bug 和上下文负担。
