# dsh-serial-trigger

Minimal serial debugging for [DSH](https://github.com/deepseek-ai/dsh): a human opens one serial port into a chosen directory, raw bytes stream to disk, and the agent queries, decodes and visualizes the recording without pulling the whole log into its context.

## Why

A serial log is usually both **too large** for a model context and **too raw** (HEX frames, mixed text and binary). This plugin keeps the bytes on disk and gives the agent small, purposeful views of them:

- template counts and rates instead of raw lines;
- decoded channels instead of an undifferentiated byte stream;
- a rendered waveform image instead of thousands of samples;
- bounded samples and exact axis ranges when it needs to look closer.

## Design

- **The human owns the port.** Open and close happen in the panel; the agent is read-only for lifecycle and may only send bytes.
- **One port, one recording.** First version records a single port at a time. Closing the port ends the file.
- **Choose a directory, not a filename.** The file is named `<port>-<timestamp>.slog` inside the chosen directory; collisions get `-1`, `-2`.
- **Bytes are the truth.** `.slog` keeps raw RX/TX bytes plus monotonic and wall-clock timestamps. Every view is derived from it.
- **No index, no cleanup, no archive.** The file is an ordinary file the user owns. The plugin never deletes or scans it later.
- **No FSM, no scan rules.** Parsing lives in small JSON decoder specs the agent writes for the protocol at hand.

## Install

From the DSH plugin market (search "serial"), or add it to a profile:

```bash
dsh plugin add dsh-serial-trigger
```

A linked working copy works too: put the repository in the profile's `node_modules` and mount it through the profile bundle list.

## Use

1. Open the **串口** entry in the sidebar.
2. Choose the port, baud rate and save directory, then click **开始录制**.
3. Watch lines arrive in **终端**; click **结束录制** to flush and close the file.
4. Ask the agent to work on the recording. It calls `serial_status` first, then `serial_query`, `serial_decode`, `serial_wave` or `serial_send`.

The panel also shows a **波形** tab once the agent has activated a decoder spec: wheel to zoom, drag to pan, double-click to fit, checkboxes to hide channels. The agent gets the same data as a PNG through `serial_wave`.

## Tools

| Tool | What it does |
| --- | --- |
| `serial_status` | Lists real ports, the open port, the current/last recording and the active adapter. |
| `serial_query` | Returns template clusters with counts/rates or bounded regex hits; never the whole file. |
| `serial_decode` | Runs a text-line or HEX-frame decoder spec, returns compact stats and channel ranges, and activates the adapter for the panel. |
| `serial_wave` | Renders decoded channels to a PNG with explicit axis ranges, for `read_image`. |
| `serial_send` | Sends text or HEX bytes on the open port (optional CR/LF). |

The agent cannot open or close the port.

## Decoder specs

A spec is a JSON object (or a JSON file path). Two kinds are supported.

### Text lines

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

Each line is matched by a JavaScript regex; each channel reads one capture group, then applies `scale` and `offset`.

### HEX frames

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
    "hum":  { "offset": 5, "type": "u8" },
    "flags":{ "offset": 6, "type": "u8" }
  },
  "channels": [
    { "id": "temp", "label": "温度", "unit": "C", "field": "temp", "scale": 0.1 },
    { "id": "hum",  "label": "湿度", "unit": "%", "field": "hum" }
  ],
  "checksum": { "algorithm": "sum8", "from": 0, "to": -2, "storedAt": -1 }
}
```

Supported field types: `u8 i8 u16le u16be i16le i16be u32le u32be i32le i32be f32le f32be`.
Supported checksums: `sum8`, `xor8`, `crc16modbus`. Negative indices count from the end of the frame.

A spec can also be validated or reused by passing `specPath` to `serial_decode` / `serial_wave`.

## Recording format

`.slog` is an append-only little-endian container:

- 64-byte header: magic `DSHSLOG1`, version, creation time, port name, baud;
- records: payload length, monotonic µs, wall-clock ms, kind (RX/TX), flags, raw bytes.

Readers recover the complete-record prefix if a recording is truncated (e.g. power loss). The format is internal; the plugin never asks the user to edit it.

## Limits and security

- One port at a time.
- HTTP routes are the panel's own same-origin endpoints; they are not a general remote API. Do not expose the DSH web server to untrusted networks with this plugin installed.
- Opening ports, closing ports and sending bytes are human/agent actions against real hardware. Verify the selected port before recording.

## Development

```bash
node --test --test-force-exit "test/*.test.mjs"   # 59 tests
```

See [docs/](docs/README.md) for the panel, tool and architecture notes.

## License

MIT
