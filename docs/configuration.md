# 配置

首版没有必需的插件配置。

## 可选

`src/index.mjs` 接受一个 `waveDir` 设置，作为 `serial_wave` 默认 PNG 目录；默认是系统临时目录下的 `dsh-serial-trigger`。

## 录制位置

每次打开端口时由用户在面板里选择。插件不维护全局 dataRoot，也不会自动清理旧文件。

## 播放/回放

首版不支持。录制文件是普通 `.slog`，可以留在磁盘上供后续版本或外部工具读取。

## 依赖

- Node.js >= 24
- DSH >= 0.2.1-rc.2
- `serialport` ^13
