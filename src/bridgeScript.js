/**
 * نصوص الإعداد المحلي التي يمكن للمستخدم تنزيلها أو نسخها.
 * الجسر هو الحل الجذري لقيد المتصفح: هو الذي يسمح بالمنشأ، ويمرّر
 * Ollama وComfyUI، وينفّذ أوامر التحكم بالكمبيوتر.
 *
 * ملاحظة: النص المضمَّن مكتوب بدون علامات backtick أو ${} ليبقى صالحاً
 * عند تنزيله كما هو على جهاز المستخدم.
 */

export const BRIDGE_VERSION = 10
export const BRIDGE_FILENAME = 'bridge-v10.cjs'

export const BRIDGE_SCRIPT = `// bridge-v10.cjs — جسر التحكم المحلي لتطبيق AI Operating System  (v10)
// التشغيل:  node bridge-v10.cjs
// منفذ آخر: set PORT=8091 && node bridge-v10.cjs   |   PORT=8091 node bridge-v10.cjs
//
// يفتح على جهازك فقط (127.0.0.1):
//   http://localhost:8090/api/pc/ping      حالة الجسر
//   http://localhost:8090/api/pc/exec      أوامر طرفية
//   http://localhost:8090/api/pc/file      قراءة/كتابة/حذف/بحث في الملفات
//   http://localhost:8090/api/pc/do        فأرة + لوحة مفاتيح + نوافذ + عمليات + لقطات
//   http://localhost:8090/ollama/*         تمرير إلى Ollama  (يحل مشكلة CORS)
//   http://localhost:8090/comfy/*          تمرير إلى ComfyUI
//
// يحتاج Node.js فقط (nodejs.org). التحكم بالفأرة ولوحة المفاتيح كامل على Windows،
// ومحدود على macOS/Linux (كتابة واختصارات وتطبيقات).

const http = require('http')
const { exec, execFile, spawn } = require('child_process')
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const os = require('os')

const PORT = Number(process.env.PORT || 8090)
const OLLAMA = process.env.OLLAMA || 'http://127.0.0.1:11434'
const COMFY = process.env.COMFY || 'http://127.0.0.1:8188'
const VERSION = 10
const RELEASE = 'AIOS-BRIDGE-V10'
const NL = String.fromCharCode(10)
let overlayProc = null
const WIN = process.platform === 'win32'
const MAC = process.platform === 'darwin'
const EMBEDDED_ORIGINS = ['__AIOS_APP_ORIGIN__']
const BRIDGE_TOKEN = process.env.AIOS_BRIDGE_TOKEN || crypto.randomBytes(32).toString('hex')
if (!/^[\\w-]{32,256}$/.test(BRIDGE_TOKEN)) {
  console.error('AIOS_BRIDGE_TOKEN يجب أن يتكون من 32 إلى 256 حرفاً/رقماً أو _ أو -.')
  process.exit(1)
}

function normalizeOrigin(value) {
  try {
    const text = String(value || '').trim()
    const url = new URL(text)
    return ['http:', 'https:'].includes(url.protocol) && url.origin === text ? url.origin : ''
  } catch (e) { return '' }
}

const LOCAL_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173']
const ENV_ORIGINS = String(process.env.AIOS_ALLOWED_ORIGINS || '').split(',')
const ALLOWED_ORIGINS = new Set([...LOCAL_ORIGINS, ...EMBEDDED_ORIGINS, ...ENV_ORIGINS].map(normalizeOrigin).filter(Boolean))
const BASE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer'
}

function corsHeaders(req) {
  const origin = String(req.headers.origin || '')
  if (!origin) return Object.assign({}, BASE_HEADERS)
  if (!ALLOWED_ORIGINS.has(origin)) return null
  return Object.assign({}, BASE_HEADERS, {
    'Access-Control-Allow-Origin': origin,
    'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'Content-Type, X-AIOS-Bridge-Token',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Private-Network': 'true',
    'Access-Control-Expose-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600'
  })
}

function authorized(req) {
  const received = Buffer.from(String(req.headers['x-aios-bridge-token'] || ''))
  const expected = Buffer.from(BRIDGE_TOKEN)
  return received.length === expected.length && crypto.timingSafeEqual(received, expected)
}

function send(res, code, data) {
  const body = JSON.stringify(data)
  const h = Object.assign({}, res._aiosCors || BASE_HEADERS, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) })
  res.writeHead(code, h)
  res.end(body)
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = ''
    let tooBig = false
    req.on('data', (c) => {
      raw += c
      if (raw.length > 40 * 1024 * 1024) { tooBig = true; req.destroy() }
    })
    req.on('end', () => {
      if (tooBig) return resolve({})
      try { resolve(JSON.parse(raw || '{}')) } catch (e) { resolve({}) }
    })
    req.on('error', () => resolve({}))
  })
}

/* ─────────────────────── تنفيذ PowerShell من ملف مؤقت ─────────────────────── */

function psScript(lines) {
  return new Promise((resolve) => {
    const file = path.join(os.tmpdir(), 'aios_' + Date.now() + '_' + Math.floor(Math.random() * 1e6) + '.ps1')
    const head = ['$ErrorActionPreference = "Stop"', '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8']
    fs.writeFileSync(file, '\uFEFF' + head.concat(lines).join(NL), 'utf8')
    const cmd = 'powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + file + '"'
    exec(cmd, { maxBuffer: 32 * 1024 * 1024, windowsHide: true, timeout: 120000 }, (err, out, errOut) => {
      try { fs.unlinkSync(file) } catch (e) {}
      resolve({
        code: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
        out: String(out || '').trim(),
        err: String(errOut || '').trim()
      })
    })
  })
}

function shScript(cmd) {
  return new Promise((resolve) => {
    exec(cmd, { maxBuffer: 16 * 1024 * 1024, timeout: 120000 }, (err, out, errOut) => {
      resolve({
        code: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
        out: String(out || '').trim(),
        err: String(errOut || '').trim()
      })
    })
  })
}

function psq(s) {
  return "'" + String(s == null ? '' : s).replace(/'/g, "''") + "'"
}

const WINAPI = [
  'Add-Type -AssemblyName System.Windows.Forms',
  'Add-Type -AssemblyName System.Drawing',
  'Add-Type -TypeDefinition @"',
  'using System;',
  'using System.Runtime.InteropServices;',
  'public class AIOS {',
  '  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);',
  '  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);',
  '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);',
  '  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);',
  '  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();',
  '  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);',
  '  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);',
  '  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);',
  '  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }',
  '  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);',
  '  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
  '  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, int d, UIntPtr e);',
  '  [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);',
  '  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);',
  '  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);',
  '  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder lpString, int nMaxCount);',
  '  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);',
  '  public static IntPtr FindByTitle(string sub) {',
  '    IntPtr found = IntPtr.Zero;',
  '    EnumWindows((h, l) => { if (!IsWindowVisible(h)) return true; var sb = new System.Text.StringBuilder(512); GetWindowText(h, sb, 512); if (sb.ToString().IndexOf(sub, System.StringComparison.OrdinalIgnoreCase) >= 0) { found = h; return false; } return true; }, IntPtr.Zero);',
  '    return found;',
  '  }',
  '}',
  '"@'
]

const ZERO = '[System.UIntPtr]::Zero'

/* رموز المفاتيح لـ Windows */
const VK = {
  ctrl: 0x11, control: 0x11, shift: 0x10, alt: 0x12, win: 0x5B, cmd: 0x5B, meta: 0x5B,
  enter: 0x0D, return: 0x0D, tab: 0x09, esc: 0x1B, escape: 0x1B, space: 0x20,
  backspace: 0x08, delete: 0x2E, del: 0x2E, insert: 0x2D, home: 0x24, end: 0x23,
  pageup: 0x21, pagedown: 0x22, up: 0x26, down: 0x28, left: 0x25, right: 0x27,
  capslock: 0x14, printscreen: 0x2C, '*': 0x6A, '+': 0x6B, '-': 0x6D, '/': 0x6F, '=': 0x0D, '.': 0xBE,
  mute: 0xAD, volup: 0xAF, voldown: 0xAE, playpause: 0xB3, stop: 0xB2, nexttrack: 0xB0, prevtrack: 0xB1, volumemute: 0xAD, volumeup: 0xAF, volumedown: 0xAE,
  f1: 0x70, f2: 0x71, f3: 0x72, f4: 0x73,
  f5: 0x74, f6: 0x75, f7: 0x76, f8: 0x77, f9: 0x78, f10: 0x79, f11: 0x7A, f12: 0x7B
}

function vkOf(key) {
  const k = String(key || '').toLowerCase().trim()
  if (!k) return 0
  if (VK[k]) return VK[k]
  if (/^[a-z]$/.test(k)) return k.toUpperCase().charCodeAt(0)
  if (/^[0-9]$/.test(k)) return k.charCodeAt(0)
  if (/^f([1-9]|1[0-2])$/.test(k)) return 0x6F + Number(k.slice(1))
  return 0
}

function keyLines(combo) {
  const parts = String(combo).split('+').map(function (x) { return x.trim() }).filter(Boolean)
  if (!parts.length) return []
  const codes = parts.map(vkOf).filter(function (c) { return c > 0 })
  if (!codes.length) return []
  const lines = []
  for (let i = 0; i < codes.length; i++) lines.push('[AIOS]::keybd_event(' + codes[i] + ',0,0,' + ZERO + ')')
  lines.push('Start-Sleep -Milliseconds 30')
  for (let i = codes.length - 1; i >= 0; i--) lines.push('[AIOS]::keybd_event(' + codes[i] + ',0,2,' + ZERO + ')')
  return lines
}

function macKeyScript(combo) {
  const parts = String(combo).split('+').map(function (x) { return x.trim().toLowerCase() }).filter(Boolean)
  const key = parts.pop()
  const mods = []
  if (parts.indexOf('cmd') >= 0 || parts.indexOf('meta') >= 0) mods.push('command down')
  if (parts.indexOf('ctrl') >= 0 || parts.indexOf('control') >= 0) mods.push('control down')
  if (parts.indexOf('alt') >= 0) mods.push('option down')
  if (parts.indexOf('shift') >= 0) mods.push('shift down')
  const named = { enter: 36, tab: 48, esc: 53, space: 49, backspace: 51, delete: 117, left: 123, right: 124, down: 125, up: 126 }
  if (named[key] != null) {
    return 'osascript -e ' + quoteShell('tell application "System Events" to key code ' + named[key] + (mods.length ? ' using {' + mods.join(', ') + '}' : ''))
  }
  return 'osascript -e ' + quoteShell('tell application "System Events" to keystroke "' + key + '"' + (mods.length ? ' using {' + mods.join(', ') + '}' : ''))
}

function quoteShell(s) {
  return '"' + String(s).replace(/"/g, '\\\\"') + '"'
}

/* ────────────────────────── عمليات التحكم /api/pc/do ────────────────────────── */

async function doOp(body) {
  const op = String(body.op || '')
  const r = (o) => Object.assign({ ok: true, op: op }, o || {})

  if ((op === 'a11y.tree' || op === 'a11y.invoke') && !WIN) {
    return { ok: false, op: op, error: 'شجرة الإتاحة الدلالية متاحة حالياً على Windows فقط.' }
  }

  if (op === 'a11y.tree') {
    const depth = Math.max(1, Math.min(5, Math.floor(Number(body.depth) || 4)))
    const limit = Math.max(10, Math.min(160, Math.floor(Number(body.maxNodes) || 120)))
    const lines = WINAPI.concat([
      'Add-Type -AssemblyName UIAutomationClient',
      'Add-Type -AssemblyName UIAutomationTypes',
      '$walkerName = "' + (body.walker === 'content' ? 'content' : body.raw ? 'raw' : 'control') + '"',
      '$walker = if ($walkerName -eq "raw") { [System.Windows.Automation.TreeWalker]::RawViewWalker } elseif ($walkerName -eq "content") { [System.Windows.Automation.TreeWalker]::ContentViewWalker } else { [System.Windows.Automation.TreeWalker]::ControlViewWalker }',
      '$script:nodeCount = 0',
      '$maxDepth = ' + depth,
      '$nodeLimit = ' + limit,
      'function Safe-Name([string]$value, [string]$type) {',
      '  if ($type -in @("ControlType.Edit", "ControlType.Document", "ControlType.Text", "ControlType.Window")) { return "" }',
      '  $s = ([string]$value -replace "[\\r\\n\\t]+", " ").Trim() -replace "\\s{2,}", " "',
      '  $s = $s -replace "[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}", "[محتوى مخفي]"',
      '  if ($s.Length -gt 100) { $s = $s.Substring(0, 100) }',
      '  return $s',
      '}',
      'function Read-Node($element, [string]$nodeId, [int]$level) {',
      '  if ($script:nodeCount -ge $nodeLimit) { return $null }',
      '  try {',
      '    $current = $element.Current',
      '    if ($current.IsPassword) { return $null }',
      '    $script:nodeCount++',
      '    $type = [string]$current.ControlType.ProgrammaticName',
      '    $actions = @()',
      '    $pattern = $null',
      '    if ($element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) { $actions += "invoke" }',
      '    $pattern = $null',
      '    if ($element.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$pattern)) { $actions += "toggle" }',
      '    $pattern = $null',
      '    if ($element.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$pattern)) { $actions += "select" }',
      '    $pattern = $null',
      '    if ($element.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$pattern)) { $actions += "expand"; $actions += "collapse" }',
      '    $pattern = $null',
      '    if (-not $current.IsPassword -and $element.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) { $actions += "setValue" }',
      '    $rect = $current.BoundingRectangle',
      '    $bounds = @{ x = 0; y = 0; width = 0; height = 0 }',
      '    if (-not $rect.IsEmpty) { $bounds = @{ x = [int][Math]::Round($rect.X); y = [int][Math]::Round($rect.Y); width = [int][Math]::Round($rect.Width); height = [int][Math]::Round($rect.Height) } }',
      '    $node = [ordered]@{ id = $nodeId; name = (Safe-Name ([string]$current.Name) $type); automationId = ([string]$current.AutomationId); controlType = $type; enabled = [bool]$current.IsEnabled; bounds = $bounds; actions = @($actions); children = @() }',
      '    if ($level -lt $maxDepth -and $script:nodeCount -lt $nodeLimit) {',
      '      $children = @(); $child = $walker.GetFirstChild($element); $index = 0',
      '      while ($null -ne $child -and $script:nodeCount -lt $nodeLimit) {',
      '        $item = Read-Node $child ($nodeId + "." + $index) ($level + 1)',
      '        if ($null -ne $item) { $children += ,$item }',
      '        $child = $walker.GetNextSibling($child); $index++',
      '      }',
      '      $node.children = @($children)',
      '    }',
      '    return $node',
      '  } catch { return $null }',
      '}',
      '$requestedPid = ' + Math.max(0, Math.floor(Number(body.pid) || 0)),
      '$hwnd = if ($requestedPid -gt 0) { (Get-Process -Id $requestedPid -ErrorAction Stop).MainWindowHandle } else { [AIOS]::GetForegroundWindow() }',
      'if (-not $hwnd) { throw "لا توجد نافذة أمامية متاحة للقراءة." }',
      '$root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)',
      '$rootInfo = $root.Current',
      'if ($rootInfo.IsPassword) { throw "النافذة الأمامية محمية." }',
      '$tree = Read-Node $root "0" 0',
      '@{ ok = $true; op = "a11y.tree"; pid = $rootInfo.ProcessId; hwnd = [long]$hwnd; window = (Safe-Name ([string]$rootInfo.Name) ([string]$rootInfo.ControlType.ProgrammaticName)); count = $script:nodeCount; tree = $tree; note = "قُرئت أسماء عناصر التحكم فقط؛ لم تُقرأ قيم الحقول أو كلمات المرور." } | ConvertTo-Json -Depth 16 -Compress'
    ])
    const out = await psScript(lines)
    if (out.code !== 0) return { ok: false, op: op, error: out.err || 'تعذّرت قراءة شجرة Windows UI Automation.' }
    try { return r(JSON.parse(out.out || '{}')) } catch (e) { return { ok: false, op: op, error: 'تعذّر تفسير شجرة الإتاحة التي أعادها Windows.' } }
  }

  if (op === 'a11y.invoke') {
    const pid = Math.floor(Number(body.pid) || 0)
    const hwnd = Math.floor(Number(body.hwnd) || 0)
    const app = String(body.app || '').trim().slice(0, 80)
    const target = String(body.target || '')
    const action = String(body.action || '')
    const allowedActions = ['invoke', 'toggle', 'select', 'expand', 'collapse', 'setValue']
    if (!pid || !Number.isSafeInteger(hwnd) || hwnd <= 0 || !/^[a-zA-Z0-9_.-]{1,80}$/.test(app) || !/^[0-9]+(?:\\.[0-9]+)*$/.test(target) || !allowedActions.includes(action)) {
      return { ok: false, op: op, error: 'هدف UI Automation أو الإجراء غير صالح.' }
    }
    if (action === 'setValue' && (typeof body.value !== 'string' || body.value.length > 2000)) {
      return { ok: false, op: op, error: 'قيمة الكتابة غير صالحة أو تتجاوز الحد.' }
    }
    const expectedName = String(body.expectedName || '').slice(0, 120)
    const expectedAutomationId = String(body.automationId || '').slice(0, 120)
    const expectedControlType = String(body.controlType || '').slice(0, 80)
    const pathParts = target.split('.').slice(1).map(Number)
    const lines = WINAPI.concat([
      'Add-Type -AssemblyName UIAutomationClient',
      'Add-Type -AssemblyName UIAutomationTypes',
      '$p = Get-Process -Id ' + pid + ' -ErrorAction Stop',
      'if ([string]$p.ProcessName -ne ' + psq(app) + ') { throw "تغيّرت هوية العملية؛ أعد قراءة شجرة الإتاحة." }',
      'if (-not $p.MainWindowHandle -or $p.MainWindowHandle.ToInt64() -ne ' + hwnd + ') { throw "تغيّرت نافذة التطبيق؛ أعد قراءة الشجرة." }',
      '$element = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]' + hwnd + ')',
      '$walkerName = "' + (body.walker === 'content' ? 'content' : body.raw ? 'raw' : 'control') + '"',
      '$walker = if ($walkerName -eq "raw") { [System.Windows.Automation.TreeWalker]::RawViewWalker } elseif ($walkerName -eq "content") { [System.Windows.Automation.TreeWalker]::ContentViewWalker } else { [System.Windows.Automation.TreeWalker]::ControlViewWalker }',
      '$pathParts = @(' + pathParts.join(',') + ')',
      'foreach ($index in $pathParts) { $child = $walker.GetFirstChild($element); for ($i = 0; $i -lt $index -and $null -ne $child; $i++) { $child = $walker.GetNextSibling($child) }; if ($null -eq $child) { throw "تغيّرت الواجهة؛ أعد قراءة الشجرة قبل المحاولة." }; $element = $child }',
      '$current = $element.Current',
      'if ([int]$current.ProcessId -ne ' + pid + ') { throw "العنصر لم يعد تابعاً للعملية نفسها؛ أعد قراءة الشجرة." }',
      'if ($current.IsPassword) { throw "رفض الجسر استهداف عنصر كلمة مرور." }',
      'if ([string]$current.Name -ne ' + psq(expectedName) + ' -or [string]$current.AutomationId -ne ' + psq(expectedAutomationId) + ' -or [string]$current.ControlType.ProgrammaticName -ne ' + psq(expectedControlType) + ') { throw "تغيّر هدف الواجهة أو لم يعد مطابقاً للشجرة؛ أعد القراءة." }',
      '$pattern = $null',
      'switch (' + psq(action) + ') {',
      '  "invoke" { if (-not $element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) { throw "العنصر لا يدعم Invoke." }; $pattern.Invoke() }',
      '  "toggle" { if (-not $element.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$pattern)) { throw "العنصر لا يدعم Toggle." }; $pattern.Toggle() }',
      '  "select" { if (-not $element.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$pattern)) { throw "العنصر لا يدعم Select." }; $pattern.Select() }',
      '  "expand" { if (-not $element.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$pattern)) { throw "العنصر لا يدعم Expand." }; $pattern.Expand() }',
      '  "collapse" { if (-not $element.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$pattern)) { throw "العنصر لا يدعم Collapse." }; $pattern.Collapse() }',
      '  "setValue" { if (-not $element.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) { throw "العنصر لا يدعم Value." }; $pattern.SetValue(' + psq(String(body.value || '')) + ') }',
      '  default { throw "إجراء غير مسموح." }',
      '}',
      '@{ ok = $true; op = "a11y.invoke"; pid = ' + pid + '; target = ' + psq(target) + '; action = ' + psq(action) + '; controlType = [string]$current.ControlType.ProgrammaticName } | ConvertTo-Json -Compress'
    ])
    const out = await psScript(lines)
    if (out.code !== 0) return { ok: false, op: op, error: out.err || 'رفض Windows UI Automation تنفيذ الإجراء.' }
    try { return r(JSON.parse(out.out || '{}')) } catch (e) { return r({ target: target, action: action }) }
  }

  if (!WIN && (op.indexOf('mouse.') === 0 || op === 'shot.capture' || op === 'screen.info' || op === 'sys.volume')) {
    return {
      ok: false,
      op: op,
      error: 'الفأرة ولقطات الشاشة مدعومة على Windows فقط. على هذا النظام تعمل الكتابة والاختصارات والتطبيقات والملفات.'
    }
  }

  if (op === 'mouse.move') {
    const x = Math.round(Number(body.x) || 0)
    const y = Math.round(Number(body.y) || 0)
    const out = await psScript(WINAPI.concat(['[AIOS]::SetCursorPos(' + x + ',' + y + ')']))
    if (out.code !== 0) return { ok: false, op: op, error: out.err || 'تعذّر تحريك المؤشر' }
    return r({ cursor: { x: x, y: y } })
  }

  if (op === 'mouse.click') {
    const btn = String(body.button || 'left').toLowerCase()
    const map = { left: [2, 4], right: [8, 16], middle: [32, 64] }
    const pair = map[btn] || map.left
    const count = Number(body.count || 1) > 1 ? 2 : 1
    const lines = WINAPI.slice()
    if (body.x != null && body.y != null) {
      lines.push('[AIOS]::SetCursorPos(' + Math.round(Number(body.x)) + ',' + Math.round(Number(body.y)) + ')')
      lines.push('Start-Sleep -Milliseconds 60')
    }
    for (let i = 0; i < count; i++) {
      lines.push('[AIOS]::mouse_event(' + pair[0] + ',0,0,0,' + ZERO + ')')
      lines.push('Start-Sleep -Milliseconds 40')
      lines.push('[AIOS]::mouse_event(' + pair[1] + ',0,0,0,' + ZERO + ')')
      lines.push('Start-Sleep -Milliseconds 90')
    }
    const out = await psScript(lines)
    if (out.code !== 0) return { ok: false, op: op, error: out.err || 'تعذّر النقر' }
    return r({ button: btn, count: count })
  }

  if (op === 'mouse.scroll') {
    const ticks = Math.max(-50, Math.min(50, Math.round(Number(body.delta) || 0)))
    const out = await psScript(WINAPI.concat(['[AIOS]::mouse_event(0x0800,0,0,' + (ticks * 120) + ',' + ZERO + ')']))
    if (out.code !== 0) return { ok: false, op: op, error: out.err || 'تعذّر التمرير' }
    return r({ delta: ticks })
  }

  if (op === 'mouse.drag') {
    const x1 = Math.round(Number(body.x1) || 0)
    const y1 = Math.round(Number(body.y1) || 0)
    const x2 = Math.round(Number(body.x2) || 0)
    const y2 = Math.round(Number(body.y2) || 0)
    const steps = 12
    const lines = WINAPI.concat([
      '[AIOS]::SetCursorPos(' + x1 + ',' + y1 + ')',
      'Start-Sleep -Milliseconds 120',
      '[AIOS]::mouse_event(0x02,0,0,0,' + ZERO + ')',
      'Start-Sleep -Milliseconds 80'
    ])
    for (let i = 1; i <= steps; i++) {
      const x = Math.round(x1 + ((x2 - x1) * i) / steps)
      const y = Math.round(y1 + ((y2 - y1) * i) / steps)
      lines.push('[AIOS]::SetCursorPos(' + x + ',' + y + ')')
      lines.push('Start-Sleep -Milliseconds 25')
    }
    lines.push('[AIOS]::mouse_event(0x04,0,0,0,' + ZERO + ')')
    const out = await psScript(lines)
    if (out.code !== 0) return { ok: false, op: op, error: out.err || 'تعذّر السحب' }
    return r({ from: { x: x1, y: y1 }, to: { x: x2, y: y2 } })
  }

  if (op === 'mouse.glide') {
    const x2 = Math.round(Number(body.x) || 0)
    const y2 = Math.round(Number(body.y) || 0)
    const dur = Math.max(120, Math.min(4000, Math.round(Number(body.duration) || 700)))
    const steps = Math.max(6, Math.min(90, Math.round(dur / 33)))
    const lines = WINAPI.slice()
    // تحريك تدريجي بحساب المسار في PowerShell نفسه (أخف من آلاف الأسطر)
    lines.push('$x1 = [System.Windows.Forms.Cursor]::Position.X; $y1 = [System.Windows.Forms.Cursor]::Position.Y')
    lines.push('$x2 = ' + x2 + '; $y2 = ' + y2 + '; $steps = ' + steps)
    lines.push('for ($i=1; $i -le $steps; $i++) { $t = $i / $steps; $e = $t*$t*(3-2*$t); [AIOS]::SetCursorPos([int]($x1 + ($x2-$x1)*$e), [int]($y1 + ($y2-$y1)*$e)) | Out-Null; Start-Sleep -Milliseconds 33 }')
    const out = await psScript(lines)
    if (out.code !== 0) return { ok: false, op: op, error: out.err || 'تعذّر الانزلاق بالمؤشر' }
    return r({ cursor: { x: x2, y: y2 }, steps: steps })
  }

  if (op === 'mouse.hold') {
    const ms = Math.max(100, Math.min(5000, Math.round(Number(body.ms) || 1200)))
    const lines = WINAPI.slice()
    if (body.x != null && body.y != null) lines.push('[AIOS]::SetCursorPos(' + Math.round(Number(body.x)) + ',' + Math.round(Number(body.y)) + ')')
    lines.push('[AIOS]::mouse_event(0x02,0,0,0,' + ZERO + ')')
    lines.push('Start-Sleep -Milliseconds ' + ms)
    lines.push('[AIOS]::mouse_event(0x04,0,0,0,' + ZERO + ')')
    const out = await psScript(lines)
    if (out.code !== 0) return { ok: false, op: op, error: out.err || 'تعذّر الضغط المطوّل' }
    return r({ heldMs: ms })
  }

  if (op === 'cursor.overlay') {
    const act = String(body.action || 'start')
    if (act === 'stop') {
      if (overlayProc) { try { overlayProc.kill() } catch (e) {} overlayProc = null }
      return r({ stopped: true })
    }
    if (overlayProc) return r({ already: true })
    const lines = [
      'Add-Type -AssemblyName System.Windows.Forms',
      'Add-Type -AssemblyName System.Drawing',
      '$code = @"',
      'using System;',
      'using System.Runtime.InteropServices;',
      'public static class AiosWin32 {',
      '  [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);',
      '  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);',
      '}',
      '"@',
      'Add-Type -TypeDefinition $code',
      '$form = New-Object System.Windows.Forms.Form',
      '$form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None',
      '$form.TopMost = $true',
      '$form.ShowInTaskbar = $false',
      '$form.BackColor = [System.Drawing.Color]::Magenta',
      '$form.TransparencyKey = [System.Drawing.Color]::Magenta',
      '$vs = [System.Windows.Forms.SystemInformation]::VirtualScreen',
      '$form.Bounds = $vs',
      '$timer = New-Object System.Windows.Forms.Timer',
      '$timer.Interval = 33',
      '$origin = $vs.Location',
      '$script:trail = @()',
      '$script:lastPos = [System.Drawing.Point]::new(-9999,-9999)',
      '$script:pressed = $false',
      '$script:pulseAt = $null',
      '$script:pulsePos = $null',
      '$pts = [System.Drawing.Point[]]@([System.Drawing.Point]::new(0,0),[System.Drawing.Point]::new(0,38),[System.Drawing.Point]::new(11,30),[System.Drawing.Point]::new(17,45),[System.Drawing.Point]::new(23,42),[System.Drawing.Point]::new(16,27),[System.Drawing.Point]::new(30,27))',
      '$pen = New-Object System.Drawing.Pen([System.Drawing.Color]::White, 2)',
      '$form.Add_Paint({ param($s, $e) $g = $e.Graphics; $pos = [System.Windows.Forms.Cursor]::Position; $rx = $pos.X - $origin.X; $ry = $pos.Y - $origin.Y; if ($rx -ne $script:lastPos.X -or $ry -ne $script:lastPos.Y) { $script:lastPos = [System.Drawing.Point]::new($rx,$ry); $script:trail += $script:lastPos; if ($script:trail.Count -gt 14) { $script:trail = $script:trail[1..($script:trail.Count-1)] } }; for ($i=0; $i -lt $script:trail.Count; $i++) { $tp = $script:trail[$i]; $alpha = 30 + [int](150 * $i / [Math]::Max(1,$script:trail.Count)); $tb = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb($alpha, 255, 255, 255)); $rr = 3 + $i; $g.FillEllipse($tb, $tp.X-$rr, $tp.Y-$rr, $rr*2, $rr*2); $tb.Dispose() }; $down = ([AiosWin32]::GetAsyncKeyState(1) -band 0x8000) -ne 0; if ($down -and -not $script:pressed) { $script:pulseAt = [DateTime]::Now; $script:pulsePos = [System.Drawing.Point]::new($rx,$ry) }; $script:pressed = $down; if ($script:pulseAt) { $age = ([DateTime]::Now - $script:pulseAt).TotalMilliseconds; if ($age -lt 450) { $pr = 8 + $age * 0.09; $pp = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255,255,255,255), 3); $g.DrawEllipse($pp, $script:pulsePos.X-$pr, $script:pulsePos.Y-$pr, $pr*2, $pr*2); $pp.Dispose() } else { $script:pulseAt = $null } } })',
      '$timer.Add_Tick({ $form.Invalidate() })',
      '$form.Add_Shown({ [AiosWin32]::SetWindowLong($form.Handle, -20, 524320) | Out-Null; $timer.Start() })',
      '[System.Windows.Forms.Application]::Run($form)'
    ]
    try {
      const file = path.join(os.tmpdir(), 'aios_cursor_overlay.ps1')
      fs.writeFileSync(file, '\uFEFF' + lines.join(NL), 'utf8')
      overlayProc = spawn('powershell.exe', ['-ExecutionPolicy', 'Bypass', '-File', file], { stdio: 'ignore', windowsHide: true })
      overlayProc.on('exit', function () { overlayProc = null })
      return r({ started: true, pid: overlayProc.pid })
    } catch (e) {
      return { ok: false, op: op, error: 'تعذّر تشغيل المؤشر المرئي الكبير' }
    }
  }

  if (op === 'key.type') {
    const text = String(body.text == null ? '' : body.text)
    if (!text) return { ok: false, op: op, error: 'لا نص للكتابة' }
    if (WIN) {
      try { fs.writeFileSync(path.join(os.tmpdir(), 'aios_type.txt'), text, 'utf8') } catch (e) {}
      const lines = WINAPI.concat([
        'Get-Content -Raw -Encoding UTF8 ' + psq(path.join(os.tmpdir(), 'aios_type.txt')) + ' | Set-Clipboard',
        'Start-Sleep -Milliseconds 150',
        ...keyLines('ctrl+v'),
        'Start-Sleep -Milliseconds 80'
      ])
      const out = await psScript(lines)
      if (out.code !== 0) return { ok: false, op: op, error: out.err || 'تعذّرت الكتابة' }
      return r({ typed: text.length, method: 'clipboard' })
    }
    if (MAC) {
      const out = await shScript('osascript -e ' + quoteShell('tell application "System Events" to keystroke "' + text.replace(/"/g, '\\\\"') + '"'))
      if (out.code !== 0) return { ok: false, op: op, error: out.err || 'تعذّرت الكتابة' }
      return r({ typed: text.length, method: 'keystroke' })
    }
    const out = await shScript('command -v xdotool >/dev/null && xdotool type -- ' + quoteShell(text))
    if (out.code !== 0) return { ok: false, op: op, error: 'xdotool غير مثبّت على هذا النظام (apt install xdotool)' }
    return r({ typed: text.length, method: 'xdotool' })
  }

  if (op === 'key.press') {
    const combo = String(body.keys || body.combo || '').trim()
    if (!combo) return { ok: false, op: op, error: 'حدّد المفاتيح، مثال: ctrl+s' }
    if (WIN) {
      const out = await psScript(WINAPI.concat(keyLines(combo), ['Start-Sleep -Milliseconds 20']))
      if (out.code !== 0) return { ok: false, op: op, error: out.err || 'تعذّر تنفيذ الاختصار' }
      return r({ combo: combo })
    }
    if (MAC) {
      const out = await shScript(macKeyScript(combo))
      if (out.code !== 0) return { ok: false, op: op, error: out.err || 'تعذّر تنفيذ الاختصار' }
      return r({ combo: combo })
    }
    const keys = combo.toLowerCase().replace(/ctrl/g, 'ctrl').replace(/\\+/g, '+')
    const out = await shScript('command -v xdotool >/dev/null && xdotool key ' + quoteShell(keys))
    if (out.code !== 0) return { ok: false, op: op, error: 'xdotool غير مثبّت على هذا النظام' }
    return r({ combo: combo })
  }

  if (op === 'window.list') {
    if (!WIN) {
      const out = await shScript('osascript -e ' + quoteShell('tell application "System Events" to get name of every process whose background only is false') + ' 2>/dev/null')
      return r({ windows: out.out ? out.out.split(', ').map(function (n) { return { title: n, pid: 0, app: n } }) : [] })
    }
    const out = await psScript(WINAPI.concat([
      '$items = @()',
      'Get-Process | Where-Object { $_.MainWindowTitle -ne "" } | ForEach-Object {',
      '  $rc = New-Object -TypeName "AIOS+RECT"; $has = $false',
      '  if ($_.MainWindowHandle -ne 0) { $has = [AIOS]::GetWindowRect($_.MainWindowHandle, [ref]$rc) }',
      '  $items += [PSCustomObject]@{ Id=$_.Id; ProcessName=$_.ProcessName; MainWindowTitle=$_.MainWindowTitle; X=$(if ($has) { $rc.Left } else { 0 }); Y=$(if ($has) { $rc.Top } else { 0 }); W=$(if ($has) { $rc.Right - $rc.Left } else { 0 }); H=$(if ($has) { $rc.Bottom - $rc.Top } else { 0 }) }',
      '}',
      '$items | ConvertTo-Json -Compress'
    ]))
    let list = []
    try { list = JSON.parse(out.out || '[]') } catch (e) { list = [] }
    if (!Array.isArray(list)) list = [list]
    return r({
      windows: list.map(function (w) {
        return { pid: w.Id, app: w.ProcessName, title: w.MainWindowTitle, x: w.X || 0, y: w.Y || 0, w: w.W || 0, h: w.H || 0 }
      })
    })
  }

  if (op === 'window.focus') {
    const title = String(body.title || body.app || '').trim()
    if (!title) return { ok: false, op: op, error: 'حدّد عنوان النافذة أو اسمها' }
    if (WIN) {
      const stripped = title.replace(/^\\*/, '')
      const out = await psScript(WINAPI.concat([
        '$w = New-Object -ComObject WScript.Shell',
        '$cands = @(' + psq(title) + ', ' + psq(stripped) + ')',
        '$done = $false',
        'foreach ($c in $cands) { if ($w.AppActivate($c)) { $done = $true; break } }',
        'if (-not $done) {',
        '  $ps2 = Get-Process | Where-Object { $_.MainWindowTitle -like ("*" + ' + psq(stripped) + ' + "*") -and $_.MainWindowHandle -ne 0 }',
        '  foreach ($p in $ps2) { if ([AIOS]::SetForegroundWindow($p.MainWindowHandle)) { $done = $true; break } }',
        '}',
        'if (-not $done) { $h = [AIOS]::FindByTitle(' + psq(stripped) + '); if ($h -ne [IntPtr]::Zero) { $fg = [AIOS]::GetForegroundWindow(); $fgPid = [uint32]0; $fgThread = [AIOS]::GetWindowThreadProcessId($fg, [ref]$fgPid); $cur = [AIOS]::GetCurrentThreadId(); $attached = $false; if ($fgThread -ne 0 -and $fgThread -ne $cur) { $attached = [AIOS]::AttachThreadInput($cur, $fgThread, $true) }; [AIOS]::ShowWindow($h, 9) | Out-Null; [AIOS]::SetForegroundWindow($h) | Out-Null; [AIOS]::BringWindowToTop($h) | Out-Null; if ($attached) { [AIOS]::AttachThreadInput($cur, $fgThread, $false) | Out-Null }; $done = $true } }',
        'if (-not $done) { $h = [AIOS]::FindByTitle(' + psq(stripped) + '); if ($h -ne [IntPtr]::Zero) { $rc = New-Object -TypeName "AIOS+RECT"; [AIOS]::GetWindowRect($h, [ref]$rc) | Out-Null; [AIOS]::SetCursorPos([int](($rc.Left + $rc.Right) / 2), $rc.Top + 12) | Out-Null; Start-Sleep -Milliseconds 80; [AIOS]::mouse_event(2,0,0,0,' + ZERO + '); [AIOS]::mouse_event(4,0,0,0,' + ZERO + '); [AIOS]::SetForegroundWindow($h) | Out-Null; $done = $true } }',
        'if ($done) { "ok" } else { throw "لم أجد نافذة بهذا العنوان" }'
      ]))
      if (out.code !== 0) return { ok: false, op: op, error: out.err || 'لم أجد النافذة' }
      return r({ focused: title })
    }
    const out = await shScript('osascript -e ' + quoteShell('tell application "' + title + '" to activate'))
    if (out.code !== 0) return { ok: false, op: op, error: out.err || 'لم أجد التطبيق' }
    return r({ focused: title })
  }

  if (op === 'screen.text') {
    if (!WIN) return { ok: false, op: op, error: 'قراءة نص الشاشة متاحة على Windows فقط حاليًا.' }
    const out = await psScript(WINAPI.concat([
      'Add-Type -AssemblyName UIAutomationClient',
      'Add-Type -AssemblyName UIAutomationTypes',
      '$hwnd = [AIOS]::GetForegroundWindow()',
      'if (-not $hwnd) { throw "لا نافذة أمامية" }',
      '$root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)',
      '$walker = [System.Windows.Automation.TreeWalker]::RawViewWalker',
      '$script:seen = @{}; $script:out = @(); $script:count = 0',
      'function Walk($el, $depth) {',
      '  if ($null -eq $el -or $script:count -ge 160 -or $depth -gt 8) { return }',
      '  $c = $el.Current',
      '  if (-not $c.IsPassword) {',
      '    $t = ([string]$c.Name -replace "[\\r\\n\\t]+", " ").Trim()',
      '    $bname = $c.BoundingRectangle',
      '    if ($t.Length -gt 1 -and -not $bname.IsEmpty -and -not $script:seen.ContainsKey($t)) { $script:seen[$t] = $true; $script:out += $t; $script:count++ }',
      '  }',
      '  $child = $walker.GetFirstChild($el)',
      '  while ($null -ne $child) { Walk $child ($depth + 1); $child = $walker.GetNextSibling($child) }',
      '}',
      'Walk $root 0',
      '$script:out -join [string][char]10'
    ]))
    if (out.code !== 0) return { ok: false, op: op, error: out.err || 'تعذّرت قراءة نص النافذة الأمامية' }
    return r({ text: out.out, lines: out.out ? out.out.split(NL).length : 0 })
  }

  if (op === 'app.list') {
    if (!WIN) return { ok: false, op: op, error: 'قائمة التطبيقات متاحة على Windows فقط حاليًا.' }
    const out = await psScript([
      'Get-StartApps | Sort-Object Name | ForEach-Object { $_.Name + [char]9 + $_.AppID }',
      '"---RECENT---"',
      '$r = Join-Path $env:APPDATA "Microsoft\\Windows\\Recent"; Get-ChildItem $r -Filter *.lnk -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 25 | ForEach-Object { $_.BaseName }'
    ])
    if (out.code !== 0) return { ok: false, op: op, error: out.err || 'تعذّرت قراءة قائمة التطبيقات' }
    const parts = out.out.split('---RECENT---')
    const apps = (parts[0] || '').split(NL).map((l) => l.trim()).filter(Boolean).map((l) => { const t = l.split('\t'); return { name: t[0] || l, appId: t[1] || '' } })
    const recent = (parts[1] || '').split(NL).map((l) => l.trim()).filter(Boolean)
    return r({ apps: apps, recent: recent })
  }

  if (op === 'window.topmost') {
    const title = String(body.title || '').trim()
    if (!title) return { ok: false, op: op, error: 'حدّد عنوان النافذة' }
    if (!WIN) return { ok: false, op: op, error: 'التثبيت في المقدمة متاح على Windows فقط.' }
    const stripped = title.replace(/^\\*/, '')
    const out = await psScript(WINAPI.concat([
      '$h = [AIOS]::FindByTitle(' + psq(stripped) + ')',
      'if ($h -eq [IntPtr]::Zero) { $p = Get-Process | Where-Object { $_.MainWindowTitle -like ("*" + ' + psq(stripped) + ' + "*") -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1; if ($p) { $h = $p.MainWindowHandle } }',
      'if ($h -eq [IntPtr]::Zero) { throw "لم أجد نافذة بهذا العنوان" }',
      body.on ? '[AIOS]::SetWindowPos($h, [IntPtr](-1), 0, 0, 0, 0, 83) | Out-Null' : '[AIOS]::SetWindowPos($h, [IntPtr](-2), 0, 0, 0, 0, 83) | Out-Null',
      '"ok"'
    ]))
    if (out.code !== 0) return { ok: false, op: op, error: out.err || 'تعذّر التثبيت في المقدمة' }
    return r({ topmost: Boolean(body.on), title: title })
  }

  if (op === 'window.move') {
    const title = String(body.title || '').trim()
    if (!title) return { ok: false, op: op, error: 'حدّد عنوان النافذة' }
    if (!WIN) return { ok: false, op: op, error: 'نقل النوافذ متاح على Windows فقط.' }
    const stripped = title.replace(/^\\*/, '')
    const nx = Math.round(Number(body.x) || 0)
    const ny = Math.round(Number(body.y) || 0)
    const nw = Math.round(Number(body.w) || 0)
    const nh = Math.round(Number(body.h) || 0)
    const out = await psScript(WINAPI.concat([
      '$h = [AIOS]::FindByTitle(' + psq(stripped) + ')',
      'if ($h -eq [IntPtr]::Zero) { $p = Get-Process | Where-Object { $_.MainWindowTitle -like ("*" + ' + psq(stripped) + ' + "*") -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1; if ($p) { $h = $p.MainWindowHandle } }',
      'if ($h -eq [IntPtr]::Zero) { throw "لم أجد نافذة بهذا العنوان" }',
      '$rc = New-Object -TypeName "AIOS+RECT"',
      '[AIOS]::GetWindowRect($h, [ref]$rc) | Out-Null',
      '$w = ' + nw + '; if ($w -le 0) { $w = $rc.Right - $rc.Left }',
      '$hh = ' + nh + '; if ($hh -le 0) { $hh = $rc.Bottom - $rc.Top }',
      '[AIOS]::SetWindowPos($h, [IntPtr]::Zero, ' + nx + ', ' + ny + ', $w, $hh, 64) | Out-Null',
      '"ok"'
    ]))
    if (out.code !== 0) return { ok: false, op: op, error: out.err || 'تعذّر نقل النافذة' }
    return r({ moved: { x: nx, y: ny, w: nw || undefined, h: nh || undefined }, title: title })
  }

  if (op === 'window.state') {
    const title = String(body.title || '').trim()
    const act = String(body.action || '').toLowerCase()
    const cmdMap = { minimize: 6, maximize: 3, restore: 9 }
    if (!title || !(act in cmdMap)) return { ok: false, op: op, error: 'حدّد عنوان النافذة وإجراء minimize/maximize/restore' }
    if (!WIN) return { ok: false, op: op, error: 'حالة النوافذ عبر ShowWindow متاحة على Windows فقط.' }
    const stripped = title.replace(/^\\*/, '')
    const out = await psScript(WINAPI.concat([
      '$done = $false',
      '$p = Get-Process | Where-Object { $_.MainWindowTitle -like ("*" + ' + psq(stripped) + ' + "*") -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1',
      'if ($p) { [AIOS]::ShowWindow($p.MainWindowHandle, ' + cmdMap[act] + ') | Out-Null; if (' + cmdMap[act] + ' -ne 6) { [AIOS]::SetForegroundWindow($p.MainWindowHandle) | Out-Null }; $done = $true }',
      'if (-not $done) { $h = [AIOS]::FindByTitle(' + psq(stripped) + '); if ($h -ne [IntPtr]::Zero) { [AIOS]::ShowWindow($h, ' + cmdMap[act] + ') | Out-Null; if (' + cmdMap[act] + ' -ne 6) { [AIOS]::SetForegroundWindow($h) | Out-Null }; $done = $true } }',
      'if ($done) { "ok" } else { throw "لم أجد نافذة بهذا العنوان" }'
    ]))
    if (out.code !== 0) return { ok: false, op: op, error: out.err || 'تعذّر تغيير حالة النافذة' }
    return r({ state: act, title: title })
  }

  if (op === 'window.close') {
    const title = String(body.title || '').trim()
    if (!title) return { ok: false, op: op, error: 'حدّد عنوان النافذة' }
    const f = await doOp({ op: 'window.focus', title: title })
    if (!f.ok) return f
    await new Promise(function (r2) { setTimeout(r2, 320) })
    const k = await doOp({ op: 'key.press', keys: 'alt+f4' })
    return k.ok ? r({ closed: title }) : k
  }

  if (op === 'app.launch') {
    const name = String(body.name || body.path || '').trim()
    if (!name) return { ok: false, op: op, error: 'حدّد اسم التطبيق أو مساره' }
    let out
    if (WIN) out = await psScript(['Start-Process -FilePath ' + psq(name)])
    else if (MAC) out = await shScript('open -a ' + quoteShell(name) + ' 2>/dev/null || open ' + quoteShell(name))
    else out = await shScript('setsid ' + quoteShell(name) + ' >/dev/null 2>&1 &')
    if (out.code !== 0) return { ok: false, op: op, error: out.err || ('تعذّر تشغيل ' + name) }
    return r({ launched: name })
  }

  if (op === 'sys.volume') {
    const level = Number(body.level)
    if (!Number.isFinite(level)) return { ok: false, op: op, error: 'حدّد مستوى الصوت من 0 إلى 100' }
    const target = Math.max(0, Math.min(100, Math.round(level)))
    const steps = Math.max(1, Math.round(Math.abs(target) / 2))
    const code = target > 0 ? 0xAF : 0xAE
    const lines = WINAPI.slice()
    for (let i = 0; i < steps; i++) {
      lines.push('[AIOS]::keybd_event(' + code + ',0,0,' + ZERO + ')')
      lines.push('[AIOS]::keybd_event(' + code + ',0,2,' + ZERO + ')')
    }
    const out = await psScript(lines)
    if (out.code !== 0) return { ok: false, op: op, error: out.err || 'تعذّر ضبط الصوت' }
    return r({ volume: target, note: 'ضُبط بالخطوات (±2% لكل خطوة)' })
  }

  if (op === 'clip.get') {
    const out = WIN ? await psScript(['Get-Clipboard -Raw']) : await shScript(MAC ? 'pbpaste' : 'xclip -o -selection clipboard 2>/dev/null || xsel --clipboard --output')
    if (out.code !== 0) return { ok: false, op: op, error: out.err || 'الحافظة فارغة أو غير متاحة' }
    return r({ text: out.out })
  }

  if (op === 'clip.set') {
    const text = String(body.text == null ? '' : body.text)
    let out
    if (WIN) {
      try { fs.writeFileSync(path.join(os.tmpdir(), 'aios_clip.txt'), text, 'utf8') } catch (e) {}
      out = await psScript(['Get-Content -Raw -Encoding UTF8 ' + psq(path.join(os.tmpdir(), 'aios_clip.txt')) + ' | Set-Clipboard'])
    } else if (MAC) {
      out = await shScript('printf %s ' + quoteShell(text) + ' | pbcopy')
    } else {
      out = await shScript('printf %s ' + quoteShell(text) + ' | xclip -selection clipboard')
    }
    if (out.code !== 0) return { ok: false, op: op, error: out.err || 'تعذّر نسخ النص' }
    return r({ bytes: text.length })
  }

  if (op === 'shot.capture') {
    const rx = Math.round(Number(body.x) || 0)
    const ry = Math.round(Number(body.y) || 0)
    const rw = Math.round(Number(body.w) || 0)
    const rh = Math.round(Number(body.h) || 0)
    const useRegion = rw > 20 && rh > 20
    const out = await psScript([
      'Add-Type -AssemblyName System.Windows.Forms',
      'Add-Type -AssemblyName System.Drawing',
      '$b = [System.Windows.Forms.SystemInformation]::VirtualScreen',
      useRegion ? ('$rect = New-Object System.Drawing.Rectangle ' + rx + ', ' + ry + ', ' + rw + ', ' + rh) : '$rect = $b',
      '$bmp = New-Object System.Drawing.Bitmap $rect.Width, $rect.Height',
      '$g = [System.Drawing.Graphics]::FromImage($bmp)',
      '$g.CopyFromScreen($rect.Location, [System.Drawing.Point]::Empty, $rect.Size)',
      '$p = Join-Path $env:TEMP ("aios_shot_" + [DateTime]::Now.Ticks + ".png")',
      '$bmp.Save($p, [System.Drawing.Imaging.ImageFormat]::Png)',
      '$g.Dispose()',
      '$bmp.Dispose()',
      'Write-Output $p'
    ])
    const file = out.out.split(NL).pop().trim()
    if (out.code !== 0 || !file || !fs.existsSync(file)) {
      return { ok: false, op: op, error: out.err || 'تعذّر أخذ لقطة الشاشة' }
    }
    const buf = fs.readFileSync(file)
    try { fs.unlinkSync(file) } catch (e) {}
    const tooBig = buf.length > 6 * 1024 * 1024
    return r({
      bytes: buf.length,
      width: useRegion ? rw : 0,
      height: useRegion ? rh : 0,
      region: useRegion ? { x: rx, y: ry, w: rw, h: rh } : null,
      dataUrl: tooBig ? '' : 'data:image/png;base64,' + buf.toString('base64'),
      note: tooBig ? 'الصورة كبيرة جداً لعرضها في المتصفح (أكبر من 6 م.ب)' : ''
    })
  }

  if (op === 'screen.info') {
    const out = await psScript([
      'Add-Type -AssemblyName System.Windows.Forms',
      '$c = [System.Windows.Forms.Cursor]::Position',
      '$s = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds',
      '@{ cursor = @{ x = $c.X; y = $c.Y }; width = $s.Width; height = $s.Height } | ConvertTo-Json -Compress'
    ])
    let data = {}
    try { data = JSON.parse(out.out || '{}') } catch (e) { data = {} }
    return r({ screen: data })
  }

  if (op === 'proc.list') {
    if (!WIN) {
      const out = await shScript('ps -eo pid,comm,%cpu,%mem --sort=-%mem | head -25')
      return r({ raw: out.out })
    }
    const out = await psScript(['Get-Process | Sort-Object -Property WorkingSet64 -Descending | Select-Object -First 30 Id,ProcessName,WorkingSet64 | ConvertTo-Json -Compress'])
    let list = []
    try { list = JSON.parse(out.out || '[]') } catch (e) { list = [] }
    if (!Array.isArray(list)) list = [list]
    return r({ processes: list.map(function (p) { return { pid: p.Id, name: p.ProcessName, memory: p.WorkingSet64 } }) })
  }

  if (op === 'proc.kill') {
    const pid = Number(body.pid) || 0
    const name = String(body.name || '').trim()
    if (!pid && !name) return { ok: false, op: op, error: 'حدّد رقم العملية أو اسمها' }
    const cmd = WIN
      ? (pid ? 'Stop-Process -Id ' + pid + ' -Force' : 'Stop-Process -Name ' + psq(name) + ' -Force')
      : (pid ? 'kill -9 ' + pid : 'pkill -f ' + quoteShell(name))
    const out = WIN ? await psScript([cmd]) : await shScript(cmd)
    if (out.code !== 0) return { ok: false, op: op, error: out.err || 'تعذّر إنهاء العملية' }
    return r({ killed: pid || name })
  }

  if (op === 'sys.power') {
    const action = String(body.action || '').toLowerCase()
    const map = {
      lock: WIN ? ['rundll32.exe user32.dll,LockWorkStation'] : (MAC ? ['pmset displaysleepnow'] : ['xdg-screensaver lock']),
      sleep: WIN ? ['rundll32.exe powrprof.dll,SetSuspendState 0,1,0'] : ['systemctl suspend'],
      shutdown: ['shutdown /s /t 5'],
      restart: ['shutdown /r /t 5'],
      cancel: ['shutdown /a']
    }
    const lines = map[action]
    if (!lines) return { ok: false, op: op, error: 'أمر طاقة غير معروف' }
    const out = WIN ? await psScript(lines) : await shScript(lines[0])
    return r({ action: action, warn: action === 'shutdown' || action === 'restart' ? 'سيُغلق الجهاز بعد 5 ثوانٍ — يمكنك الإلغاء بأمر cancel' : '' })
  }

  return { ok: false, op: op, error: 'عملية غير معروفة: ' + op }
}

/* ────────────────────────────── التمرير والملفات ────────────────────────────── */

function proxy(req, res, target, prefix) {
  const u = new URL(req.url, 'http://127.0.0.1')
  const rest = u.pathname.slice(prefix.length) || '/'
  const t = new URL(target)
  const headers = Object.assign({}, req.headers)
  delete headers.host
  delete headers.origin
  delete headers.referer
  headers.host = t.host
  headers['accept-encoding'] = 'identity'

  const up = http.request({
    hostname: t.hostname,
    port: t.port || 80,
    path: rest + (u.search || ''),
    method: req.method,
    headers: headers,
    timeout: 0
  }, (upRes) => {
    const h = Object.assign({}, res._aiosCors || BASE_HEADERS, {
      'Content-Type': upRes.headers['content-type'] || 'application/json',
      'X-Accel-Buffering': 'no'
    })
    res.writeHead(upRes.statusCode || 502, h)
    upRes.pipe(res)
    upRes.on('error', () => { try { res.end() } catch (e) {} })
  })

  up.on('error', (e) => {
    if (!res.headersSent) {
      send(res, 502, { error: 'تعذّر الوصول إلى الخدمة المحلية على ' + target + ' — ' + e.message })
    } else {
      try { res.end() } catch (err) {}
    }
  })

  req.pipe(up)
}

function fileInfo(full) {
  try {
    const st = fs.statSync(full)
    return { size: st.size, mtime: st.mtime.toISOString(), dir: st.isDirectory() }
  } catch (e) {
    return { size: 0, mtime: '', dir: false }
  }
}

const ROOT = '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">' +
  '<title>جسر AI OS يعمل — v10</title>' +
  '<body style="font-family:system-ui;background:#070A12;color:#e2e8f0;padding:40px;line-height:1.9">' +
  '<h2 style="color:#a5b4fc">جسر التحكم المحلي يعمل — v10 ✔</h2>' +
  '<p>المنفذ: ' + PORT + ' — المنصة: ' + process.platform + ' — Node ' + process.version + ' — إصدار الجسر v' + VERSION + '</p>' +
  '<p>ارجع إلى التطبيق واضغط «فحص» في مركز التحكم أو مركز النماذج.</p>' +
  '<p style="color:#94a3b8">اختبار سريع: <a style="color:#818cf8" href="/api/pc/ping">/api/pc/ping</a> · ' +
  '<a style="color:#818cf8" href="/ollama/api/tags">/ollama/api/tags</a></p>' +
  '</body></html>'

const server = http.createServer((req, res) => {
  const cors = corsHeaders(req)
  if (!cors) return send(res, 403, { ok: false, error: 'منشأ المتصفح غير مسموح للجسر المحلي.' })
  res._aiosCors = cors

  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors)
    return res.end()
  }

  const u = new URL(req.url, 'http://127.0.0.1')
  const p = u.pathname

  const protectedPath = p.indexOf('/api/pc/') === 0 || p.indexOf('/ollama/') === 0 || p.indexOf('/comfy/') === 0
  if (protectedPath && !authorized(req)) {
    return send(res, 401, { ok: false, error: 'رمز اقتران الجسر مفقود أو غير صالح. انسخ الرمز من نافذة الجسر والصقه في التطبيق.' })
  }

  if (p === '/' || p === '/index.html') {
    res.writeHead(200, Object.assign({ 'Content-Type': 'text/html; charset=utf-8' }, cors))
    return res.end(ROOT)
  }

  if (p.indexOf('/ollama/') === 0) return proxy(req, res, OLLAMA, '/ollama')
  if (p.indexOf('/comfy/') === 0) return proxy(req, res, COMFY, '/comfy')

  if (p === '/api/pc/ping') {
    return send(res, 200, {
      ok: true,
      version: VERSION,
      release: RELEASE,
      platform: process.platform,
      node: process.version,
      cwd: process.cwd(),
      home: os.homedir(),
      hostname: os.hostname(),
      arch: process.arch,
      cpu: (os.cpus()[0] || {}).model || '',
      totalmem: os.totalmem(),
      caps: {
        mouse: WIN,
        keyboard: true,
        accessibility: WIN,
        screenshot: WIN,
        windows: true,
        files: true,
        processes: true,
        clipboard: true,
        power: true
      },
      relay: { ollama: OLLAMA, comfy: COMFY }
    })
  }

  if (p === '/api/pc/shutdown') {
    send(res, 200, { ok: true, message: 'سيُغلق الجسر الآن' })
    setTimeout(() => process.exit(0), 250)
    return
  }

  if (p === '/api/pc/health') {
    return send(res, 200, {
      ok: true,
      uptime: Math.round(process.uptime()),
      memory: { rss: process.memoryUsage().rss, free: os.freemem(), total: os.totalmem() }
    })
  }

  readBody(req).then(async (body) => {
    if (p === '/api/pc/do') {
      try {
        const result = await doOp(body)
        return send(res, result.ok ? 200 : 400, result)
      } catch (e) {
        return send(res, 500, { ok: false, error: String(e.message || e) })
      }
    }

    if (p === '/api/pc/exec') {
      if (!body.command) return send(res, 400, { error: 'command مطلوب' })
      const started = Date.now()
      const opts = { maxBuffer: 24 * 1024 * 1024, windowsHide: true, timeout: 180000 }
      if (body.cwd) opts.cwd = body.cwd
      if (body.shell) opts.shell = body.shell
      exec(String(body.command), opts, (err, out, errOut) => {
        send(res, 200, {
          output: [out, errOut].filter(Boolean).join(NL),
          code: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
          ms: Date.now() - started,
          cwd: opts.cwd || process.cwd()
        })
      })
      return
    }

    if (p === '/api/pc/file') {
      const target = body.path
      if (!target) return send(res, 400, { error: 'path مطلوب' })
      try {
        const act = body.action || 'read'
        if (act === 'read') {
          const content = fs.readFileSync(target, 'utf8')
          return send(res, 200, Object.assign({ ok: true, content: content }, fileInfo(target)))
        }
        if (act === 'write') {
          fs.mkdirSync(path.dirname(target), { recursive: true })
          fs.writeFileSync(target, body.content || '', 'utf8')
          return send(res, 200, Object.assign({ ok: true }, fileInfo(target)))
        }
        if (act === 'append') {
          fs.appendFileSync(target, body.content || '', 'utf8')
          return send(res, 200, Object.assign({ ok: true }, fileInfo(target)))
        }
        if (act === 'mkdir') {
          fs.mkdirSync(target, { recursive: true })
          return send(res, 200, { ok: true })
        }
        if (act === 'delete') {
          const info = fileInfo(target)
          if (info.dir) fs.rmSync(target, { recursive: true, force: true })
          else fs.unlinkSync(target)
          return send(res, 200, { ok: true })
        }
        if (act === 'rename' || act === 'move') {
          if (!body.to) return send(res, 400, { error: 'to مطلوب' })
          fs.mkdirSync(path.dirname(body.to), { recursive: true })
          fs.renameSync(target, body.to)
          return send(res, 200, { ok: true, path: body.to })
        }
        if (act === 'copy') {
          if (!body.to) return send(res, 400, { error: 'to مطلوب' })
          fs.mkdirSync(path.dirname(body.to), { recursive: true })
          fs.copyFileSync(target, body.to)
          return send(res, 200, { ok: true, path: body.to })
        }
        if (act === 'list') {
          const dir = path.resolve(target)
          const entries = fs.readdirSync(dir, { withFileTypes: true }).map((e) => {
            const info = fileInfo(path.join(dir, e.name))
            return {
              name: e.name,
              dir: e.isDirectory(),
              size: info.size,
              mtime: info.mtime,
              ext: path.extname(e.name).slice(1).toLowerCase()
            }
          }).sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name))
          return send(res, 200, { ok: true, path: dir, parent: path.dirname(dir), home: os.homedir(), entries: entries })
        }
        if (act === 'search') {
          const dir = path.resolve(target)
          const q = String(body.query || '').toLowerCase()
          const out = []
          const walk = (d, depth) => {
            if (depth > 3 || out.length >= 200) return
            let list = []
            try { list = fs.readdirSync(d, { withFileTypes: true }) } catch (e) { return }
            for (const e of list) {
              const full = path.join(d, e.name)
              if (e.name.toLowerCase().indexOf(q) >= 0) out.push({ name: e.name, path: full, dir: e.isDirectory(), size: fileInfo(full).size })
              if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') walk(full, depth + 1)
            }
          }
          walk(dir, 0)
          return send(res, 200, { ok: true, results: out })
        }
        if (act === 'stat') {
          return send(res, 200, Object.assign({ ok: true, path: path.resolve(target) }, fileInfo(target)))
        }
        return send(res, 400, { error: 'action غير معروف: ' + act })
      } catch (e) {
        return send(res, 500, { error: String(e.message || e) })
      }
    }

    send(res, 404, { error: 'not found' })
  })
})

server.on('error', (e) => {
  if (e && e.code === 'EADDRINUSE') {
    console.error('')
    console.error('  المنفذ ' + PORT + ' مستخدم بالفعل. أغلق النسخة الأخرى أو شغّل:')
    console.error('  set PORT=8091 && node bridge-v10.cjs')
    console.error('')
    process.exit(1)
  }
  throw e
})

server.listen(PORT, '127.0.0.1', () => {
  console.log('')
  console.log('  ╔══════════════════════════════════════════════════════╗')
  console.log('  ║   AI Operating System — جسر التحكم جاهز  (v' + VERSION + ')        ║')
  console.log('  ╚══════════════════════════════════════════════════════╝')
  console.log('')
  console.log('  الصق هذا العنوان في التطبيق:')
  console.log('      http://localhost:' + PORT)
  console.log('')
  console.log('  رمز الاقتران لهذه الجلسة — لا تشاركه:')
  console.log('      ' + BRIDGE_TOKEN)
  console.log('  ألصق الرمز في إعداد الاتصال داخل التطبيق؛ يتغير عند إعادة تشغيل الجسر.')
  console.log('')
  console.log('  تحكم كامل  ->  /api/pc/do   (فأرة، لوحة مفاتيح، نوافذ، عمليات، لقطات)')
  console.log('  أوامر      ->  /api/pc/exec')
  console.log('  ملفات      ->  /api/pc/file')
  console.log('  Ollama     ->  /ollama/api/tags      (بدون مشاكل CORS)')
  console.log('  ComfyUI    ->  /comfy/system_stats')
  console.log('')
  console.log('  اترك هذه النافذة مفتوحة أثناء العمل، وأغلقها عند الانتهاء.')
  console.log('')
})
`

export const START_WINDOWS = `@echo off
chcp 65001 >nul
title AI Operating System - Bridge
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Node.js غير مثبت على هذا الجهاز.
  echo   نزّله من nodejs.org ثم شغّل هذا الملف مرة أخرى.
  echo.
  pause
  exit /b
)
echo.
echo   تشغيل الجسر... اترك هذه النافذة مفتوحة.
echo.
node bridge-v10.cjs
pause
`

export const START_UNIX = `#!/usr/bin/env bash
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js غير مثبت. نزّله من nodejs.org ثم شغّل هذا الملف مرة أخرى."
  exit 1
fi
echo "تشغيل الجسر... اترك هذه النافذة مفتوحة."
node bridge-v10.cjs
`

const APP_ORIGIN = (() => {
  try { return new URL(window.location.origin).origin } catch { return 'http://localhost:5173' }
})()

export function renderBridgeScript(origin = APP_ORIGIN) {
  let safeOrigin = ''
  try {
    const parsed = new URL(origin)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') safeOrigin = parsed.origin
  } catch {}
  return BRIDGE_SCRIPT.replace("'__AIOS_APP_ORIGIN__'", JSON.stringify(safeOrigin))
}

export const OLLAMA_SETUP = {
  windows: [`set OLLAMA_ORIGINS=${APP_ORIGIN}`, 'ollama serve'],
  windowsPs: [`$env:OLLAMA_ORIGINS="${APP_ORIGIN}"`, 'ollama serve'],
  unix: [`OLLAMA_ORIGINS=${APP_ORIGIN} ollama serve`],
}

export const COMFY_SETUP = `python main.py --enable-cors-header "${APP_ORIGIN}"`
