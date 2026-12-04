# 故障排查

## 面板打开但报 "bad JSON from /state"

服务端插件没有挂载成功。查看 `~/.dsh/logs/desktop-next.log` 中 `serial-trigger: mount failed` 的异常；常见原因是 DSH 工具契约变化（例如缺少 `output` 声明）。修好后重启 DSH。

## 面板显示“没有端口”

- 串口被其他程序占用：关闭串口助手/烧录工具后刷新。
- 驱动未安装：设备管理器确认 COM 口存在。
- 服务端 `serial_status` 有端口但面板没有：先刷新，或重开面板。

## 点开始录制没有反应 / 报“先选择/填写保存目录”

- 目录是必填的；点 **浏览…** 用系统选择器，或手动输入绝对路径。
- 目录不可写会返回 `E_BAD_DIR`。
- 端口被占用会返回 `E_PORT_BUSY`。

## 终端没有行

- 设备没发数据（RX 0 B）。
- 数据没有换行：行装配器会缓冲最后一段；发送时选择 CR/LF/CRLF，或等后续字节/关闭端口。
- 过滤框有内容。

## 波形是空的

- 还没有 adapter：让 agent 先 `serial_decode`。
- adapter 没匹配到帧/行：看 `serial_decode` 的 `stats` 和 `preview`，调整 pattern/sync/length。
- 所有通道被勾选隐藏。

## serial_send 返回 E_SEND_TIMEOUT

驱动写回调 2.5 秒未返回。字节可能已进入驱动缓冲并实际发出；检查接收端、流控配置，或重试。超时尝试仍会记入录制，可回查。

## 重启后对话怎么继续

面板状态是全局的，但端口不会跨进程保持打开；DSH 重启后需要重新打开端口。agent 的上下文仍在原会话里。

## 录制文件能直接看吗

`.slog` 是二进制容器，不设计成手改。需要原始字节时用 agent 的 `serial_query`/`serial_decode`，或后续用独立读取器解析。
