// dsh-serial-trigger, browser half.
//
// A global panel: the sidebar entry opens the serial console without a session.
// The human owns the port lifecycle (open with a chosen save directory, close);
// the agent sees the same recording through its tools. One port in this version.
window.__ModuleLoader__.load({
  id: 'dsh-serial-trigger',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const h = React.createElement
    const PANEL_ID = 'serial-trigger'
    const API = '/serial'
    const BAUD_RATES = [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600]
    const COLORS = ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#be185d', '#65a30d']
    const DIR_KEY = 'dsh.serial-trigger.dir'

    const CSS = [
      '.sst-root{display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden;font:13px/1.45 -apple-system,"Segoe UI","Microsoft YaHei",system-ui,sans-serif;color:#1f2328;background:#f6f7f9}',
      '.sst-top{display:flex;align-items:center;gap:8px;padding:10px 14px;background:#fff;border-bottom:1px solid #e8eaee;flex-wrap:wrap}',
      '.sst-title{font-weight:650;font-size:13.5px;margin-right:4px;white-space:nowrap}',
      '.sst-sep{width:1px;height:18px;background:#e8eaee;margin:0 3px}',
      '.sst-field{display:flex;align-items:center;gap:5px;white-space:nowrap;min-width:0}',
      '.sst-field span{color:#7b828d;font-size:11.5px}',
      '.sst-select,.sst-input{font:inherit;font-size:12px;border:1px solid #dcdfe5;border-radius:7px;padding:3px 7px;background:#fff;color:#1f2328;min-width:0}',
      '.sst-input{width:230px}.sst-input.grow{flex:1;min-width:120px}',
      '.sst-btn{border:1px solid #d7dae0;background:#fff;border-radius:7px;padding:4px 11px;font:inherit;font-size:12px;color:#2b313a;cursor:pointer;white-space:nowrap}',
      '.sst-btn:hover{background:#f3f5f8}.sst-btn:disabled{opacity:.45;cursor:not-allowed}',
      '.sst-btn.primary{background:#2563eb;border-color:#2563eb;color:#fff}.sst-btn.primary:hover{background:#1d4ed8}',
      '.sst-btn.danger{color:#b91c1c;border-color:#f0c4c4}.sst-btn.danger:hover{background:#fdf2f2}',
      '.sst-chip{border-radius:999px;padding:2px 9px;font-size:11px;border:1px solid #e2e4e9;background:#fff;color:#667080;white-space:nowrap}',
      '.sst-chip.on{border-color:#bfe0d0;background:#eef8f2;color:#18794e}',
      '.sst-body{flex:1;display:flex;min-height:0;overflow:hidden}',
      '.sst-main{flex:1;display:flex;flex-direction:column;min-width:0;min-height:0;background:#fff;margin:10px;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden}',
      '.sst-tabs{display:flex;align-items:center;gap:2px;padding:7px 10px;border-bottom:1px solid #eef0f3;background:#fbfbfc}',
      '.sst-tab{border:0;background:transparent;border-radius:6px;padding:4px 11px;font:inherit;font-size:12px;color:#667080;cursor:pointer}',
      '.sst-tab.on{background:#fff;color:#1f2328;box-shadow:0 1px 2px rgba(16,24,40,.08)}',
      '.sst-status{display:flex;align-items:center;gap:12px;padding:6px 12px;border-bottom:1px solid #f0f1f4;color:#667080;font-size:11.5px;flex-wrap:wrap}',
      '.sst-status b{color:#1f2328;font-weight:600}',
      '.sst-term{flex:1;overflow:auto;padding:6px 0;font:12px/1.55 Consolas,"Cascadia Mono","SFMono-Regular",monospace;background:#fcfcfd}',
      '.sst-line{display:flex;gap:8px;padding:1px 12px;white-space:pre-wrap;word-break:break-word}',
      '.sst-line .t{color:#9aa1ab;flex:none;width:66px}',
      '.sst-line .d{flex:none;width:22px;font-size:10px;font-weight:700;padding-top:1px}',
      '.sst-line .d.rx{color:#2563eb}.sst-line .d.tx{color:#b45309}',
      '.sst-line .x{min-width:0;flex:1}',
      '.sst-line.tx .x{color:#92400e}',
      '.sst-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;flex:1;color:#8b929d;font-size:12.5px;padding:24px;text-align:center}',
      '.sst-dot{width:7px;height:7px;border-radius:50%;background:#cbd1d8;flex:none}.sst-dot.on{background:#16a34a;box-shadow:0 0 0 3px rgba(22,163,74,.14)}',
      '.sst-send{display:flex;gap:6px;align-items:center;padding:7px 10px;border-top:1px solid #eef0f3;background:#fff;flex-wrap:wrap}',
      '.sst-send .sst-input{flex:1;min-width:160px}',
      '.sst-wave{flex:1;display:flex;flex-direction:column;min-height:0;padding:8px 10px;gap:6px}',
      '.sst-wavebar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;color:#667080;font-size:11.5px}',
      '.sst-canvas{flex:1;min-height:0;width:100%;display:block;border:1px solid #eceef2;border-radius:8px;background:#fff;cursor:crosshair;touch-action:none}',
      '.sst-legend{display:flex;gap:10px;flex-wrap:wrap;align-items:center;font-size:11.5px;color:#4b5563}',
      '.sst-legend label{display:flex;align-items:center;gap:5px;cursor:pointer;user-select:none}',
      '.sst-legend i{width:14px;height:3px;border-radius:2px;display:inline-block}',
      '.sst-error{padding:7px 12px;color:#b42318;background:#fef3f2;border-bottom:1px solid #fecdca;font-size:12px;white-space:pre-wrap}',
      '.sst-hint{padding:5px 12px;color:#8b929d;font-size:11.5px}',
      '.sst-toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);background:#1f2328;color:#fff;padding:6px 13px;border-radius:999px;font-size:12px;z-index:70}',
      '.sst-iconbtn{border:0;background:transparent;cursor:pointer;font-size:16px;padding:0 6px;line-height:1;color:#667080}',
      '.sst-iconbtn:hover{color:#1f2328}',
    ].join('\n')

    let stylesInjected = false
    function ensureStyles() {
      if (stylesInjected || typeof document === 'undefined') return
      stylesInjected = true
      const el = document.createElement('style')
      el.setAttribute('data-dsh-serial-trigger', '')
      el.textContent = CSS
      document.head.appendChild(el)
    }

    async function api(method, path, body) {
      const res = await fetch(API + path, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
      })
      const json = await res.json().catch(() => ({ ok: false, error: { message: 'bad JSON from ' + path } }))
      if (!json || json.ok !== true) {
        const e = (json && json.error) || {}
        const err = new Error(e.message || ('request failed: ' + path))
        err.code = e.code
        err.hint = e.hint
        throw err
      }
      return json.data
    }

    function fmtBytes(n) {
      if (!Number.isFinite(n) || n <= 0) return '0 B'
      if (n < 1024) return n + ' B'
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'
      return (n / 1024 / 1024).toFixed(1) + ' MB'
    }
    function fmtWall(ms) {
      if (!ms) return '—'
      const d = new Date(ms)
      const pad = (n) => String(n).padStart(2, '0')
      return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + '.' + String(d.getMilliseconds()).padStart(3, '0')
    }
    function shortPath(p, max) {
      const s = String(p || '')
      const n = max || 52
      return s.length > n ? '…' + s.slice(-(n - 1)) : s
    }

    function pickDirectory() {
      // The desktop host exposes one native chooser; in a browser the workspace
      // service does, but that needs a session. Fall back to typing a path.
      const bridge = globalThis.__DSH_DIRECTORY_PICKER__
      if (bridge && typeof bridge.pick === 'function') {
        return Promise.resolve(bridge.pick()).catch(() => null)
      }
      return Promise.resolve(null)
    }

    function Icon({ size }) {
      const s = size || 20
      return h('svg', { width: s, height: s, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' },
        h('path', { d: 'M7 3v5M17 3v5M5 8h14v6a5 5 0 0 1-5 5h-4a5 5 0 0 1-5-5V8Z', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }),
        h('path', { d: 'M12 19v3', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' }))
    }

    function drawWave(canvas, data, view, hidden) {
      if (!canvas || !data) return
      const rect = canvas.getBoundingClientRect()
      const dpr = globalThis.devicePixelRatio || 1
      const W = Math.max(200, Math.round(rect.width || 600))
      const H = Math.max(160, Math.round(rect.height || 300))
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
        canvas.width = Math.round(W * dpr)
        canvas.height = Math.round(H * dpr)
      }
      const g = canvas.getContext('2d')
      if (!g) return
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.clearRect(0, 0, W, H)
      g.fillStyle = '#ffffff'
      g.fillRect(0, 0, W, H)
      const shown = (data.series || []).filter((s) => !hidden.has(s.id) && s.v && s.v.length > 0)
      if (shown.length === 0) {
        g.fillStyle = '#98a0ab'
        g.font = '13px -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif'
        g.fillText(data.series && data.series.length > 0 ? '所有通道都已隐藏' : '适配器没有解码出样本', 16, 32)
        return
      }
      let tMin = Infinity; let tMax = -Infinity
      for (const s of shown) {
        for (const t of s.t) { if (t < tMin) tMin = t; if (t > tMax) tMax = t }
      }
      if (!(tMax > tMin)) tMax = tMin + 1
      const baseT0 = tMin; const baseT1 = tMax
      if (view && !view.auto) { tMin = view.t0; tMax = view.t1 }
      if (!(tMax > tMin)) { tMin = baseT0; tMax = baseT1 }
      let yMin = Infinity; let yMax = -Infinity
      for (const s of shown) {
        for (let i = 0; i < s.t.length; i += 1) {
          if (s.t[i] < tMin || s.t[i] > tMax) continue
          const v = s.v[i]
          if (v < yMin) yMin = v
          if (v > yMax) yMax = v
        }
      }
      if (!Number.isFinite(yMin) || !Number.isFinite(yMax) || yMax <= yMin) {
        const mid = Number.isFinite(yMin) ? yMin : 0
        yMin = mid - 1; yMax = mid + 1
      } else {
        const pad = (yMax - yMin) * 0.06
        yMin -= pad; yMax += pad
      }
      const PAD = { l: 52, r: 12, t: 20, b: 28 }
      const PW = W - PAD.l - PAD.r
      const PH = H - PAD.t - PAD.b
      g.strokeStyle = '#e3e6eb'
      g.lineWidth = 1
      g.beginPath()
      g.moveTo(PAD.l, PAD.t + PH + 0.5); g.lineTo(PAD.l + PW, PAD.t + PH + 0.5)
      g.moveTo(PAD.l + 0.5, PAD.t); g.lineTo(PAD.l + 0.5, PAD.t + PH)
      g.stroke()
      g.font = '10.5px Consolas, monospace'
      g.fillStyle = '#98a0ab'
      g.textAlign = 'right'; g.textBaseline = 'middle'
      for (let i = 0; i <= 4; i += 1) {
        const v = yMin + (yMax - yMin) * (i / 4)
        const y = PAD.t + PH - (PH * i / 4)
        g.fillText(fmtAxis(v), PAD.l - 6, y)
        if (i > 0 && i < 4) {
          g.strokeStyle = '#f0f2f5'
          g.beginPath(); g.moveTo(PAD.l, y); g.lineTo(PAD.l + PW, y); g.stroke()
        }
      }
      g.textAlign = 'center'; g.textBaseline = 'top'
      for (let i = 0; i <= 5; i += 1) {
        const t = tMin + (tMax - tMin) * (i / 5)
        const x = PAD.l + PW * (i / 5)
        g.fillText(fmtAxis(t), x, PAD.t + PH + 7)
      }
      g.save()
      g.beginPath()
      g.rect(PAD.l, PAD.t, PW, PH)
      g.clip()
      shown.forEach((s, idx) => {
        const color = COLORS[(data.series || []).indexOf(s) % COLORS.length] || COLORS[0]
        g.strokeStyle = color
        g.lineWidth = 1.4
        g.beginPath()
        let prevX = null; let prevY = null
        for (let px = 0; px < PW; px += 1) {
          const a = tMin + ((tMax - tMin) * px) / PW
          const b = tMin + ((tMax - tMin) * (px + 1)) / PW
          let mn = Infinity; let mx = -Infinity
          // binary search the first sample >= a, then scan the column slice
          let lo = 0; let hi = s.t.length
          while (lo < hi) { const mid = (lo + hi) >> 1; if (s.t[mid] < a) lo = mid + 1; else hi = mid }
          for (let i = lo; i < s.t.length && s.t[i] <= b; i += 1) {
            const v = s.v[i]
            if (v < mn) mn = v
            if (v > mx) mx = v
          }
          if (mn === Infinity) { prevX = null; continue }
          const x = PAD.l + px
          const yTop = PAD.t + PH - ((mx - yMin) / (yMax - yMin)) * PH
          const yBot = PAD.t + PH - ((mn - yMin) / (yMax - yMin)) * PH
          if (prevX === null) g.moveTo(x + 0.5, yBot)
          else g.lineTo(x + 0.5, yBot)
          g.lineTo(x + 0.5, yTop)
          prevX = x; prevY = yBot
        }
        g.stroke()
      })
      g.restore()
      g.textAlign = 'left'; g.textBaseline = 'top'
      const legendY = 4
      let lx = PAD.l + 4
      shown.forEach((s) => {
        const color = COLORS[(data.series || []).indexOf(s) % COLORS.length] || COLORS[0]
        g.fillStyle = color; g.fillRect(lx, legendY + 3, 12, 3)
        lx += 17
        g.fillStyle = '#4b5563'
        g.fillText((s.label || s.id) + (s.unit ? ' (' + s.unit + ')' : ''), lx, legendY)
        lx += g.measureText((s.label || s.id) + (s.unit ? ' (' + s.unit + ')' : '')).width + 18
      })
      if (!view || view.auto) {
        g.fillStyle = '#98a0ab'
        g.textAlign = 'right'
        g.fillText('滚轮缩放 · 拖动平移 · 双击复位', PAD.l + PW - 2, legendY)
        g.textAlign = 'left'
      }
    }
    function fmtAxis(v) {
      const a = Math.abs(v)
      if (a >= 10000) return (v / 1000).toFixed(1) + 'k'
      if (a >= 100) return String(Math.round(v))
      if (a >= 10) return v.toFixed(1)
      if (a >= 1) return v.toFixed(2)
      if (a >= 0.01) return v.toFixed(3)
      return v.toExponential(1)
    }

    function useToast() {
      const [msg, setMsg] = React.useState('')
      const timer = React.useRef(0)
      const show = React.useCallback((text) => {
        setMsg(text)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => setMsg(''), 2600)
      }, [])
      React.useEffect(() => () => clearTimeout(timer.current), [])
      return [msg, show]
    }

    function Terminal(props) {
      const { lines, filter } = props
      const box = React.useRef(null)
      const stick = React.useRef(true)
      React.useEffect(() => {
        const el = box.current
        if (!el) return
        if (stick.current) el.scrollTop = el.scrollHeight
      })
      const shown = filter ? lines.filter((l) => l.text.toLowerCase().includes(filter.toLowerCase())) : lines
      return h('div', {
        className: 'sst-term', ref: box,
        onScroll: (e) => { const el = e.currentTarget; stick.current = (el.scrollHeight - el.scrollTop - el.clientHeight) < 24 },
      }, shown.length === 0
        ? h('div', { className: 'sst-empty' }, props.emptyText || '暂无数据。打开端口后，收到的行会实时出现在这里。')
        : shown.map((l) => h('div', { className: 'sst-line ' + (l.dir === 'tx' ? 'tx' : ''), key: l.seq },
          h('span', { className: 't' }, fmtWall(l.tWallMs)),
          h('span', { className: 'd ' + l.dir }, l.dir === 'tx' ? 'TX' : 'RX'),
          h('span', { className: 'x' }, l.text || (l.partial ? '…' : ' ')))))
    }

    function WavePane(props) {
      const { data, loading, error } = props
      const ref = React.useRef(null)
      const [hidden, setHidden] = React.useState(() => new Set())
      const [view, setView] = React.useState({ auto: true })
      const drag = React.useRef(null)
      const dims = React.useRef({ w: 600, h: 300 })
      React.useEffect(() => {
        if (!data) return
        setHidden((prev) => {
          const known = new Set((data.series || []).map((s) => s.id))
          const next = new Set([...prev].filter((id) => known.has(id)))
          return next
        })
      }, [data && data.adapter && data.adapter.updatedAt, data])
      React.useEffect(() => {
        drawWave(ref.current, data, view, hidden)
        const onResize = () => drawWave(ref.current, data, view, hidden)
        globalThis.addEventListener('resize', onResize)
        return () => globalThis.removeEventListener('resize', onResize)
      }, [data, view, hidden])
      if (!data) {
        return h('div', { className: 'sst-empty' },
          h('div', null, loading ? '正在读取波形…' : '还没有可画的波形'),
          h('div', { style: { fontSize: 12 } }, error || '先在对话里让 agent 用 serial_decode 设置解析规则，再回到这里。'))
      }
      const onWheel = (e) => {
        e.preventDefault()
        const el = e.currentTarget
        const rect = el.getBoundingClientRect()
        const frac = Math.max(0, Math.min(1, (e.clientX - rect.left - 52) / Math.max(1, rect.width - 64)))
        let t0 = Infinity; let t1 = -Infinity
        for (const s of data.series || []) { for (const t of s.t) { if (t < t0) t0 = t; if (t > t1) t1 = t } }
        const cur = view.auto ? { t0, t1 } : { t0: view.t0, t1: view.t1 }
        const span = Math.max(1e-4, cur.t1 - cur.t0)
        const factor = e.deltaY > 0 ? 1.25 : 0.8
        const nspan = Math.max(1e-4, Math.min((t1 - t0) * 2, span * factor))
        const anchor = cur.t0 + span * frac
        setView({ auto: false, t0: anchor - nspan * frac, t1: anchor + nspan * (1 - frac) })
      }
      const onDown = (e) => {
        let t0 = Infinity; let t1 = -Infinity
        for (const s of data.series || []) { for (const t of s.t) { if (t < t0) t0 = t; if (t > t1) t1 = t } }
        const cur = view.auto ? { t0, t1 } : { t0: view.t0, t1: view.t1 }
        drag.current = { x: e.clientX, t0: cur.t0, t1: cur.t1, width: e.currentTarget.getBoundingClientRect().width }
        e.currentTarget.setPointerCapture(e.pointerId)
      }
      const onMove = (e) => {
        if (!drag.current) return
        const d = drag.current
        const dt = (e.clientX - d.x) / Math.max(1, d.width - 64) * (d.t1 - d.t0)
        setView({ auto: false, t0: d.t0 - dt, t1: d.t1 - dt })
      }
      const onUp = () => { drag.current = null }
      const adapter = data.adapter || {}
      return h('div', { className: 'sst-wave' },
        h('div', { className: 'sst-wavebar' },
          h('span', null, '解析 ' + (adapter.name || '—') + ' · ' + (adapter.type || '')) ,
          h('span', { className: 'sst-chip' }, data.source === 'live' ? '实时窗口' : '录制文件'),
          h('span', { className: 'sst-grow', style: { flex: 1 } }),
          h('button', { className: 'sst-btn', onClick: () => setView({ auto: true }) }, '全览'),
        ),
        h('div', { className: 'sst-legend' }, (data.series || []).map((s, i) => h('label', { key: s.id },
          h('input', {
            type: 'checkbox', checked: !hidden.has(s.id),
            onChange: () => setHidden((prev) => { const next = new Set(prev); if (next.has(s.id)) next.delete(s.id); else next.add(s.id); return next }),
          }),
          h('i', { style: { background: COLORS[i % COLORS.length] } }),
          (s.label || s.id) + (s.unit ? ' (' + s.unit + ')' : '') + ' · ' + s.points + ' 点'))),
        h('canvas', {
          className: 'sst-canvas', ref,
          onWheel, onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onUp,
          onDoubleClick: () => setView({ auto: true }),
        }),
        error ? h('div', { className: 'sst-error', onClick: () => setError('') }, error) : null,
        h('div', { className: 'sst-hint' }, '画布直接读解码后的样本；agent 的 serial_wave 生成同源 PNG。'))
    }

    function SerialPanel() {
      const [state, setState] = React.useState(null)
      const [error, setError] = React.useState('')
      const [toast, showToast] = useToast()
      const [tab, setTab] = React.useState('terminal')
      const [port, setPort] = React.useState('')
      const [baud, setBaud] = React.useState(115200)
      const [dir, setDir] = React.useState(() => { try { return localStorage.getItem(DIR_KEY) || '' } catch (e) { return '' } })
      const [lines, setLines] = React.useState([])
      const [filter, setFilter] = React.useState('')
      const [sendText, setSendText] = React.useState('')
      const [sendHex, setSendHex] = React.useState(false)
      const [append, setAppend] = React.useState('none')
      const [wave, setWave] = React.useState(null)
      const [waveError, setWaveError] = React.useState('')
      const [waveLoading, setWaveLoading] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const open = state && state.open ? state.open : null
      const openPath = open ? open.path : ''
      const openFile = open ? open.filePath : (state && state.lastFile ? state.lastFile.path : '')
      const adapterKey = state && state.adapter ? state.adapter.name + ':' + state.adapter.updatedAt : ''

      React.useEffect(() => {
        let alive = true
        const tick = async () => {
          try {
            const next = await api('GET', '/state')
            if (!alive) return
            setState(next)
            if (!port && next.ports && next.ports.length > 0) setPort(next.ports[0].path)
            if (!dir && next.lastFile && next.lastFile.dir) setDir(next.lastFile.dir)
          } catch (e) {
            if (alive) setError(e.message)
          }
        }
        tick()
        const timer = setInterval(tick, 1000)
        return () => { alive = false; clearInterval(timer) }
      }, [])

      React.useEffect(() => {
        if (!openPath) { setLines([]); return }
        let alive = true
        let cursor = 0
        setLines([])
        const tick = async () => {
          try {
            const data = await api('GET', '/tail?cursor=' + encodeURIComponent(String(cursor)) + '&maxLines=500')
            if (!alive) return
            cursor = data.cursor
            if (data.lines && data.lines.length > 0) {
              setLines((prev) => {
                const next = prev.concat(data.lines)
                return next.length > 3000 ? next.slice(next.length - 3000) : next
              })
            }
          } catch (e) { /* keep polling; a transient 403/restart should heal */ }
        }
        tick()
        const timer = setInterval(tick, 350)
        return () => { alive = false; clearInterval(timer) }
      }, [openPath])

      React.useEffect(() => {
        if (tab !== 'wave') return
        if (!state || !state.adapter) { setWave(null); setWaveError(''); return }
        let alive = true
        const load = async () => {
          setWaveLoading(true)
          try {
            const data = await api('GET', '/wave/data?source=' + (open ? 'live' : 'file'))
            if (!alive) return
            setWave(data); setWaveError('')
          } catch (e) {
            if (!alive) return
            setWaveError(e.message)
          } finally {
            if (alive) setWaveLoading(false)
          }
        }
        load()
        const timer = setInterval(load, 2000)
        return () => { alive = false; clearInterval(timer) }
      }, [tab, adapterKey, openPath, open !== null])

      const pickDir = async () => {
        try {
          const picked = await pickDirectory()
          if (picked) {
            setDir(picked)
            try { localStorage.setItem(DIR_KEY, picked) } catch (e) {}
            showToast('保存目录：' + picked)
          } else {
            showToast('当前环境没有目录选择器，请直接输入路径')
          }
        } catch (e) { showToast('目录选择失败：' + e.message) }
      }
      const doOpen = async () => {
        if (!port) { setError('先选择一个端口'); return }
        if (!dir.trim()) { setError('先选择/填写保存目录'); return }
        setBusy(true); setError('')
        try {
          await api('POST', '/open', { path: port, baudRate: baud, dir: dir.trim() })
          try { localStorage.setItem(DIR_KEY, dir.trim()) } catch (e) {}
          showToast('开始录制')
        } catch (e) { setError(e.message + (e.hint ? '\n' + e.hint : '')) }
        finally { setBusy(false) }
      }
      const doClose = async () => {
        setBusy(true)
        try { await api('POST', '/close'); showToast('录制已结束') }
        catch (e) { setError(e.message) }
        finally { setBusy(false) }
      }
      const doSend = async () => {
        if (!open) { setError('端口未打开'); return }
        if (!sendText) return
        try {
          const payload = sendHex ? { hex: sendText, append } : { text: sendText, append }
          const r = await api('POST', '/send', payload)
          showToast('已发送 ' + r.bytes + ' 字节')
          setSendText('')
        } catch (e) { setError(e.message + (e.hint ? '\n' + e.hint : '')) }
      }

      const ports = (state && state.ports) || []
      const chips = []
      if (open) {
        chips.push(h('span', { key: 'dot', className: 'sst-chip on' }, h('span', { className: 'sst-dot on', style: { display: 'inline-block', marginRight: 5, verticalAlign: 'middle' } }), '录制中'))
        chips.push(h('span', { key: 'file', className: 'sst-chip' }, shortPath(open.filePath, 58)))
        chips.push(h('span', { key: 'rx', className: 'sst-chip' }, 'RX ' + fmtBytes(open.bytesRx)))
        chips.push(h('span', { key: 'tx', className: 'sst-chip' }, 'TX ' + fmtBytes(open.bytesTx)))
        chips.push(h('span', { key: 'dur', className: 'sst-chip' }, open.durationSec + ' s'))
      } else if (state && state.lastFile) {
        chips.push(h('span', { key: 'last', className: 'sst-chip' }, '上次录制 ' + shortPath(state.lastFile.path, 58)))
      } else {
        chips.push(h('span', { key: 'idle', className: 'sst-chip' }, '未打开'))
      }

      return h('div', { className: 'sst-root' },
        h('div', { className: 'sst-top' },
          h('span', { className: 'sst-title' }, '串口'),
          h('span', { className: 'sst-dot ' + (open ? 'on' : '') }),
          h('div', { className: 'sst-field' }, h('span', null, '端口'),
            h('select', { className: 'sst-select', value: port, disabled: !!open || ports.length === 0, onChange: (e) => setPort(e.target.value) },
              ports.length === 0 ? h('option', { value: '' }, '没有端口') : ports.map((p) => h('option', { key: p.path, value: p.path }, p.path + (p.friendlyName ? ' · ' + p.friendlyName : ''))))),
          h('div', { className: 'sst-field' }, h('span', null, '波特率'),
            h('select', { className: 'sst-select', value: baud, disabled: !!open, onChange: (e) => setBaud(Number(e.target.value)) },
              BAUD_RATES.map((r) => h('option', { key: r, value: r }, String(r))))),
          h('div', { className: 'sst-field', style: { flex: 1, minWidth: 220 } }, h('span', null, '保存目录'),
            h('input', { className: 'sst-input grow', value: dir, disabled: !!open, placeholder: '选择保存目录（如 D:\\logs）', onChange: (e) => setDir(e.target.value) }),
            h('button', { className: 'sst-btn', disabled: !!open, onClick: pickDir }, '浏览…')),
          open
            ? h('button', { className: 'sst-btn danger', disabled: busy, onClick: doClose }, '结束录制')
            : h('button', { className: 'sst-btn primary', disabled: busy || ports.length === 0, onClick: doOpen }, busy ? '打开中…' : '开始录制'),
          h('button', { className: 'sst-btn', onClick: () => { api('GET', '/state').then(setState).catch((e) => setError(e.message)) } }, '刷新')),
        error ? h('div', { className: 'sst-error' }, error) : null,
        h('div', { className: 'sst-body' },
          h('div', { className: 'sst-main' },
            h('div', { className: 'sst-tabs' },
              h('button', { className: 'sst-tab ' + (tab === 'terminal' ? 'on' : ''), onClick: () => setTab('terminal') }, '终端'),
              h('button', { className: 'sst-tab ' + (tab === 'wave' ? 'on' : ''), onClick: () => setTab('wave') }, '波形'),
              h('span', { style: { flex: 1 } }),
              tab === 'terminal' ? h('input', { className: 'sst-input', style: { width: 180 }, placeholder: '过滤文本', value: filter, onChange: (e) => setFilter(e.target.value) }) : null,
            ),
            h('div', { className: 'sst-status' }, chips, state && state.adapter ? h('span', { key: 'adapter' }, '解析规则 ', h('b', null, state.adapter.name + ' / ' + state.adapter.type)) : h('span', { key: 'noadapter' }, '解析规则：未设置')),
            tab === 'terminal'
              ? h(Terminal, { lines, filter, emptyText: open ? '等待数据…' : '打开端口开始录制；agent 解码后的波形在“波形”页。' })
              : h(WavePane, { data: wave, loading: waveLoading, error: waveError }),
            h('div', { className: 'sst-send' },
              h('input', {
                className: 'sst-input', value: sendText, placeholder: sendHex ? 'AA 55 01 02' : '发送文本…',
                onChange: (e) => setSendText(e.target.value),
                onKeyDown: (e) => { if (e.key === 'Enter') doSend() },
              }),
              h('label', { className: 'sst-field', style: { cursor: 'pointer' } },
                h('input', { type: 'checkbox', checked: sendHex, onChange: (e) => setSendHex(e.target.checked) }), h('span', null, 'HEX')),
              h('select', { className: 'sst-select', value: append, onChange: (e) => setAppend(e.target.value) },
                h('option', { value: 'none' }, '无行尾'), h('option', { value: 'cr' }, 'CR'), h('option', { value: 'lf' }, 'LF'), h('option', { value: 'crlf' }, 'CRLF')),
              h('button', { className: 'sst-btn primary', disabled: !open || !sendText, onClick: doSend }, '发送'),
              h('span', { style: { flex: 1 } }),
              h('span', { className: 'sst-hint' }, 'agent 也能发；开关端口只由你操作')),
          ),
        ),
        toast ? h('div', { className: 'sst-toast' }, toast) : null,
      )
    }

    function apply(ctx) {
      try {
        ensureStyles()
        if (!ctx || !ctx.slots) {
          console.error('serial-trigger: no slots service; panel not mounted')
          return
        }
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 30,
          label: () => '串口',
        }, Icon))
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          label: () => '串口',
          inject: () => ({ pickDirectory }),
        }, SerialPanel))
      } catch (error) {
        console.error('serial-trigger: registering the global panel failed', error)
      }
    }

    exports.apply = apply
    exports.inject = ['slots']
    return module.exports
  },
})
