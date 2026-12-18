import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from './Icon'
import { pcDo, pcExec, pcFile, formatBytes, cloudChat, keyedCloudChat, ollamaChat, webLookup } from '../engine'
import { useApp } from '../hooks/useAppState'

const COMBOS = [
  { keys: 'ctrl+s', label: 'حفظ' },
  { keys: 'ctrl+shift+s', label: 'حفظ باسم' },
  { keys: 'ctrl+c', label: 'نسخ' },
  { keys: 'ctrl+v', label: 'لصق' },
  { keys: 'ctrl+a', label: 'تحديد الكل' },
  { keys: 'ctrl+z', label: 'تراجع' },
  { keys: 'alt+tab', label: 'تبديل نافذة' },
  { keys: 'win', label: 'قائمة ابدأ' },
  { keys: 'win+d', label: 'سطح المكتب' },
  { keys: 'ctrl+shift+esc', label: 'مدير المهام' },
  { keys: 'enter', label: 'Enter' },
  { keys: 'esc', label: 'Esc' },
  { keys: 'ctrl+w', label: 'إغلاق تبويب' },
  { keys: 'f5', label: 'تحديث' },
]

const OPS_HELP = `العمليات المتاحة (استخدم واحدة أو عدة عمليات بالترتيب):
- {"op":"mouse.move","x":120,"y":300}
- {"op":"mouse.click","x":120,"y":300,"button":"left","count":1}
- {"op":"mouse.scroll","delta":3}
- {"op":"mouse.drag","x1":10,"y1":10,"x2":300,"y2":300}
- {"op":"key.type","text":"النص المطلوب كتابته"}
- {"op":"key.press","keys":"ctrl+s"}
- {"op":"window.list"}
- {"op":"window.focus","title":"اسم النافذة"}
- {"op":"window.close","title":"اسم النافذة"}
- {"op":"app.launch","name":"notepad"}
- {"op":"app.launch","name":"ms-settings:"} (الإعدادات في Windows)
- {"op":"sys.volume","level":40}
- {"op":"sys.power","action":"lock|sleep|restart|shutdown"}
- {"op":"clip.get"}
- {"op":"clip.set","text":"نص"}
- {"op":"shot.capture"}
- {"op":"screen.info"}
- {"op":"proc.list"}
- {"op":"file.list","path":"مسار المجلد"}
- {"op":"file.read","path":"مسار الملف"}
- {"op":"file.write","path":"مسار الملف","content":"المحتوى الكامل"}
- {"op":"file.mkdir","path":"مسار المجلد الجديد"}
- {"op":"shell.exec","command":"أمر واحد"}
- {"op":"a11y.invoke","app":"notepad","pid":1234,"hwnd":123456,"target":"0.0","action":"invoke|toggle|select|expand|collapse|setValue","expectedName":"اسم العنصر","automationId":"معرّف العنصر","controlType":"ControlType.Button","value":"نص صريح عند setValue"}`

const MAX_PLAN_OPS = 12

/*
 * فتح التطبيقات بالفأرة والرؤية (تدفق حتمي لا يعتمد على تخمين النموذج للإحداثيات):
 * نقر زر ابدأ الحقيقي حسب إصدار Windows ← كتابة اسم التطبيق في بحث ابدأ ←
 * العثور على نتيجة البحث في شجرة عناصر النافذة ونقرها بالفأرة في مركزها الفعلي،
 * مع لقطة تحقق في كل مرحلة. الاحتياط الأخير تشغيل مباشر بمعرف التطبيق.
 */
const VISUAL_APPS = [
  { label: 'الإعدادات', aliases: ['الإعدادات', 'الاعدادات', 'إعدادات', 'settings', 'setting'], search: 'Settings', fallback: 'ms-settings:', verifyWords: ['settings', 'الإعدادات', 'الاعدادات'] },
  { label: 'المفكرة', aliases: ['المفكرة', 'المفكره', 'notepad'], search: 'Notepad', fallback: 'notepad.exe', verifyWords: ['notepad', 'المفكرة'] },
  { label: 'الحاسبة', aliases: ['الحاسبة', 'الحاسبه', 'calculator', 'calc'], search: 'Calculator', fallback: 'calc.exe', verifyWords: ['calculator', 'الحاسبة'] },
  { label: 'الرسام', aliases: ['الرسام', 'paint', 'mspaint'], search: 'Paint', fallback: 'mspaint.exe', verifyWords: ['paint', 'الرسام'] },
  { label: 'مستكشف الملفات', aliases: ['مستكشف الملفات', 'explorer', 'file explorer'], search: 'File Explorer', fallback: 'explorer.exe', verifyWords: ['explorer', 'المستكشف', 'file explorer'] },
  { label: 'المتصفح كروم', aliases: ['chrome', 'كروم', 'المتصفح', 'متصفح'], search: 'Chrome', fallback: 'chrome.exe', verifyWords: ['chrome'] },
  { label: 'يوتيوب', aliases: ['يوتيوب', 'youtube'], search: 'YouTube', fallback: 'https://www.youtube.com', verifyWords: ['youtube', 'يوتيوب'] },
  { label: 'PowerShell', aliases: ['powershell', 'باورشل'], search: 'PowerShell', fallback: 'powershell.exe', verifyWords: ['powershell'] },
  { label: 'لوحة التحكم', aliases: ['لوحة التحكم', 'control panel'], search: 'Control Panel', fallback: 'control.exe', verifyWords: ['control panel', 'لوحة التحكم'] },
  { label: 'الطرفية', aliases: ['الطرفية', 'الترمينال', 'terminal', 'cmd'], search: 'Terminal', fallback: 'powershell.exe', verifyWords: ['terminal', 'powershell', 'windows terminal'] },
]

function matchVisualOpenApp(q) {
  const text = String(q || '')
  if (!/(افتح|افتحي|شغّل|شغل|ابدأ)/.test(text)) return null
  // طلب مركّب (فتح + كتابة/حفظ/إنشاء…) لا يُبتلع بالتدفق البصري البسيط — يذهب لمخطط النموذج
  if (/(اكتب|احفظ|أنشئ|انسخ|ألصق|غيّر|بدّل|ثم\s+(اكتب|احفظ|أنشئ))/.test(text)) return null
  const lower = text.toLowerCase()
  let best = null
  for (const app of VISUAL_APPS) {
    for (const a of app.aliases) {
      if (lower.includes(a.toLowerCase()) && (!best || a.length > best._len)) best = { ...app, _len: a.length }
    }
  }
  if (best) { delete best._len; return best }
  const hasMouseCue = /(فأر|ماوس|mouse|شاشة|رؤية|رؤيه|بصري|vision|انقر)/i.test(text)
  if (!hasMouseCue) return null
  const extracted = text.replace(/(افتح|افتحي|شغّل|شغل|ابدأ|باستخدام|بالفأرة|بالماوس|ورؤيتها|ورؤية|الرؤية|الشاشة|على الشاشة|لي|من فضلك|رجاءً)/g, ' ').replace(/\s+/g, ' ').trim()
  if (extracted.length < 2 || extracted.length > 40) return null
  return { label: extracted, search: extracted, fallback: null, verifyWords: [extracted.toLowerCase()] }
}

/* المهمة العملاقة: سلسلة طويلة متعددة التطبيقات بالفأرة والرؤية */
function matchMegaMission(q) {
  return /(مهمة\s+(عملاقة|معقدة\s+جدا|معقدة\s+جداً|طويلة|كبيرة)|المهمة\s+العملاقة)/.test(String(q || ''))
}

/* عمليات حتمية قصيرة تُلتقط قبل تخطيط النموذج */
function matchPlayGame(q) {
  const t = String(q || '')
  if (!/(العب|جرّب|جرب|شغّل لعبة|شغل لعبة|play)/i.test(t)) return null
  const m = t.match(/ابحث\s+(?:في\s+)?(?:جوجل|google)?\s*(?:عن\s+)?(.+?)(?:\s+والعب|\s+ثم|\s+وبعدها|$)/)
  let target = 20
  const numM = t.match(/(\d{1,3}|[٠-٩]{1,3})/)
  if (numM) {
    const n = parseInt(numM[1].replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))), 10)
    if (Number.isFinite(n) && n >= 1 && n <= 100) target = n
  } else if (/ثلاثين|ثلاثون/.test(t)) target = 30
  else if (/خمسين|خمسون/.test(t)) target = 50
  return { term: m?.[1]?.trim() || null, target, game: /subway|سبواي|سيرفرز|قطار|train/i.test(t) ? 'subway' : 'snake' }
}

function matchInstallApp(q) {
  const t = String(q || '')
  const m = t.match(/(?:ثبّت|ثبت|نزّل|نزل|حمّل|حمل|install|download)\s+(?:لي\s+)?(?:تطبيق\s+|برنامج\s+)?(.+?)(?:\s+على\s+جهازي|$)/i)
  if (!m) return null
  const name = m[1].trim()
  return name && name.length >= 2 ? { name } : null
}

function matchUpdateApp(q) {
  const t = String(q || '')
  if (!/(حدّث|حدث|تحديث|update|upgrade)/i.test(t)) return null
  const m = t.match(/(?:حدّث|حدث|تحديث|update|upgrade)\s+(?:لي\s+)?(?:تطبيق\s+|برنامج\s+|لعبة\s+)?(.+?)(?:\s+على\s+جهازي|$)/i)
  const name = m?.[1]?.trim()
  return { name: name && name.length >= 2 && !/^(الكل|كل|البرامج|التطبيقات|جهازي)$/.test(name) ? name : null }
}

function matchGoogleSearch(q) {
  const t = String(q || '')
  if (!/(ابحث|دور\s+عن|فتّش|search)/i.test(t)) return null
  if (/(إعدادات|settings)/i.test(t) && /(خلفية|wallpaper)/i.test(t)) return null
  const m = t.match(/ابحث\s+(?:في\s+)?(?:جوجل|google)?\s*(?:عن\s+)?(.+?)(?:\s+ثم|\s+وبعدها|$)/) || t.match(/search\s+(?:for\s+)?(.+?)(?:\s+then|$)/i)
  const term = m ? m[1].trim() : ''
  return term ? { term } : null
}
function matchOpenUrl(q) {
  const t = String(q || '')
  if (!/(افتح|انتقل|اذهب|open)/i.test(t)) return null
  const m = t.match(/(https?:\/\/[^\s"'<]+|[a-z0-9][a-z0-9-]*\.(?:com|net|org|io|dev|ai|co)(?:\/[^\s"'<]*)?)/i)
  if (!m) return null
  const raw = m[1].replace(/[.,؛]+$/, '')
  return { url: /^https?:\/\//i.test(raw) ? raw : `https://${raw}` }
}
function matchDesktopIcon(q) {
  const t = String(q || '')
  if (!/(أيقونة|اختصار|سطح المكتب)/.test(t)) return null
  if (!/(افتح|انقر|اضغط|شغّل|شغل)/.test(t)) return null
  const right = /(يمين|قائمة سياقية|right)/i.test(t)
  let name = ''
  const m1 = t.match(/(?:أيقونة|اختصار)\s+(.+?)(?:\s+على\s+سطح|\s+من\s+سطح|\s+في\s+سطح|$)/)
  const m2 = t.match(/(?:افتح|انقر على|اضغط على)\s+(.+?)\s+(?:من|على)\s+سطح المكتب/)
  name = (m1?.[1] || m2?.[1] || '').trim().replace(/^(أيقونة|اختصار)\s+/, '').replace(/\s+(بالفأرة|بالماوس|ورؤيتها|مرتين).*$/, '').trim()
  if (!name || name.length > 40) return null
  return { name, right }
}
function matchWindowByName(q) {
  const t = String(q || '')
  let m = t.match(/(أغلق|إغلاق|اخرج من|أنهِ|انهِ)\s+(?:نافذة\s+)?(.+?)(?:\s+الآن|\s+من فضلك|$)/)
  if (m?.[2]?.trim()) return { action: 'close', title: m[2].trim() }
  m = t.match(/(ركّز|ركز|انتقل إلى|اعرض)\s+(?:نافذة\s+)?(.+?)(?:\s+الآن|\s+من فضلك|$)/)
  if (m?.[2]?.trim()) return { action: 'focus', title: m[2].trim() }
  return null
}
function matchMouseMove(q) {
  const t = String(q || '')
  if (!/(حرّك|حرك|انقل|move)/i.test(t) || !/(فأرة|ماوس|مؤشر|mouse|cursor)/i.test(t)) return null
  const cm = t.match(/\((\d+)\s*,\s*(\d+)\)/)
  if (cm) return { x: Number(cm[1]), y: Number(cm[2]) }
  if (/(وسط الشاشة|المنتصف|منتصف الشاشة|center)/i.test(t)) return { rel: [0.5, 0.5], label: 'وسط الشاشة' }
  if (/(أعلى الشاشة|الجزء العلوي)/.test(t)) return { rel: [0.5, 0.03], label: 'أعلى الشاشة' }
  if (/(أسفل الشاشة|الجزء السفلي)/.test(t)) return { rel: [0.5, 0.97], label: 'أسفل الشاشة' }
  if (/(الزاوية اليسرى السفلى|اليسار السفلي)/.test(t)) return { rel: [0.03, 0.97], label: 'الزاوية اليسرى السفلى' }
  if (/(الزاوية اليمنى السفلى|اليمين السفلي)/.test(t)) return { rel: [0.97, 0.97], label: 'الزاوية اليمنى السفلى' }
  if (/(الزاوية اليسرى العليا|اليسار العلوي)/.test(t)) return { rel: [0.03, 0.03], label: 'الزاوية اليسرى العليا' }
  if (/(الزاوية اليمنى العليا|اليمين العلوي)/.test(t)) return { rel: [0.97, 0.03], label: 'الزاوية اليمنى العليا' }
  return null
}
function matchMaximizeWindow(q) {
  return /(كبّر|كبر|ملأ الشاشة|املأ الشاشة|maximize)/i.test(String(q || '')) && /(نافذة|الشاشة|window)/i.test(String(q || ''))
}
function matchMuteIntent(q) {
  const t = String(q || '')
  if (/(اكتم|كتم الصوت|أصمت|mute)/i.test(t)) return { action: 'mute' }
  if (/(ألغِ الكتم|إلغاء الكتم|افتح الصوت|unmute)/i.test(t)) return { action: 'unmute' }
  return null
}
function matchVolumeIntent(q) {
  const m = String(q || '').match(/(?:ارفع|اخفض|اضبط|ضع|اجعل).*?(?:الصوت|صوت).*?(\d{1,3})\s*%?/) || String(q || '').match(/الصوت\s*(?:على|إلى|:)?\s*(\d{1,3})\s*%?/)
  if (!m) return null
  const level = Math.max(0, Math.min(100, Number(m[1])))
  return { level }
}
function matchPowerMode(q) {
  const t = String(q || '')
  if (/(توفير الطاقة|وضع التوفير|power saver|اقتصادي)/i.test(t)) return { mode: 'saver', guid: 'a1841308-3541-4fab-b546-fcc2215a8768', label: 'توفير الطاقة' }
  if (/(أداء عال|أعلى أداء|high performance)/i.test(t)) return { mode: 'high', guid: '8c5e7fda-e8b2-4a96-9a74-0d65b7a166bb', label: 'أداء عالٍ' }
  if (/(وضع الطاقة|متوازن|balanced)/i.test(t)) return { mode: 'balanced', guid: '381b4222-f694-41f0-9685-ff5bbbc2fcf2', label: 'متوازن' }
  return null
}
function matchServiceRestart(q) {
  const m = String(q || '').match(/(?:أعد تشغيل|اعد تشغيل|ريستارت|restart)\s+(?:خدمة\s+)?([A-Za-z][\w.-]{1,60})/i)
  return m ? { name: m[1] } : null
}
function matchFileSearch(q) {
  const t = String(q || '')
  const m = t.match(/(?:ابحث عن ملف|دور على ملف|find file)\s+(.+?)(?:\s+في\s+(.+))?$/i)
  if (!m) return null
  return { query: m[1].trim(), folder: m[2]?.trim() || '' }
}
function matchRegionShot(q) {
  const m = String(q || '').match(/(?:لقطة منطقة|قص الشاشة|التقط منطقة).*?\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\)/i)
  return m ? { x: Number(m[2]), y: Number(m[3]), w: Number(m[4]), h: Number(m[5]) } : null
}
function matchHoldIntent(q) {
  const m = String(q || '').match(/(?:اضغط مطولًا|اضغط مع الاستمرار|hold).*?\((\d+)\s*,\s*(\d+)\)/i)
  return m ? { x: Number(m[1]), y: Number(m[2]) } : null
}
function matchTypewriter(q) {
  const m = String(q || '').match(/(?:اكتب ببطء|اكتب حرفًا حرفًا|type slowly)\s*:?\s*(.+)/i)
  return m?.[1]?.trim() ? { text: m[1].trim() } : null
}
function matchTopmostIntent(q) {
  const t = String(q || '')
  let m = t.match(/(?:أزل تثبيت|ألغِ تثبيت|إلغاء تثبيت)\s+(?:نافذة\s+)?(.+?)(?:\s+الآن|$)/)
  if (m?.[1]?.trim()) return { title: m[1].trim(), on: false }
  m = t.match(/(?:ثبّت|ثبت|اجعل|ضع)\s+(?:نافذة\s+)?(.+?)\s+(?:في المقدمة|دائمًا في المقدمة|always on top)/i)
  if (m?.[1]?.trim()) return { title: m[1].trim().replace(/\s+في المقدمة$/, ''), on: true }
  return null
}
function matchWindowMoveIntent(q) {
  const m = String(q || '').match(/(?:انقل|حرّك)\s+نافذة\s+(.+?)\s+إلى\s*\((\d+)\s*,\s*(\d+)(?:\s*,\s*(\d+)\s*,\s*(\d+))?\)/)
  return m ? { title: m[1].trim(), x: Number(m[3]), y: Number(m[4]), w: m[5] ? Number(m[5]) : 0, h: m[6] ? Number(m[6]) : 0 } : null
}
function matchPresetIntent(q) {
  const t = String(q || '')
  if (/(بداية اليوم|صباح الخير|روتين الصباح)/.test(t)) return { preset: 'morning' }
  if (/(إغلاق اليوم|نهاية اليوم|أنهِ اليوم)/.test(t)) return { preset: 'closeDay' }
  if (/(وضع التركيز|focus mode)/i.test(t)) return { preset: 'focus' }
  if (/(وضع اللعب|وضع الجيمنج|gaming mode)/i.test(t)) return { preset: 'gaming' }
  if (/(وضع اجتماع|اجتماع الآن|جهز اجتماع)/.test(t)) return { preset: 'meeting' }
  return null
}

function matchCalcIntent(q) {
  const m = String(q || '').match(/احسب\s*(\d+(?:\.\d+)?)\s*([+\-×xX\*\/÷])\s*(\d+(?:\.\d+)?)/)
  if (!m) return null
  const opMap = { '+': '+', '-': '-', '×': '*', x: '*', X: '*', '*': '*', '/': '/', '÷': '/' }
  return { a: m[1], op: opMap[m[2]] || '*', b: m[3] }
}

/* سلسلة جوجل الكاملة: فتح كروم ← بحث ← خروج ← إعدادات ← تغيير الخلفية */
function matchComplexDemo(q) {
  const t = String(q || '')
  const hasGoogle = /(جوجل|google|كروم|chrome)/i.test(t)
  const hasSearch = /(ابحث|دور\s+عن|فتّش)/.test(t)
  const hasSettings = /(إعدادات|الاعدادات|settings)/i.test(t)
  const hasWallpaper = /(خلفية|خلفيه|wallpaper)/i.test(t)
  if (!hasGoogle || !hasSearch || !hasSettings || !hasWallpaper) return null
  const m = t.match(/ابحث\s+(?:عن\s+)?(.+?)(?=\s+(?:ثم|وبعدها)\b|$)/)
  const term = m ? m[1].trim().replace(/\s+وبعدها.*$/, '') : 'طاقة'
  return { term: term || 'طاقة' }
}

/* مهمة مركبة حتمية: افتح تطبيقًا معروفًا واكتب نصًا ثم احفظ في ملف باسم محدد */
function matchCompoundWriteSave(q) {
  const text = String(q || '')
  if (!/(اكتب|دوّن|ضع\s+فيها)/.test(text)) return null
  const lower = text.toLowerCase()
  let app = null
  for (const a of VISUAL_APPS) {
    if (a.aliases.some((x) => lower.includes(x.toLowerCase()))) { app = a; break }
  }
  if (!app) return null
  const textMatch = text.match(/اكتب[^:：]*[:：]\s*(.+?)(?=\s+(?:ثم\s+)?احفظ|$)/s) || text.match(/اكتب فيها\s+(.+?)(?=\s+(?:ثم\s+)?احفظ|$)/s)
  const nameMatch = text.match(/باسم\s+([^\s]+)/) || text.match(/احفظها?\s+في\s+ملف\s+([^\s]+)/)
  const saveVerb = /(احفظ|حفظه|خزّن|خزن)/.test(text)
  return {
    app,
    toType: textMatch ? textMatch[1].trim() : null,
    fileName: saveVerb && nameMatch ? nameMatch[1].replace(/[.,؛]+$/, '') : null,
    onDesktop: /(سطح المكتب|desktop)/i.test(text),
    inDocs: /(المستندات|documents)/i.test(text),
  }
}
const DECK_TABS = [
  { id: 'tasks', label: 'المحادثة', icon: 'Sparkles' },
  { id: 'screen', label: 'الشاشة', icon: 'Monitor' },
  { id: 'mouse', label: 'الفأرة', icon: 'Radar' },
  { id: 'keys', label: 'الكتابة', icon: 'Type' },
  { id: 'windows', label: 'النوافذ', icon: 'Layout' },
  { id: 'system', label: 'النظام', icon: 'Settings' },
]

function validOperation(op) {
  if (!op || typeof op !== 'object' || typeof op.op !== 'string') return false
  const num = (v, min = 0, max = 100000) => Number.isFinite(v) && v >= min && v <= max
  const shortText = (v, max = 500) => typeof v === 'string' && v.trim().length > 0 && v.length <= max
  if (Object.prototype.hasOwnProperty.call(op, 'wait') && !num(op.wait, 0, 5000)) return false
  switch (op.op) {
    case 'mouse.move': return num(op.x) && num(op.y)
    case 'mouse.click': return num(op.x) && num(op.y) && ['left', 'right'].includes(op.button) && [1, 2].includes(op.count)
    case 'mouse.scroll': return num(op.delta, -20, 20) && op.delta !== 0
    case 'mouse.drag': return num(op.x1) && num(op.y1) && num(op.x2) && num(op.y2)
    case 'key.type': return shortText(op.text, 2000)
    case 'key.press': return typeof op.keys === 'string' && COMBOS.some((c) => c.keys === op.keys)
    case 'window.list': case 'clip.get': case 'shot.capture': case 'screen.info': case 'proc.list': return true
    case 'window.focus': case 'window.close': return shortText(op.title, 200)
    case 'app.launch': return shortText(op.name, 120)
    case 'sys.volume': return num(op.level, 0, 100)
    case 'sys.power': return ['lock', 'sleep', 'restart', 'shutdown'].includes(op.action)
    case 'clip.set': return typeof op.text === 'string' && op.text.length <= 2000
    case 'file.list': case 'file.read': case 'file.mkdir': return shortText(op.path, 500)
    case 'file.write': return shortText(op.path, 500) && typeof op.content === 'string' && op.content.length <= 10000
    case 'shell.exec': return shortText(op.command, 1500)
    case 'a11y.invoke': return shortText(op.app, 60) && Number.isInteger(op.pid) && op.pid > 0 && Number.isSafeInteger(op.hwnd) && op.hwnd > 0 && typeof op.target === 'string' && /^[0-9]+(?:\.[0-9]+)*$/.test(op.target) && ['invoke', 'toggle', 'select', 'expand', 'collapse', 'setValue'].includes(op.action) && typeof op.expectedName === 'string' && op.expectedName.length <= 120 && typeof op.automationId === 'string' && op.automationId.length <= 120 && shortText(op.controlType, 80) && (op.action !== 'setValue' || (typeof op.value === 'string' && op.value.length <= 2000))
    default: return false
  }
}

function matchesAccessibilityObservation(op, observations) {
  if (op?.op !== 'a11y.invoke') return true
  const windowInfo = observations.find((item) => item.app === op.app && item.pid === op.pid && item.hwnd === op.hwnd)
  if (!windowInfo?.tree) return false
  const findNode = (node) => {
    if (!node) return null
    if (node.id === op.target) return node
    for (const child of node.children || []) {
      const found = findNode(child)
      if (found) return found
    }
    return null
  }
  const node = findNode(windowInfo.tree)
  return Boolean(node && node.enabled && node.name === op.expectedName && node.automationId === op.automationId && node.controlType === op.controlType && (node.actions || []).includes(op.action))
}

function parseJsonObject(text) {
  let raw = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  // نماذج التفكير (Gemma/Qwen) قد تسبق JSON بكتل تفكير — تُزال قبل التحليل
  raw = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<thinking>[\s\S]*?<\/thinking>/gi, '').trim()
  const tries = [raw]
  const end = raw.lastIndexOf('}')
  for (const marker of ['{"reply"', '{"ops"', '{"title"', '{"op"']) {
    const i = raw.indexOf(marker)
    if (i > 0) { tries.push(raw.slice(i)); if (end > i) tries.push(raw.slice(i, end + 1)) }
  }
  const start = raw.indexOf('{')
  if (start >= 0 && end > start) tries.push(raw.slice(start, end + 1))
  for (const t of tries) {
    try { return JSON.parse(t) } catch { /* جرّب المرشح التالي */ }
  }
  return null
}

/* تطبيع عمليات النموذج قبل التحقق: قيم افتراضية وأسماء مفاتيح بديلة شائعة من النماذج */
function normalizeOperation(op) {
  if (!op || typeof op !== 'object') return op
  const o = { ...op }
  if (o.op === 'mouse.click') {
    o.button = o.button === 'right' || o.button === 'يمين' ? 'right' : 'left'
    o.count = Number(o.count) > 1 ? 2 : 1
  }
  if (o.op === 'key.press' && typeof o.keys === 'string') {
    let k = o.keys.toLowerCase().replace(/\s+/g, '')
    const alias = { return: 'enter', enter: 'enter', escape: 'esc', windows: 'win', ابدأ: 'win', 'ctrl+shift+escape': 'ctrl+shift+esc' }
    k = alias[k] || k
    o.keys = k
  }
  if (o.op === 'mouse.scroll' && !Number.isFinite(Number(o.delta))) o.delta = -3
  return o
}

function describeOperation(op) {
  const labels = {
    'mouse.move': `تحريك المؤشر إلى (${op.x}, ${op.y})`,
    'mouse.click': `نقر ${op.button === 'right' ? 'يمين' : 'يسار'} عند (${op.x}, ${op.y})`,
    'mouse.scroll': `تمرير ${op.delta > 0 ? 'لأعلى' : 'لأسفل'}`,
    'mouse.drag': `سحب من (${op.x1}, ${op.y1}) إلى (${op.x2}, ${op.y2})`,
    'key.type': 'كتابة نص في النافذة النشطة',
    'key.press': `اختصار لوحة المفاتيح: ${op.keys}`,
    'window.list': 'قراءة النوافذ المفتوحة',
    'window.focus': `الانتقال إلى نافذة: ${op.title}`,
    'window.close': `إغلاق نافذة: ${op.title}`,
    'app.launch': `تشغيل تطبيق: ${op.name}`,
    'sys.volume': `ضبط مستوى الصوت إلى ${op.level}%`,
    'sys.power': `طاقة النظام: ${op.action}`,
    'clip.get': 'قراءة محتوى الحافظة',
    'clip.set': 'تغيير محتوى الحافظة',
    'shot.capture': 'التقاط صورة للشاشة',
    'screen.info': 'قراءة أبعاد الشاشة',
    'proc.list': 'عرض العمليات النشطة',
    'file.list': `عرض الملفات في: ${op.path}`,
    'file.read': `قراءة الملف: ${op.path}`,
    'file.write': `كتابة الملف: ${op.path}`,
    'file.mkdir': `إنشاء مجلد: ${op.path}`,
    'shell.exec': 'تنفيذ أمر طرفية (مراجعة مطلوبة)',
    'a11y.invoke': `تحكم دلالي (${op.action}) في ${op.expectedName || op.controlType}`,
  }
  return labels[op.op] || op.op
}

function describeOperationDetails(op, cwd) {
  const pathLabel = (path) => path === '@cwd' ? (cwd || 'المجلد الحالي على الجهاز') : path
  const details = {
    'mouse.move': `الإحداثيات: X ${op.x}، Y ${op.y}`,
    'mouse.click': `الإحداثيات: X ${op.x}، Y ${op.y} · الزر: ${op.button === 'right' ? 'يمين' : 'يسار'} · العدد: ${op.count}`,
    'mouse.scroll': `مقدار التمرير: ${op.delta}`,
    'mouse.drag': `من (${op.x1}, ${op.y1}) إلى (${op.x2}, ${op.y2})`,
    'key.type': `النص الحرفي:\n${op.text}`,
    'key.press': `الاختصار: ${op.keys}`,
    'window.focus': `عنوان النافذة: ${op.title}`,
    'window.close': `عنوان النافذة: ${op.title}`,
    'app.launch': `اسم التطبيق: ${op.name}`,
    'sys.volume': `المستوى: ${op.level}%`,
    'sys.power': `الإجراء: ${op.action}`,
    'clip.set': `النص الذي سيُنسخ:\n${op.text}`,
    'file.list': `المسار: ${pathLabel(op.path)}`,
    'file.read': `المسار: ${pathLabel(op.path)}`,
    'file.write': `المسار: ${pathLabel(op.path)}\nالمحتوى الكامل:\n${op.content}`,
    'file.mkdir': `المسار: ${pathLabel(op.path)}`,
    'shell.exec': `الأمر الكامل:\n${op.command}`,
    'a11y.invoke': `التطبيق: ${op.app} (PID ${op.pid}) · النافذة: ${op.hwnd}\nمسار العنصر: ${op.target}\nالنوع: ${op.controlType}\nالاسم: ${op.expectedName || '(غير مسمّى)'}\nالمعرّف: ${op.automationId || '(لا يوجد)'}${op.action === 'setValue' ? `\nالنص الحرفي الذي سيُكتب:\n${op.value}` : ''}`,
  }
  return details[op.op] || ''
}

function LogRow({ item }) {
  const tone = item.ok ? 'text-emerald-700' : 'text-rose-600'
  return (
    <div className="flex items-start gap-1.5 px-2 py-1 rounded-lg bg-black/[0.05] border border-black/[0.08]">
      <Icon name={item.ok ? 'Check' : 'X'} size={10} className={`${tone} mt-0.5 shrink-0`} />
      <span dir="ltr" className="ltr flex-1 min-w-0 text-[10px] text-slate-700 break-all text-left">{item.label}</span>
      <span className="text-[9px] text-slate-600 shrink-0">{item.detail}</span>
    </div>
  )
}

export default function ControlDeck({ online, info, onConnect, conversationOnly = false }) {
  const { pushToast, settings, recordActivity } = useApp()
  const [tab, setTab] = useState('tasks')
  const visibleTabs = conversationOnly ? DECK_TABS.filter((item) => item.id === 'tasks') : DECK_TABS
  const [busy, setBusy] = useState('')
  const [log, setLog] = useState([])

  const [px, setPx] = useState(600)
  const [py, setPy] = useState(400)
  const [scroll, setScroll] = useState(3)
  const [drag, setDrag] = useState({ x1: 100, y1: 100, x2: 500, y2: 500 })
  const [text, setText] = useState('')
  const [clip, setClip] = useState('')
  const [volume, setVolume] = useState(30)
  const [windows, setWindows] = useState([])
  const [procs, setProcs] = useState([])
  const [shot, setShot] = useState('')
  const [screen, setScreen] = useState(null)

  const [taskText, setTaskText] = useState('')
  const [messages, setMessages] = useState([
    { id: 'welcome', role: 'assistant', text: 'وعليكم السلام ورحمة الله وبركاته. أهلاً بك، كيف أقدر أساعدك اليوم؟' },
  ])
  const [plan, setPlan] = useState(null)
  const [planBusy, setPlanBusy] = useState(false)
  const [running, setRunning] = useState(false)
  const [planCapture, setPlanCapture] = useState(false)
  const [allowAccessibilityRead, setAllowAccessibilityRead] = useState(false)
  const [approvalRequest, setApprovalRequest] = useState(null)
  const abortRef = useRef(false)
  const chatEndRef = useRef(null)
  const approvalResolverRef = useRef(null)
  const makePlanRef = useRef(null)

  const answerStepApproval = (approved) => {
    if (!approved) abortRef.current = true
    const resolve = approvalResolverRef.current
    approvalResolverRef.current = null
    setApprovalRequest(null)
    resolve?.(approved)
  }

  const note = useCallback((label, ok, detail = '') => {
    setLog((prev) => [{ id: `l_${Date.now()}_${Math.random().toString(16).slice(2)}`, label, ok, detail }, ...prev].slice(0, 40))
  }, [])

  const run = useCallback(async (label, payload) => {
    if (!online) { pushToast('الجسر غير متصل — فعّل الاتصال أولاً', 'warn'); return null }
    setBusy(label)
    try {
      const res = await pcDo(payload)
      note(label, true, res?.note || '')
      return res
    } catch (err) {
      note(label, false, err?.message?.slice(0, 60) || '')
      pushToast(err?.message || 'تعذّر تنفيذ العملية', 'error')
      return null
    } finally {
      setBusy('')
    }
  }, [online, note, pushToast])

  const doMove = () => run(`move ${px},${py}`, { op: 'mouse.move', x: Number(px), y: Number(py) })
  const doClick = (button = 'left', count = 1) => run(`click ${button}${count > 1 ? ' x2' : ''}`, { op: 'mouse.click', x: Number(px), y: Number(py), button, count })
  const doScroll = (dir) => run(`scroll ${dir > 0 ? 'up' : 'down'}`, { op: 'mouse.scroll', delta: dir * Number(scroll) })
  const doDrag = () => run('drag', { op: 'mouse.drag', ...drag })
  const doType = async () => {
    if (!text.trim()) { pushToast('اكتب النص أولاً', 'warn'); return }
    const result = await run('type', { op: 'key.type', text })
    if (result) setText('')
  }
  const doCombo = (keys) => run(keys, { op: 'key.press', keys })

  const loadWindows = async () => {
    const res = await run('window.list', { op: 'window.list' })
    if (res?.windows) setWindows(res.windows)
  }
  const loadProcs = async () => {
    const res = await run('proc.list', { op: 'proc.list' })
    if (res?.processes) setProcs(res.processes)
  }
  const getClip = async () => {
    const res = await run('clip.get', { op: 'clip.get' })
    if (res?.text != null) setClip(res.text)
  }
  const setClipboard = async () => {
    const v = clip.trim()
    if (!v) { pushToast('لا نص للنسخ', 'warn'); return }
    await run('clip.set', { op: 'clip.set', text: v })
  }
  const doShot = async () => {
    const res = await run('shot.capture', { op: 'shot.capture' })
    if (res?.dataUrl) setShot(res.dataUrl)
  }
  const doScreen = async () => {
    const res = await run('screen.info', { op: 'screen.info' })
    if (res?.screen) setScreen(res.screen)
  }
  const doPower = async (action, label) => {
    if (action === 'shutdown' || action === 'restart') {
      const ok = window.confirm(`تأكيد: ${label}؟ سيُغلق الجهاز بعد 5 ثوانٍ.`)
      if (!ok) return
    }
    await run(label, { op: 'sys.power', action })
  }

  /* ─────────── مخطّط المهام بالذكاء الاصطناعي ─────────── */

  const makePlan = async (promptText = taskText, retrying = false) => {
    abortRef.current = false
    const q = promptText.trim()
    if (!q) { pushToast('اكتب المهمة المطلوبة', 'warn'); return }
    if (plan) { pushToast('ألغِ الخطة الحالية أو نفّذها قبل طلب خطة جديدة', 'warn'); return }
    /* التدفقات الحتمية (مهمة عملاقة/بحث/فتح تطبيق/حاسبة…) لا تحتاج نموذجًا — حارس النموذج عند التخطيط الحر فقط */
    const userMessage = { id: `m_${Date.now()}_u`, role: 'user', text: q }
    const contextMessages = retrying
      ? messages.filter((m) => !(m.role === 'assistant' && m.retryText === q))
      : [...messages, userMessage]
    const context = contextMessages.slice(-12).map((m) => `${m.role === 'user' ? 'المستخدم' : 'المساعد'}: ${m.text}`).join('\n')
    if (retrying) setMessages((prev) => prev.filter((m) => !(m.role === 'assistant' && m.retryText === q)))
    else setMessages((prev) => [...prev, userMessage])
    setTaskText('')
    setPlanBusy(true)
    /* طلبات حتمية معروفة لكن الجسر غير متصل: رسالة واضحة بدل السقوط الصامت للنموذج */
    if (!online && (matchMegaMission(q) || matchComplexDemo(q) || matchCompoundWriteSave(q) || matchPlayGame(q) || matchVisualOpenApp(q))) {
      setMessages((prev) => [...prev, { id: `m_${Date.now()}_a`, role: 'assistant', text: 'الجسر غير متصل حاليًا، لذلك لن أستطيع تنفيذ هذه المهمة على جهازك. فعّل اتصال الجسر أولًا (زر «ربط الكمبيوتر» في الأعلى)، ثم أعد إرسال الطلب نفسه.' }])
      setPlanBusy(false)
      return
    }
    /* المهمة العملاقة أولًا: أطول سلسلة حتمية متعددة التطبيقات */
    if (online && matchMegaMission(q)) {
      try {
        const report = await withBigCursor(() => megaMissionFlow())
        setMessages((prev) => [...prev, { id: `m_${Date.now()}_a`, role: 'assistant', text: report }])
        recordActivity({ title: 'المهمة العملاقة المتسلسلة', area: 'الكمبيوتر', status: 'success', detail: 'يوتيوب/بحث/إعدادات/خلفية/مفكرة/حاسبة/رسام' })
      } catch (err) {
        const text = `توقفت المهمة العملاقة: ${err?.message || 'خطأ غير معروف'}`
        setMessages((prev) => [...prev, { id: `m_${Date.now()}_a`, role: 'assistant', text }])
        recordActivity({ title: 'توقفت المهمة العملاقة', area: 'الكمبيوتر', status: 'error', detail: String(err?.message || '').slice(0, 60) })
      } finally {
        setPlanBusy(false)
      }
      return
    }
    /* سلسلة جوجل الكاملة (بحث ← خروج ← إعدادات ← خلفية) لها تدفق حتمي خاص */
    const complexJob = online ? matchComplexDemo(q) : null
    if (complexJob) {
      try {
        const report = await withBigCursor(() => complexDemoFlow(complexJob.term))
        setMessages((prev) => [...prev, { id: `m_${Date.now()}_a`, role: 'assistant', text: report }])
        recordActivity({ title: 'سلسلة جوجل والإعدادات والخلفية', area: 'الكمبيوتر', status: 'success', detail: 'تدفق بصري متسلسل كامل' })
      } catch (err) {
        const text = `تعذّر إكمال سلسلة جوجل والإعدادات: ${err?.message || 'خطأ غير معروف'}`
        setMessages((prev) => [...prev, { id: `m_${Date.now()}_a`, role: 'assistant', text }])
        recordActivity({ title: 'فشل سلسلة جوجل والإعدادات', area: 'الكمبيوتر', status: 'error', detail: String(err?.message || '').slice(0, 60) })
      } finally {
        setPlanBusy(false)
      }
      return
    }
    /* مهام مركبة (فتح + كتابة + حفظ) لها تدفق حتمي خاص قبل أي تخطيط نموذجي */
    const compoundJob = online ? matchCompoundWriteSave(q) : null
    if (compoundJob) {
      try {
        const report = await withBigCursor(() => compoundOpenWriteSaveFlow(compoundJob))
        setMessages((prev) => [...prev, { id: `m_${Date.now()}_a`, role: 'assistant', text: report }])
        recordActivity({ title: `مهمة مركبة: فتح وكتابة وحفظ (${compoundJob.app.label})`, area: 'الكمبيوتر', status: 'success', detail: 'تدفق حتمي متسلسل' })
      } catch (err) {
        const text = `تعذّر إكمال المهمة المركبة في «${compoundJob.app.label}»: ${err?.message || 'خطأ غير معروف'}`
        setMessages((prev) => [...prev, { id: `m_${Date.now()}_a`, role: 'assistant', text }])
        recordActivity({ title: 'فشل مهمة كمبيوتر مركبة', area: 'الكمبيوتر', status: 'error', detail: String(err?.message || '').slice(0, 60) })
      } finally {
        setPlanBusy(false)
      }
      return
    }
    /* إجراءات حتمية قصيرة (بحث/رابط/أيقونة/نافذة/مؤشر/تكبير/حاسبة/لقطة/سطح مكتب) */
    const runDeterministic = async (fn, okTitle, failPrefix) => {
      try {
        const report = await withBigCursor(fn)
        setMessages((prev) => [...prev, { id: `m_${Date.now()}_a`, role: 'assistant', text: report }])
        recordActivity({ title: okTitle, area: 'الكمبيوتر', status: 'success', detail: 'إجراء بصري مباشر' })
      } catch (err) {
        setMessages((prev) => [...prev, { id: `m_${Date.now()}_a`, role: 'assistant', text: `${failPrefix}: ${err?.message || 'خطأ غير معروف'}` }])
        recordActivity({ title: okTitle, area: 'الكمبيوتر', status: 'error', detail: String(err?.message || '').slice(0, 60) })
      } finally { setPlanBusy(false) }
      return true
    }
    if (online) {
      const presetJob = matchPresetIntent(q)
      if (presetJob) { await runDeterministic(() => presetFlow(presetJob.preset), `مسبقة جاهزة: ${presetJob.preset}`, 'تعذّرت المهمة المسبقة'); return }
      const muteJob = matchMuteIntent(q)
      if (muteJob) { await runDeterministic(async () => { await pcDo({ op: 'key.press', keys: 'mute' }); return muteJob.action === 'mute' ? 'كُتم الصوت' : 'أُلغي كتم الصوت' }, 'كتم الصوت', 'تعذّر التحكم بالصوت'); return }
      const volJob = matchVolumeIntent(q)
      if (volJob) { await runDeterministic(async () => { await pcDo({ op: 'sys.volume', level: volJob.level }); return `ضُبط الصوت على ${volJob.level}%` }, 'ضبط الصوت', 'تعذّر ضبط الصوت'); return }
      const powJob = matchPowerMode(q)
      if (powJob) { await runDeterministic(async () => { await pcExec(`powercfg -setactive ${powJob.guid}`, undefined, { shell: 'powershell.exe' }); return `فُعّل وضع الطاقة: ${powJob.label}` }, `وضع الطاقة: ${powJob.label}`, 'تعذّر تبديل وضع الطاقة'); return }
      const svcJob = matchServiceRestart(q)
      if (svcJob) { await runDeterministic(async () => { await pcExec(`Restart-Service -Name '${svcJob.name.replace(/'/g, "''")}' -Force -ErrorAction Stop; 'restarted'`, undefined, { shell: 'powershell.exe' }); return `أُعيد تشغيل خدمة ${svcJob.name}` }, `إعادة تشغيل خدمة ${svcJob.name}`, 'تعذّرت إعادة تشغيل الخدمة'); return }
      const fileJob = matchFileSearch(q)
      if (fileJob) {
        await runDeterministic(async () => {
          let folder = fileJob.folder && /^[a-z]:\\/i.test(fileJob.folder) ? fileJob.folder : ''
          if (!folder) {
            const r = await pcExec("[Environment]::GetFolderPath('Desktop')", undefined, { shell: 'powershell.exe' })
            folder = String(r.output || '').trim().split(/\r?\n/).pop() || ''
          }
          const r = await pcExec(`Get-ChildItem -LiteralPath '${folder.replace(/'/g, "''")}' -Recurse -Filter '*${fileJob.query.replace(/'/g, "''")}*' -ErrorAction SilentlyContinue | Select-Object -First 15 | ForEach-Object { $_.FullName }`, undefined, { shell: 'powershell.exe' })
          const hits = String(r.output || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
          if (!hits.length) return `لا نتائج لـ «${fileJob.query}» في ${folder}`
          if (hits.length === 1) { await pcDo({ op: 'app.launch', name: hits[0] }); return `وُجد وفُتح: ${hits[0]}` }
          return `نتائج «${fileJob.query}» في ${folder}:\n${hits.join('\n')}`
        }, 'بحث ملف', 'تعذّر بحث الملف')
        return
      }
      const installJob = matchInstallApp(q)
      if (installJob && !/(ثعبان|snake)/i.test(q)) {
        await runDeterministic(async () => {
          const safeName = installJob.name.replace(/"/g, '')
          const vRes = await pcExec("try { (winget --version) } catch { 'NOWINGET' }", undefined, { shell: 'powershell.exe' })
          if (String(vRes.output || '').includes('NOWINGET') || !String(vRes.output || '').trim()) throw new Error('أداة winget غير متوفرة على هذا الجهاز — ثبّت التطبيق يدويًا من متجر مايكروسوفت')
          const sRes = await pcExec(`winget search --accept-source-agreements --query "${safeName}"`, undefined, { shell: 'powershell.exe' })
          const sOut = String(sRes.output || '')
          const idMatch = sOut.match(/\n\S[^\n]*?\s([A-Za-z0-9_-]+\.[A-Za-z0-9_.\-]+)\s+\d/)
          if (!idMatch) return `لم أجد «${installJob.name}» في winget — جرّب اسمًا أدق. مخرجات البحث:\n${sOut.slice(0, 700)}`
          const appId = idMatch[1]
          const iRes = await pcExec(`winget install --id ${appId} -e --accept-package-agreements --accept-source-agreements --silent`, undefined, { shell: 'powershell.exe' })
          const iOut = String(iRes.output || '')
          return /successfully installed|installed successfully/i.test(iOut) ? `✅ ثُبّت «${installJob.name}» (${appId}) بنجاح على جهازك` : `اكتمل أمر التثبيت لـ ${appId} — آخر المخرجات:\n${iOut.slice(-700)}`
        }, `تثبيت تطبيق: ${installJob.name}`, 'تعذّر تثبيت التطبيق')
        return
      }
      const updateJob = matchUpdateApp(q)
      if (updateJob) {
        await runDeterministic(async () => {
          if (updateJob.name) {
            const uRes = await pcExec(`winget upgrade --accept-source-agreements --query "${updateJob.name.replace(/"/g, '')}"`, undefined, { shell: 'powershell.exe' })
            const uo = String(uRes.output || '')
            if (/no applicable upgrade|لا تحديث متاح|لم يتم العثور على حزمة/i.test(uo)) return `لا تحديث متاح لـ «${updateJob.name}» حاليًا`
            return `مخرجات تحديث «${updateJob.name}»:\n${uo.slice(-700)}`
          }
          const allRes = await pcExec('winget upgrade --all --accept-package-agreements --accept-source-agreements --silent --include-unknown', undefined, { shell: 'powershell.exe' })
          const ao = String(allRes.output || '')
          return `اكتمل تحديث البرامج القابلة للتحديث:\n${ao.slice(-700)}`
        }, 'تحديث البرامج', 'تعذّر تحديث البرامج')
        return
      }
      if (/(ماذا في الحافظة|اعرض الحافظة|اقرأ الحافظة)/.test(q)) { await runDeterministic(async () => { const r = await pcDo({ op: 'clip.get' }); return `محتوى الحافظة:\n${String(r?.text || '(فارغة)').slice(0, 1200)}` }, 'قراءة الحافظة', 'تعذّرت قراءة الحافظة'); return }
      const clipSetM = q.match(/(?:انسخ|ضع في الحافظة|انسخ إلى الحافظة)\s*:?\s*(.+)/)
      if (clipSetM?.[1]?.trim()) { const txt = clipSetM[1].trim(); await runDeterministic(async () => { await pcDo({ op: 'clip.set', text: txt }); return `نُسخ إلى الحافظة: ${txt.slice(0, 120)}` }, 'نسخ للحافظة', 'تعذّر النسخ'); return }
      const regionJob = matchRegionShot(q)
      if (regionJob) { await runDeterministic(async () => { const r = await pcDo({ op: 'shot.capture', ...regionJob }); if (!r?.dataUrl) throw new Error(r?.note || 'تعذّرت اللقطة'); setShot(r.dataUrl); return `التُقطت المنطقة (${regionJob.x}, ${regionJob.y}) بحجم ${regionJob.w}×${regionJob.h} — ظاهرة أعلاه` }, 'لقطة منطقة محددة', 'تعذّرت لقطة المنطقة'); return }
      const holdJob = matchHoldIntent(q)
      if (holdJob) { await runDeterministic(async () => { await glideOnly(holdJob.x, holdJob.y, 700); await pcDo({ op: 'mouse.hold', x: holdJob.x, y: holdJob.y, ms: 1500 }); return `ضُغط مطولًا عند (${holdJob.x}, ${holdJob.y}) لمدة 1.5 ثانية` }, 'ضغط مطوّل', 'تعذّر الضغط المطوّل'); return }
      const typeJob = matchTypewriter(q)
      if (typeJob) { await runDeterministic(async () => { const chars = [...typeJob.text]; for (let i = 0; i < chars.length; i += 3) { await pcDo({ op: 'key.type', text: chars.slice(i, i + 3).join('') }); await waitMs(150) } return `كُتب ${chars.length} حرفًا ببطء مرئي` }, 'كتابة بطيئة مرئية', 'تعذّرت الكتابة البطيئة'); return }
      const topJob = matchTopmostIntent(q)
      if (topJob) { await runDeterministic(async () => { await pcDo({ op: 'window.topmost', title: topJob.title, on: topJob.on }); return topJob.on ? `ثُبّتت نافذة «${topJob.title}» في المقدمة دائمًا` : `أُزيل تثبيت نافذة «${topJob.title}»` }, 'تثبيت نافذة في المقدمة', 'تعذّر تثبيت النافذة'); return }
      const wmoveJob = matchWindowMoveIntent(q)
      if (wmoveJob) { await runDeterministic(async () => { await pcDo({ op: 'window.move', title: wmoveJob.title, x: wmoveJob.x, y: wmoveJob.y, w: wmoveJob.w, h: wmoveJob.h }); return `نُقلت نافذة «${wmoveJob.title}» إلى (${wmoveJob.x}, ${wmoveJob.y})${wmoveJob.w ? ` بحجم ${wmoveJob.w}×${wmoveJob.h}` : ''}` }, 'نقل نافذة', 'تعذّر نقل النافذة'); return }
      if (/(اعرض|أظهر|اذكر|سرد)\s+(?:كل\s+)?(?:التطبيقات|البرامج(?:\s+المثبتة)?)/.test(q)) {
        await runDeterministic(async () => { const r = await pcDo({ op: 'app.list' }); const apps = r?.apps || []; return `التطبيقات المثبتة (${apps.length}) — أول 60:\n${apps.slice(0, 60).map((a) => a.name).join('، ')}${apps.length > 60 ? `\n…و${apps.length - 60} أخرى — ابحث باسم محدد لفتحها` : ''}` }, 'قائمة التطبيقات', 'تعذّرت قراءة التطبيقات')
        return
      }
      if (/(افتح|شغّل)\s+(?:آخر ملف|الملف الأخير|أحدث ملف)/.test(q)) {
        await runDeterministic(async () => {
          const r = await pcDo({ op: 'app.list' })
          const recent = r?.recent || []
          if (!recent.length) throw new Error('لا ملفات حديثة في قائمة Recent')
          const name = recent[0]
          const pathRes = await pcExec(`Join-Path $env:APPDATA 'Microsoft\\Windows\\Recent\\${name.replace(/'/g, "''")}.lnk'`, undefined, { shell: 'powershell.exe' })
          const p = String(pathRes.output || '').trim().split(/\r?\n/).pop()
          await pcDo({ op: 'app.launch', name: p || name })
          await waitMs(1500)
          return `فُتح آخر ملف: ${name}`
        }, 'فتح آخر ملف', 'تعذّر فتح آخر ملف')
        return
      }
      if (/(اقرأ|اعرض)\s+(?:نص\s+)?(?:الشاشة|النافذة الأمامية|محتوى الشاشة)/.test(q)) {
        await runDeterministic(async () => { const r = await pcDo({ op: 'screen.text' }); const t = String(r?.text || '').trim(); if (!t) throw new Error('لا نص مقروء في النافذة الأمامية'); return `نص النافذة الأمامية:\n${t.slice(0, 1600)}` }, 'قراءة نص الشاشة', 'تعذّرت قراءة الشاشة')
        return
      }
      const playJob = matchPlayGame(q)
      if (playJob) { await runDeterministic(() => playGameFlow(playJob.term, playJob.target, playJob.game), 'بحث ولعب لعبة', 'تعذّر لعب اللعبة'); return }
      const gSearch = matchGoogleSearch(q)
      if (gSearch) { await runDeterministic(() => googleSearchFlow(gSearch.term), `بحث جوجل: ${gSearch.term}`, 'تعذّر بحث جوجل'); return }
      const oUrl = matchOpenUrl(q)
      if (oUrl) { await runDeterministic(() => openUrlFlow(oUrl.url), `فتح رابط: ${oUrl.url}`, 'تعذّر فتح الرابط'); return }
      const dIcon = matchDesktopIcon(q)
      if (dIcon) { await runDeterministic(() => desktopIconFlow(dIcon), `أيقونة سطح المكتب: ${dIcon.name}`, 'تعذّر فتح أيقونة سطح المكتب'); return }
      const calcJob = matchCalcIntent(q)
      if (calcJob) { await runDeterministic(() => calcIntentFlow(calcJob), `حساب ${calcJob.a} ${calcJob.op} ${calcJob.b}`, 'تعذّر حساب الحاسبة'); return }
      const winJob = matchWindowByName(q)
      if (winJob) { await runDeterministic(() => windowByNameFlow(winJob), `${winJob.action === 'close' ? 'إغلاق' : 'تركيز'} نافذة: ${winJob.title}`, 'تعذّر العمل على النافذة'); return }
      const moveJob = matchMouseMove(q)
      if (moveJob) { await runDeterministic(() => mouseMoveFlow(moveJob), 'تحريك المؤشر بانسيابية', 'تعذّر تحريك المؤشر'); return }
      if (matchMaximizeWindow(q)) { await runDeterministic(() => maximizeWindowFlow(), 'تكبير النافذة الأمامية', 'تعذّر تكبير النافذة'); return }
      if (/(لقطة للشاشة|صورة للشاشة|التقط الشاشة|screenshot)/i.test(q)) { await runDeterministic(async () => { const r = await pcDo({ op: 'shot.capture' }); if (r?.dataUrl) setShot(r.dataUrl); return r?.dataUrl ? 'التُقطت الشاشة وتظهر أعلاه في المحادثة' : 'اكتملت اللقطة دون صورة قابلة للعرض' }, 'لقطة شاشة فورية', 'تعذّرت اللقطة'); return }
      if (/(أظهر|اعرض|اذهب إلى)\s+سطح المكتب/.test(q) && !/(أيقونة|اختصار)/.test(q)) { await runDeterministic(async () => { await pcDo({ op: 'key.press', keys: 'win+d' }); await waitMs(900); const r = await pcDo({ op: 'shot.capture' }).catch(() => null); if (r?.dataUrl) setShot(r.dataUrl); return 'عُرض سطح المكتب' }, 'إظهار سطح المكتب', 'تعذّر إظهار سطح المكتب'); return }
    }
    /* طلبات «افتح تطبيقًا بالفأرة والرؤية» تُنفّذ بتدفق بصري حتمي بدل تخطيط النموذج الأعمى */
    const visualApp = online ? matchVisualOpenApp(q) : null
    if (visualApp) {
      try {
        const report = await withBigCursor(() => visualOpenAppFlow(visualApp))
        setMessages((prev) => [...prev, { id: `m_${Date.now()}_a`, role: 'assistant', text: report }])
        recordActivity({ title: `فتح ${visualApp.label} بالفأرة والرؤية`, area: 'الكمبيوتر', status: 'success', detail: 'تدفق بصري مباشر' })
      } catch (err) {
        const text = `تعذّر فتح «${visualApp.label}» بالفأرة والرؤية: ${err?.message || 'خطأ غير معروف'}`
        setMessages((prev) => [...prev, { id: `m_${Date.now()}_a`, role: 'assistant', text }])
        recordActivity({ title: `فشل فتح ${visualApp.label} بصريًا`, area: 'الكمبيوتر', status: 'error', detail: String(err?.message || '').slice(0, 60) })
      } finally {
        setPlanBusy(false)
      }
      return
    }
    /* حارس النموذج هنا فقط: ما قبله تدفقات حتمية لا تحتاج نموذجًا */
    if (settings.provider === 'local' && !settings.localModel) {
      setMessages((prev) => [...prev, { id: `m_${Date.now()}_a`, role: 'assistant', text: 'اختر نموذج Ollama أولًا من إعدادات النماذج لتنفيذ المهام الحرة — أما الأوامر المباشرة (فتح تطبيق، بحث جوجل، لقطة شاشة، حاسبة…) فتعمل دون نموذج.' }])
      pushToast('اختر نموذج Ollama أولاً', 'warn')
      setPlanBusy(false)
      return
    }
    if (settings.provider !== 'local' && !settings.cloudModel) {
      setMessages((prev) => [...prev, { id: `m_${Date.now()}_a`, role: 'assistant', text: 'اختر نموذجًا سحابيًا أولًا من إعدادات النماذج لتنفيذ المهام الحرة — أما الأوامر المباشرة (فتح تطبيق، بحث جوجل، لقطة شاشة، حاسبة…) فتعمل دون نموذج.' }])
      pushToast('اختر نموذجاً من إعدادات النماذج أولاً', 'warn')
      setPlanBusy(false)
      return
    }
    const readAccessibilityForPlan = allowAccessibilityRead
    const observed = []
    setAllowAccessibilityRead(false)
    try {
      let desktopObservation = ''
      if (readAccessibilityForPlan && online && info?.caps?.accessibility) {
        try {
          const listed = await pcDo({ op: 'window.list' })
          const targets = (listed.windows || []).filter((item) => Number(item.pid) > 0 && item.app).slice(0, 3)
          for (const item of targets) {
            try {
              const tree = await pcDo({ op: 'a11y.tree', pid: Number(item.pid), depth: 3, maxNodes: 45 })
              if (tree?.tree) observed.push({ app: String(item.app).slice(0, 60), pid: Number(item.pid), hwnd: Number(tree.hwnd), tree: tree.tree })
            } catch { /* inaccessible, protected, or stale window */ }
          }
        } catch { /* continue with the user's text if discovery is unavailable */ }
        if (observed.length) desktopObservation = `\n\nرصد UI Automation محدود (أسماء عناصر التحكم فقط، بلا قيم الحقول):\n${JSON.stringify(observed)}`
      }
      let visionImages = []
      let visionNote = ''
      if (settings.provider === 'local' && online && /gemma|llava|moondream|vl|vision/i.test(settings.localModel || '') && /(فأر|ماوس|شاشة|رؤية|انقر|اضغط|أيقونة|زر)/.test(q)) {
        try {
          const shotNow = await pcDo({ op: 'shot.capture' })
          if (shotNow?.dataUrl) {
            visionImages = [shotNow.dataUrl.split(',')[1]]
            visionNote = '\n- لقطة الشاشة الحالية مرفقة كصورة في آخر رسالة لهذا الطلب: حدّد منها إحداثيات النقر والأزرار بدقة ولا تخمّن ما هو ظاهر فيها.'
          }
        } catch { /* بلا صورة */ }
      }
      const operationsHelp = readAccessibilityForPlan ? OPS_HELP : OPS_HELP.replace(/^.*a11y\.invoke.*$/m, '')
      const system = `أنت مساعد كمبيوتر عربي يحوّل المحادثة إلى خطوات واضحة على جهاز المستخدم (${info?.platform || 'unknown'}).
استخدم السياق السابق لفهم الإشارات مثل «نعم»، «افعل ذلك»، و«ثم كمل»؛ لا تكرر ما أُنجز.

${operationsHelp}

قواعد:
- أعد JSON فقط بالشكل: {"reply":"رد عربي قصير","title":"عنوان الخطة","ops":[{...}]} وبحد أقصى ${MAX_PLAN_OPS} عملية.
- استخدم عمليات القائمة حرفياً فقط؛ لا تخترع أسماء عمليات أو حقولاً تنفيذية.
- ${readAccessibilityForPlan ? 'عند توفر رصد UI Automation، فضّل a11y.invoke للأزرار وعناصر التحكم المسماة بدلاً من تخمين إحداثيات الفأرة، وطابق PID وhwnd ومسار العنصر والاسم والمعرّف والنوع حرفياً مع الرصد.' : 'لا تستخدم a11y.invoke؛ لم يوافق المستخدم على قراءة شجرة الواجهة لهذه الخطة.'}
- لا تحاول استنتاج قيم الحقول أو كلمات المرور؛ لا تقرأها الشجرة ولا تضعها في الخطة. استخدم setValue فقط للنص الذي طلبه المستخدم صراحة.
- اختر أقل عدد من العمليات والقدرات اللازمة لتحقيق الطلب؛ استخدم قدرة واحدة إذا كانت كافية، واجمع عدة قدرات فقط عندما يتطلب الطلب ذلك، وبالترتيب المنطقي.
- لا تُدرج عمليات استكشافية أو خطوات إضافية غير لازمة. إذا كانت معلومة أساسية ناقصة أو الهدف ملتبساً، اسأل سؤالاً في reply واجعل ops مصفوفة فارغة.
- اجمع القدرات المناسبة في خطة واحدة عند الحاجة، مثل تشغيل تطبيق ثم كتابة نص ثم حفظه في ملف.
- لا تخمّن إحداثيات الفأرة أو أسماء النوافذ أو مسارات الملفات؛ إذا لزم هدف غير معروف فاطلب توضيحاً في reply واجعل ops مصفوفة فارغة.
- لفتح تطبيق معروف استخدم app.launch بمعرّفه الصحيح (ms-settings: للإعدادات، notepad.exe للمفكرة، calc.exe للحاسبة) بدل تخمين إحداثيات النقر.
- إذا طلب المستخدم المجلد الحالي فاستخدم المسار الخاص "@cwd"؛ سيُحلّ محلياً ولن يُرسل مسار الجهاز إلى النموذج.
- لا تستخدم shell.exec إلا إذا طلب المستخدم أمراً طرفياً أو كان ضرورياً بوضوح؛ اكتب الأمر كاملاً ليتمكن المستخدم من مراجعته.
- لا تحذف ملفات أو تقتل عمليات، ولا تكتب ملفاً أو تغيّر الحافظة إلا إذا طلب المستخدم ذلك صراحة.
- لا تضف sys.power إلا بطلب صريح، ولا تخفِ آثاره.
- عند سؤال عام لا يحتاج تحكماً، أجب في reply واجعل ops فارغة.
- استخدم key.type للنص الحرفي الذي طلبه المستخدم فقط. لا تنفذ أي عملية تلقائياً.
${visionNote}
سياق المحادثة:
${context}${desktopObservation}`
      const messagesForModel = [{ role: 'user', content: 'حوّل سياق المحادثة أعلاه إلى JSON المطلوب فقط.' }]
      if (visionImages.length) messagesForModel.push({ role: 'user', content: 'لقطة الشاشة الحالية:', images: visionImages })
      const callPlanner = async (msgs) => {
        if (settings.provider === 'local') {
          return await ollamaChat({ model: settings.localModel, messages: [{ role: 'system', content: system }, ...msgs], temperature: 0.15, numCtx: Math.max(settings.numCtx || 8192, 8192) })
        }
        if (settings.provider === 'cloudkey') {
          return await keyedCloudChat({ provider: settings.cloudProvider, model: settings.cloudModel, system, messages: msgs })
        }
        return await cloudChat({ provider: settings.cloudProvider, model: settings.cloudModel, system, messages: msgs, profile: settings.cloudProfile })
      }
      let parsed = null
      let validOps = null
      for (let attempt = 0; attempt < 2 && !validOps; attempt += 1) {
        const responseText = await callPlanner(messagesForModel)
        const candidate = parseJsonObject(responseText)
        if (candidate && Array.isArray(candidate.ops) && candidate.ops.length <= MAX_PLAN_OPS) {
          const ops = candidate.ops.map(normalizeOperation)
          if (ops.every((op) => validOperation(op) && matchesAccessibilityObservation(op, observed))) {
            parsed = candidate
            validOps = ops
            break
          }
        }
        console.warn('[deck] invalid plan attempt', attempt, String(responseText || '').slice(0, 400))
        if (attempt === 0) {
          messagesForModel.push({ role: 'user', content: 'ردك السابق غير صالح الشكل. أعد JSON واحدًا فقط بالحقول المطلوبة حرفيًا: mouse.click يحتاج x وy وbutton ("left" أو "right") وcount (1 أو 2)، وkey.press يحتاج keys من القائمة، ولا تضف أي نص خارج JSON.' })
        }
      }
      if (!validOps) {
        setMessages((prev) => [...prev, { id: `m_${Date.now()}_a`, role: 'assistant', text: 'لم أتمكن من تحويل الطلب إلى خطوات آمنة ومدعومة. أعد صياغته أو حدّد التطبيق أو الملف المطلوب.' }])
        pushToast('تعذّر التحقق من خطوات المساعد', 'warn')
        return
      }
      const reply = typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply.trim() : (validOps.length ? 'هذه الخطوات المقترحة. راجعها قبل أن أبدأ.' : 'كيف يمكنني مساعدتك أكثر؟')
      setMessages((prev) => [...prev, { id: `m_${Date.now()}_a`, role: 'assistant', text: reply }])
      if (validOps.length) setPlan({ title: String(parsed.title || 'خطة التحكم بالكمبيوتر').slice(0, 120), ops: validOps })
    } catch (err) {
      const rawError = err?.message || 'تعذّر الاتصال بمساعد الذكاء الاصطناعي'
      const networkFailure = err?.code === 'NETWORK' || /network error|failed to fetch|load failed/i.test(rawError)
      const errorText = networkFailure
        ? 'تعذّر على المعاينة الوصول إلى خدمة الذكاء الاصطناعي؛ قد تكون الخدمة لا تسمح بعنوان المعاينة حالياً. لم تُنشأ خطة ولم يُنفّذ أي إجراء. أصلح اتصال الخدمة ثم أعد المحاولة.'
        : rawError
      setMessages((prev) => [...prev, { id: `m_${Date.now()}_a`, role: 'assistant', text: errorText, retryText: q }])
      pushToast(errorText, 'error')
    } finally {
      setPlanBusy(false)
    }
  }

  const executeOperation = async (op) => {
    const label = describeOperation(op)
    if (!online) { pushToast('اربط الكمبيوتر أولاً لتنفيذ الخطة', 'warn'); return null }
    if (op.op === 'shell.exec' || op.op.startsWith('file.')) {
      setBusy(label)
      try {
        if (op.op === 'shell.exec') {
          const result = await pcExec(op.command, undefined, { cwd: info?.cwd || undefined })
          note(label, Number(result.code) === 0, `exit ${result.code}`)
          return { ...result, __failed: Number(result.code) !== 0 }
        }
        const action = op.op.slice('file.'.length)
        const path = op.path === '@cwd' ? (info?.cwd || '') : op.path
        if (!path) throw new Error('لم أستطع تحديد المجلد الحالي من الجسر')
        const result = await pcFile({ action, path, ...(action === 'write' ? { content: op.content } : {}) })
        if (result?.ok === false) throw new Error(result.error || 'لم يؤكد الجسر العملية')
        note(label, true, action === 'write' ? `تم الحفظ · ${formatBytes(result.size || 0)}` : '')
        return { ...result, path }
      } catch (err) {
        note(label, false, err?.message?.slice(0, 60) || '')
        pushToast(err?.message || 'تعذّر تنفيذ العملية', 'error')
        return null
      } finally {
        setBusy('')
      }
    }
    const result = await run(label, op)
    if (op.op === 'shot.capture' && result?.dataUrl) setShot(result.dataUrl)
    return result
  }

  const describeResult = (op, result) => {
    if (op.op === 'shell.exec') return `رمز الخروج ${result.code}\n${String(result.output || '(لا مخرجات)').slice(0, 1600)}`
    if (op.op === 'file.list') return (result.entries || []).slice(0, 30).map((entry) => `${entry.dir ? '📁' : '📄'} ${entry.name}${entry.dir ? '' : ` · ${formatBytes(entry.size || 0)}`}`).join('\n') || 'المجلد فارغ.'
    if (op.op === 'file.read') return `محتوى الملف (${result.path}):\n${String(result.content || '').slice(0, 1600)}`
    if (op.op === 'file.write') return `تم حفظ ${result.path}${result.size != null ? ` · ${formatBytes(result.size)}` : ''}.`
    if (op.op === 'file.mkdir') return `تم إنشاء المجلد ${result.path}.`
    if (op.op === 'window.list') return `النوافذ المفتوحة: ${(result.windows || []).map((w) => w.title).filter(Boolean).slice(0, 15).join('، ') || 'لا توجد نوافذ ظاهرة.'}`
    if (op.op === 'proc.list') return `العمليات: ${(result.processes || []).slice(0, 12).map((p) => p.name).join('، ') || 'لا توجد بيانات.'}`
    if (op.op === 'screen.info') return result.screen ? `دقة الشاشة ${result.screen.width}×${result.screen.height}.` : 'تم فحص الشاشة.'
    if (op.op === 'clip.get') return `محتوى الحافظة:\n${String(result.text || '').slice(0, 1000)}`
    if (op.op === 'shot.capture') return result.dataUrl ? (conversationOnly ? 'التُقطت لقطة الشاشة محليًا وستظهر في المحادثة.' : 'التُقطت الشاشة؛ افتح تبويب «الشاشة» لمعاينتها.') : 'اكتمل طلب لقطة الشاشة.'
    return result.note || 'تمت الخطوة.'
  }

  useEffect(() => { makePlanRef.current = makePlan })
  useEffect(() => {
    const handler = (e) => {
      const t = String(e?.detail || '')
      if (t) makePlanRef.current?.(t)
    }
    window.addEventListener('aios-run-task', handler)
    return () => window.removeEventListener('aios-run-task', handler)
  }, [])
  useEffect(() => {
    const onMacro = async (e) => {
      const id = e?.detail?.id
      let macros = []
      try { macros = JSON.parse(localStorage.getItem('aios_deck_macros') || '[]') } catch { /* ignore */ }
      const macro = macros.find((m) => m.id === id) || macros[0]
      if (!macro?.ops?.length) { pushToast('لا ماكرو مسجل بعد — نفّذ خطة من المحادثة أولًا لتسجيلها تلقائيًا', 'warn'); return }
      if (!window.confirm(`تشغيل الماكرو «${macro.name}» (${macro.ops.length} خطوة مسجلة)؟`)) return
      setRunning(true)
      const lines = [`▶ تشغيل الماكرو: ${macro.name}`]
      for (const op of macro.ops) {
        const res = await executeOperation(op)
        lines.push(`${describeOperation(op)}: ${res ? 'تم' : 'فشل — توقف'}`)
        if (!res) break
        await waitMs(250)
      }
      setRunning(false)
      setMessages((prev) => [...prev, { id: `m_${Date.now()}_a`, role: 'assistant', text: lines.join('\n') }])
    }
    const onStop = () => {
      abortRef.current = true
      answerStepApproval(false)
      pushToast('أُوقف كل شيء فورًا', 'warn')
    }
    window.addEventListener('aios-run-macro', onMacro)
    window.addEventListener('aios-stop-all', onStop)
    return () => { window.removeEventListener('aios-run-macro', onMacro); window.removeEventListener('aios-stop-all', onStop) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const waitMs = (ms) => new Promise((r) => setTimeout(r, ms))

  /* تدفق بصري حتمي: ابدأ ← بحث ← نقر النتيجة بالفأرة (من شجرة العناصر) ← تحقق بلقطة وقائمة نوافذ */
  /* انزلاق سلس مرئي للمؤشر ثم نقر — الحركة الحقيقية التي يراها المستخدم على شاشته */
  const glidePrefMs = () => { try { const v = Number(localStorage.getItem('aios_glide_ms') || 0); return v >= 200 && v <= 3000 ? v : 650 } catch { return 650 } }
  const glideOnly = async (x, y, duration = glidePrefMs()) => {
    try {
      await pcDo({ op: 'mouse.glide', x: Math.round(x), y: Math.round(y), duration })
    } catch {
      try { await pcDo({ op: 'mouse.move', x: Math.round(x), y: Math.round(y) }) } catch { /* تجاهل */ }
    }
  }
  const glideClick = async (x, y, button = 'left', count = 1) => {
    await glideOnly(x, y)
    /* تمرير الإحداثيات للنقر نفسه أيضًا: الجسر يثبّت الموضع الدقيق قبل الضغطة (مثبت عمليًا) */
    await pcDo({ op: 'mouse.click', x: Math.round(x), y: Math.round(y), button, count })
  }

  /* مؤشر فأرة أحمر كبير مرئي على الشاشة الحقيقية أثناء التدفقات البصرية، يُوقف بعدها */
  const withBigCursor = async (fn) => {
    let started = false
    try {
      const r = await pcDo({ op: 'cursor.overlay', action: 'start' })
      started = Boolean(r?.started || r?.already)
    } catch { /* بلا مؤشر مرئي إن رفض الجسر */ }
    try {
      return await fn()
    } finally {
      if (started) { try { await pcDo({ op: 'cursor.overlay', action: 'stop' }) } catch { /* ignore */ } }
    }
  }

  const visualOpenAppFlow = async (app) => {
    const lines = [`أفتح «${app.label}» بالفأرة مع لقطات تحقق:`]
    const snap = async (tag) => {
      try {
        const r = await pcDo({ op: 'shot.capture' })
        if (r?.dataUrl) { setShot(r.dataUrl); lines.push(`📸 ${tag}`) }
      } catch { /* اللقطة للتحقق البصري فقط */ }
    }
    const scr = await pcDo({ op: 'screen.info' })
    const w = Number(scr?.screen?.width) || 1920
    const h = Number(scr?.screen?.height) || 1080
    lines.push(`أبعاد الشاشة: ${w}×${h}`)
    await snap('لقطة قبل البدء')
    let isWin11 = true
    try {
      const r = await pcExec("(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion').CurrentBuildNumber", undefined, { shell: info?.platform === 'win32' ? 'powershell.exe' : undefined })
      const build = Number(String(r.output || '').trim())
      if (Number.isFinite(build) && build > 0) isWin11 = build >= 22000
    } catch { /* افترض الحديث */ }
    const startX = isWin11 ? Math.round(w / 2) : 26
    const startY = Math.max(10, h - 24)
    note(`فتح ${app.label}: نقر زر ابدأ (${startX}, ${startY})`, true)
    await glideClick(startX, startY)
    await waitMs(1100)
    await snap('قائمة ابدأ مفتوحة')
    await pcDo({ op: 'key.type', text: app.search })
    lines.push(`كُتب في بحث ابدأ: ${app.search}`)
    await waitMs(1500)
    await snap('نتائج البحث')
    let clickedByA11y = false
    try {
      const treeRes = await pcDo({ op: 'a11y.tree', depth: 4, maxNodes: 140 })
      const flat = []
      const walk = (n) => { if (!n) return; if (Array.isArray(n.actions) && n.actions.length) flat.push(n); (n.children || []).forEach(walk) }
      walk(treeRes?.tree)
      const normArText = (s) => String(s || '').toLowerCase().replace(/ال(?=\S)/g, '').replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه')
      const needle = normArText(app.search)
      const labelNeedle = normArText(app.label)
      const usable = flat.filter((n) => n.enabled && n.bounds?.width > 0).map((n) => ({ ...n, _normName: normArText(n.name) }))
      const node = usable.find((n) => n._normName.includes(needle) || (labelNeedle && n._normName.includes(labelNeedle)))
        || usable.find((n) => needle.split(/\s+/).some((p) => p.length > 3 && n._normName.includes(p)))
      if (node) {
        const cx = Math.round(node.bounds.x + node.bounds.width / 2)
        const cy = Math.round(node.bounds.y + node.bounds.height / 2)
        await glideClick(cx, cy)
        lines.push(`نُقرت نتيجة «${node.name || node.controlType}» بالفأرة عند (${cx}, ${cy})`)
        clickedByA11y = true
      }
    } catch { /* أكمل بلوحة المفاتيح */ }
    if (!clickedByA11y) {
      await pcDo({ op: 'key.press', keys: 'enter' })
      lines.push('ضُغط Enter لفتح أول نتيجة')
    }
    await waitMs(2200)
    await snap('بعد الفتح')
    const normArText = (s) => String(s || '').toLowerCase().replace(/ال(?=\S)/g, '').replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه')
    const checkOpen = async () => {
      try {
        const r = await pcDo({ op: 'window.list' })
        const titles = (r.windows || []).map((x) => String(x.title || ''))
        const hit = titles.find((t) => (app.verifyWords || []).some((word) => normArText(t).includes(normArText(word))))
        return hit || null
      } catch { return null }
    }
    let openedTitle = await checkOpen()
    if (!openedTitle) { await waitMs(1800); openedTitle = await checkOpen() }
    if (!openedTitle && app.fallback) {
      lines.push(`لم أجد نافذة «${app.label}» بعد — أجرّب التشغيل المباشر الاحتياطي (${app.fallback})`)
      await pcDo({ op: 'app.launch', name: app.fallback })
      await waitMs(2200)
      openedTitle = await checkOpen()
      await snap('بعد التشغيل الاحتياطي')
    }
    if (openedTitle) {
      // تركيز النافذة الجديدة بالعنوان الكامل الموثّق قبل أي كتابة لاحقة
      try { await pcDo({ op: 'window.focus', title: openedTitle }); await waitMs(600) } catch { /* تجاهل */ }
    }
    lines.push(openedTitle ? `✅ فُتح «${app.label}» — النافذة الظاهرة: ${openedTitle}` : `⚠️ لم أتحقق من فتح «${app.label}» في قائمة النوافذ — راجع اللقطة أعلاه في المحادثة`)
    return lines.join('\n')
  }

  /* تبويب مفكرة جديد عبر زر «تبويب جديد» الحقيقي من الشجرة (Ctrl+N لا ينشئ تبويبًا دائمًا هنا) */
  const newNotepadTab = async () => {
    try {
      const treeRes = await pcDo({ op: 'a11y.tree', depth: 5, maxNodes: 200 })
      const flat = []
      const walk = (n) => { if (!n) return; if (Array.isArray(n.actions) && n.actions.length) flat.push(n); (n.children || []).forEach(walk) }
      walk(treeRes?.tree)
      const addBtn = flat.find((n) => n.enabled && n.bounds?.width > 0 && /add new tab|تبويب جديد|new tab/i.test(n.name || ''))
      if (addBtn) {
        await glideClick(Math.round(addBtn.bounds.x + addBtn.bounds.width / 2), Math.round(addBtn.bounds.y + addBtn.bounds.height / 2))
        await waitMs(800)
        return true
      }
    } catch { /* تجاهل */ }
    try { await pcDo({ op: 'key.press', keys: 'ctrl+n' }); await waitMs(700) } catch { /* تجاهل */ }
    return false
  }

  /* مهمة مركبة حتمية: فتح التطبيق بصريًا ← كتابة النص ← كتابة الملف عبر الجسر ← تحقق */
  const compoundOpenWriteSaveFlow = async (job) => {
    const lines = []
    const openReport = await visualOpenAppFlow(job.app)
    lines.push(openReport)
    if (job.fileName && job.app.search === 'Notepad') {
      await newNotepadTab()
      lines.push('فُتح تبويب جديد فارغ في المفكرة')
    }
    if (job.toType) {
      note(`كتابة النص في ${job.app.label}`, true)
      await pcDo({ op: 'key.type', text: job.toType })
      lines.push(`كُتب النص في ${job.app.label}: ${job.toType.slice(0, 90)}`)
      await waitMs(600)
    }
    if (job.fileName) {
      // حفظ موثوق: كتابة الملف عبر الجسر بنفس النص المكتوب في النافذة (لصق حوار الحفظ غير مستقر)
      let targetPath = job.fileName
      const folderName = job.onDesktop ? 'Desktop' : job.inDocs ? 'Documents' : null
      if (folderName) {
        try {
          const r = await pcExec(`[Environment]::GetFolderPath('${folderName}')`, undefined, { shell: info?.platform === 'win32' ? 'powershell.exe' : undefined })
          const folder = String(r.output || '').trim().split(/\r?\n/).pop()
          if (folder) targetPath = `${folder}\\${job.fileName}`
        } catch { /* اكتفِ باسم الملف وحده */ }
      }
      const written = await pcFile({ action: 'write', path: targetPath, content: job.toType || '' })
      lines.push(`حُفظ الملف عبر الجسر: ${written?.path || targetPath}`)
      await waitMs(1200)
      try { const r = await pcDo({ op: 'shot.capture' }); if (r?.dataUrl) setShot(r.dataUrl) } catch { /* تجاهل */ }
      lines.push(`✅ حُفظ الملف فعليًا: ${targetPath}`)
    }
    return lines.join('\n')
  }

  /* السلسلة الكاملة: كروم بالفأرة ← بحث جوجل ← خروج ← الإعدادات بالفأرة ← التخصيص/الخلفية ← خلفية جديدة */
  const complexDemoFlow = async (term) => {
    const lines = []
    const snap = async (tag) => {
      try { const r = await pcDo({ op: 'shot.capture' }); if (r?.dataUrl) { setShot(r.dataUrl); lines.push(`📸 ${tag}`) } } catch { /* تجاهل */ }
    }
    const chromeApp = VISUAL_APPS.find((a) => a.search === 'Chrome')
    const settingsApp = VISUAL_APPS.find((a) => a.search === 'Settings')
    lines.push(await visualOpenAppFlow(chromeApp))
    await waitMs(2800)
    await pcDo({ op: 'key.press', keys: 'ctrl+l' })
    await waitMs(350)
    await pcDo({ op: 'key.type', text: term })
    await pcDo({ op: 'key.press', keys: 'enter' })
    lines.push(`بُحث في جوجل عن: ${term}`)
    await waitMs(3800)
    await snap('نتائج بحث جوجل')
    await pcDo({ op: 'key.press', keys: 'ctrl+w' })
    lines.push('أُغلق تبويب البحث (الخروج من جوجل)')
    await waitMs(1200)
    lines.push(await visualOpenAppFlow(settingsApp))
    await waitMs(1500)
    const clickByName = async (names) => {
      try {
        const wl = await pcDo({ op: 'window.list' })
        const win = (wl.windows || []).find((w) => /إعدادات|settings/i.test(String(w.title || '')))
        const treeRes = await pcDo({ op: 'a11y.tree', pid: Number(win?.pid) || 0, depth: 6, maxNodes: 300 })
        const flat = []
        const walk = (n) => { if (!n) return; if (Array.isArray(n.actions) && n.actions.length) flat.push(n); (n.children || []).forEach(walk) }
        walk(treeRes?.tree)
        const norm = (s) => String(s || '').toLowerCase().replace(/ال(?=\S)/g, '').replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه')
        const node = flat.find((n) => n.enabled && n.bounds?.width > 0 && names.some((nm) => norm(n.name).includes(norm(nm))))
        if (!node) return false
        const cx = Math.round(node.bounds.x + node.bounds.width / 2)
        const cy = Math.round(node.bounds.y + node.bounds.height / 2)
        await glideClick(cx, cy)
        lines.push(`نُقر «${node.name || node.controlType}» عند (${cx}, ${cy})`)
        return true
      } catch { return false }
    }
    if (await clickByName(['التخصيص', 'Personalization', 'الشخصي'])) {
      await waitMs(1800)
      await snap('صفحة التخصيص في الإعدادات')
    } else {
      lines.push('لم أجد زر التخصيص في شجرة الإعدادات — تابع يدويًا من القائمة الجانبية')
    }
    if (await clickByName(['الخلفية', 'Background', 'background'])) {
      await waitMs(1800)
      await snap('صفحة الخلفية')
    }
    try {
      const r = await pcExec("Add-Type -AssemblyName System.Drawing; $img = New-Object System.Drawing.Bitmap 1920,1080; $g = [System.Drawing.Graphics]::FromImage($img); $br = New-Object System.Drawing.Drawing2D.LinearGradientBrush([System.Drawing.Point]::new(0,0),[System.Drawing.Point]::new(1920,1080),[System.Drawing.Color]::FromArgb(25,55,170),[System.Drawing.Color]::FromArgb(0,190,190)); $g.FillRectangle($br,0,0,1920,1080); $p = Join-Path ([Environment]::GetFolderPath('Desktop')) 'aios-wallpaper.png'; $img.Save($p,[System.Drawing.Imaging.ImageFormat]::Png); $img.Dispose(); Add-Type -Namespace W -Name U -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool SystemParametersInfo(int a, int b, string c, int d);'; [W.U]::SystemParametersInfo(20,0,$p,3) | Out-Null; $p", undefined, { shell: 'powershell.exe' })
      lines.push(`طُبّقت خلفية جديدة: ${String(r.output || '').trim().split(/\r?\n/).pop()}`)
    } catch (e) {
      lines.push(`تعذّر تطبيق الخلفية: ${e?.message || 'خطأ'}`)
    }
    await waitMs(1200)
    try { await pcDo({ op: 'key.press', keys: 'win+d' }) } catch { /* ignore */ }
    await waitMs(800)
    await snap('سطح المكتب بالخلفية الجديدة')
    lines.push('✅ اكتملت السلسلة: فتح جوجل وبحث ثم خروج ثم إعدادات وتغيير الخلفية')
    return lines.join('\n')
  }

  /* المهمة العملاقة: سلسلة طويلة (يوتيوب ← بحث ← إعدادات وخلفية ← مفكرة وحفظ ← حاسبة ← رسم) */
  /* مقدمة كروم الحقيقية: أول سطري نص الشاشة يحملان عنوان النافذة الأمامية (لا محتوى محادثة قديم) */
  const chromeHeadIsFront = async () => {
    try {
      const fg = await pcDo({ op: 'screen.text' })
      const lines = String(fg?.text || '').split('\n').map((s) => s.trim()).filter(Boolean)
      if (!lines.length) return false
      /* السطر الأول عنوان نافذة OpenCode دائمًا إن كانت أمامية — حارس سلبي ضد محتوى المحادثة */
      if (/opencode/i.test(lines[0])) return false
      return /google chrome/i.test(lines.slice(0, 4).join(' '))
    } catch { return false }
  }
  /* نقرة فأرة مرئية على شريط تبويبات كروم (يمين الشريط) لإحضارها للمقدمة قسرًا حين تخون التركيزات البرمجية */
  const clickChromeTabStrip = async () => {
    try {
      const wl = await pcDo({ op: 'window.list' })
      const cw = (wl.windows || []).find((w) => /chrome/i.test(w.title || '')) || (wl.windows || []).find((w) => /chrome/i.test(w.app || ''))
      if (cw && Number(cw.w) > 0) {
        await glideClick(Math.round(Number(cw.x) + Number(cw.w) - 170), Math.round(Number(cw.y) + 14))
        await waitMs(800)
        return true
      }
    } catch { /* تجاهل */ }
    return false
  }
  /* أيقونة كروم في شريط المهام بالبكسلات (أحمر+أصفر+أخضر متقاربة): نقرها يعبر أسطح المكتب الافتراضية */
  const findChromeTaskbarIcon = async (dataUrl) => {
    try {
      const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = dataUrl })
      const w = img.naturalWidth
      const h = img.naturalHeight
      if (!w || !h) return null
      const cv = document.createElement('canvas')
      cv.width = w
      cv.height = h
      const cx = cv.getContext('2d', { willReadFrequently: true })
      cx.drawImage(img, 0, 0)
      const px = cx.getImageData(0, 0, w, h).data
      const y0 = h - 48
      const y1 = h - 4
      for (let x = 200; x < w - 200; x += 3) {
        let red = 0, yel = 0, grn = 0
        for (let y = y0; y < y1; y += 3) {
          for (let dx = -14; dx <= 14; dx += 3) {
            const i = (y * w + (x + dx)) * 4
            const r = px[i], g = px[i + 1], b = px[i + 2]
            if (r > 170 && g < 120 && b < 120) red++
            else if (r > 190 && g > 150 && b < 110) yel++
            else if (g > 140 && r < 140 && b < 140) grn++
          }
        }
        if (red >= 3 && yel >= 2 && grn >= 2) return { x, y: Math.round((y0 + y1) / 2) }
      }
      return null
    } catch { return null }
  }
  const clickChromeTaskbarIcon = async () => {
    try {
      const s = await pcDo({ op: 'shot.capture' })
      if (!s?.dataUrl) return false
      const pt = await findChromeTaskbarIcon(s.dataUrl)
      if (!pt) return false
      await glideClick(pt.x, pt.y)
      await waitMs(1200)
      return true
    } catch { return false }
  }
  const ensureChromeForeground = async () => {
    if (await chromeHeadIsFront()) return true
    /* 0) نقرة أيقونة شريط المهام: الطريقة الوحيدة الموثوقة عبر أسطح المكتب الافتراضية (مثبتة عمليًا) */
    await clickChromeTaskbarIcon()
    if (await chromeHeadIsFront()) return true
    /* 1) تركيز برمجي بالعنوان الكامل + تكبير */
    try {
      const wl = await pcDo({ op: 'window.list' })
      const cw = (wl.windows || []).find((w) => /chrome/i.test(w.title || '')) || (wl.windows || []).find((w) => /chrome/i.test(w.app || ''))
      if (cw?.title) {
        await pcDo({ op: 'window.focus', title: cw.title })
        await waitMs(700)
        await pcDo({ op: 'window.state', title: cw.title, action: 'maximize' })
        await waitMs(900)
        if (await chromeHeadIsFront()) return true
      }
    } catch { /* تجاهل */ }
    /* 2) تدوير Alt+Tab الحقيقي (Alt مضغوطة + Tab×k) مع تحقق بعد كل خطوة حتى الاستقرار على كروم */
    for (let k = 1; k <= 5; k++) {
      try {
        const ps = "Add-Type -Namespace A -Name K -MemberDefinition '[DllImport(\"user32.dll\")] public static extern void keybd_event(byte b, byte s, uint f, UIntPtr e);'; [A.K]::keybd_event(18,0,0,[System.UIntPtr]::Zero); Start-Sleep -Milliseconds 150; for ($i=0; $i -lt " + k + "; $i++) { [A.K]::keybd_event(9,0,0,[System.UIntPtr]::Zero); Start-Sleep -Milliseconds 40; [A.K]::keybd_event(9,0,2,[System.UIntPtr]::Zero); Start-Sleep -Milliseconds 180 }; [A.K]::keybd_event(18,0,2,[System.UIntPtr]::Zero)"
        await pcExec(ps, undefined, { shell: 'powershell.exe' })
      } catch { /* تجاهل */ }
      await waitMs(800)
      if (await chromeHeadIsFront()) return true
    }
    /* 3) نقرة شريط التبويبات كملاذ أخير */
    await clickChromeTabStrip()
    return chromeHeadIsFront()
  }

  /* تنقّل كروم البشري بالفأرة فقط مع تحقق وإعادة محاولة:
     تركيز + تكبير ← تحقق من المقدمة بعنوان النافذة ← Ctrl+L ← كتابة ← Enter ← تحقق من العنوان الجديد */
  const navigateChromeByMouse = async (url, verifyRe = null, loadWaitMs = 7000) => {
    const findChrome = async () => {
      try {
        const wl = await pcDo({ op: 'window.list' })
        return (wl.windows || []).find((w) => /chrome/i.test(w.title || '')) || (wl.windows || []).find((w) => /chrome/i.test(w.app || '')) || null
      } catch { return null }
    }
    const focusChrome = async () => {
      const cw = await findChrome()
      if (!cw?.title) return false
      await pcDo({ op: 'window.focus', title: cw.title })
      await waitMs(600)
      await pcDo({ op: 'window.state', title: cw.title, action: 'maximize' })
      await waitMs(1000)
      return true
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      await focusChrome()
      if (!(await chromeHeadIsFront())) {
        await ensureChromeForeground()
        await focusChrome()
      }
      await pcDo({ op: 'key.press', keys: 'ctrl+l' })
      await waitMs(450)
      const typedRes = await pcDo({ op: 'key.type', text: url })
      if (!typedRes?.typed || typedRes.typed < Math.floor(url.length * 0.5)) {
        await waitMs(350)
        await pcDo({ op: 'key.type', text: url })
      }
      await waitMs(250)
      await pcDo({ op: 'key.press', keys: 'enter' })
      if (!verifyRe) { await waitMs(3500); return true }
      /* استطلاع العنوان حتى يكتمل التحميل (صفحات جوجل الثقيلة تتجاوز 3.5 ثانية) بدل قطع التحميل بإعادة كتابة */
      const deadline = Date.now() + loadWaitMs
      while (Date.now() < deadline) {
        await waitMs(1500)
        const cwNow = await findChrome()
        if (cwNow?.title && verifyRe.test(cwNow.title)) return true
      }
    }
    return false
  }

  const megaMissionFlow = async () => {
    const lines = ['🚀 بدء المهمة العملاقة المتسلسلة بالفأرة والرؤية:']
    const missionLogText = `سجل المهمة العملاقة\nالتاريخ: ${new Date().toLocaleString('ar-EG-u-nu-latn')}\nتم التنفيذ بالفأرة والرؤية من AIOS: يوتيوب، بحث جوجل، إعدادات، خلفية جديدة.\n`
    const snap = async (tag) => {
      try { const r = await pcDo({ op: 'shot.capture' }); if (r?.dataUrl) { setShot(r.dataUrl); lines.push(`📸 ${tag}`) } } catch { /* تجاهل */ }
    }
    const step = async (label, fn) => {
      if (abortRef.current) throw new Error('أوقف المستخدم المهمة العملاقة')
      try {
        const r = await fn()
        lines.push(`✅ ${label}${r ? `: ${r}` : ''}`)
        return r
      } catch (e) {
        lines.push(`⚠️ ${label}: ${e?.message || 'فشل'}`)
        return null
      }
    }
    const findApp = (search) => VISUAL_APPS.find((a) => a.search === search)
    const windowHit = async (words) => {
      try {
        const r = await pcDo({ op: 'window.list' })
        const hit = (r.windows || []).find((w) => words.some((word) => String(w.title || '').toLowerCase().includes(String(word).toLowerCase())))
        return hit?.title || null
      } catch { return null }
    }
    await snap('لقطة البداية')
    await step('فتح يوتيوب بالفأرة', async () => {
      await visualOpenAppFlow(findApp('Chrome'))
      await waitMs(1500)
      await navigateChromeByMouse('https://www.youtube.com', /youtube|يوتيوب/i)
      await waitMs(3200)
      const hit = await windowHit(['youtube', 'يوتيوب'])
      if (!hit) throw new Error('لم تظهر نافذة يوتيوب')
      return hit
    })
    await step('بحث جوجل عن «طاقة»', async () => {
      await pcDo({ op: 'key.press', keys: 'ctrl+l' })
      await waitMs(400)
      await pcDo({ op: 'key.type', text: 'طاقة' })
      await pcDo({ op: 'key.press', keys: 'enter' })
      await waitMs(3800)
      await snap('نتائج بحث جوجل')
      return 'طاقة'
    })
    await step('الخروج من جوجل (إغلاق التبويب)', async () => {
      await pcDo({ op: 'key.press', keys: 'ctrl+w' })
      await waitMs(1000)
      return 'أُغلق تبويب البحث'
    })
    await step('فتح الإعدادات بالفأرة', async () => {
      await visualOpenAppFlow(findApp('Settings'))
      await waitMs(1200)
      const norm = (s) => String(s || '').toLowerCase().replace(/ال(?=\S)/g, '').replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه')
      const r = await pcDo({ op: 'window.list' }).catch(() => null)
      const hit = (r?.windows || []).find((w) => norm(w.title).includes('اعدادات') || String(w.title || '').toLowerCase().includes('settings'))
      if (!hit) throw new Error('لم تظهر نافذة الإعدادات')
      return hit.title
    })
    await step('تطبيق خلفية جديدة (بنفسجي-برتقالي)', async () => {
      const r = await pcExec("Add-Type -AssemblyName System.Drawing; $img = New-Object System.Drawing.Bitmap 1920,1080; $g = [System.Drawing.Graphics]::FromImage($img); $br = New-Object System.Drawing.Drawing2D.LinearGradientBrush([System.Drawing.Point]::new(0,0),[System.Drawing.Point]::new(1920,1080),[System.Drawing.Color]::FromArgb(90,40,160),[System.Drawing.Color]::FromArgb(240,130,40)); $g.FillRectangle($br,0,0,1920,1080); $p = Join-Path ([Environment]::GetFolderPath('Desktop')) 'mega-wallpaper.png'; $img.Save($p,[System.Drawing.Imaging.ImageFormat]::Png); $img.Dispose(); Add-Type -Namespace W -Name U -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool SystemParametersInfo(int a, int b, string c, int d);'; [W.U]::SystemParametersInfo(20,0,$p,3) | Out-Null; $p", undefined, { shell: 'powershell.exe' })
      return String(r.output || '').trim().split(/\r?\n/).pop()
    })
    try { await pcDo({ op: 'key.press', keys: 'win+d' }) } catch { /* ignore */ }
    await waitMs(900)
    await snap('سطح المكتب بالخلفية الجديدة')
    await step('فتح المفكرة وكتابة سجل المهمة', async () => {
      await visualOpenAppFlow(findApp('Notepad'))
      await waitMs(900)
      await newNotepadTab()
      await pcDo({ op: 'key.type', text: missionLogText })
      return 'كُتب السجل في تبويب جديد'
    })
    await step('حفظ سجل المهمة على سطح المكتب', async () => {
      const deskRes = await pcExec("[Environment]::GetFolderPath('Desktop')", undefined, { shell: 'powershell.exe' })
      const desk = String(deskRes.output || '').trim().split(/\r?\n/).pop()
      const target = desk ? `${desk}\\mega-mission.txt` : 'mega-mission.txt'
      const written = await pcFile({ action: 'write', path: target, content: missionLogText })
      if (written?.ok === false) throw new Error(written?.error || 'رفض الجسر الكتابة')
      return target
    })
    await step('فتح الحاسبة وحساب 7×8', async () => {
      await visualOpenAppFlow(findApp('Calculator'))
      await waitMs(2200)
      const wl = await pcDo({ op: 'window.list' })
      const win = (wl.windows || []).find((w) => /calculator|حاسبة/i.test(`${w.title || ''} ${w.app || ''}`))
      if (!win) throw new Error('لم تفتح الحاسبة')
      // تركيز قسري للنافذة ثم إدخال الأرقام بلوحة المفاتيح (أزرار الشجرة لا تُعدَّد دائمًا لنوافذ UWP)
      try { await pcDo({ op: 'window.focus', title: win.title || 'Calculator' }) } catch { /* تجاهل */ }
      await waitMs(500)
      try {
        await pcExec("Add-Type -Namespace W -Name U -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h,int n);'; $ps = Get-Process | Where-Object { $_.MainWindowTitle -like '*Calculator*' -and $_.MainWindowHandle -ne 0 }; foreach ($p in $ps) { [W.U]::ShowWindow($p.MainWindowHandle,9) | Out-Null; if ([W.U]::SetForegroundWindow($p.MainWindowHandle)) { break } }", undefined, { shell: 'powershell.exe' })
      } catch { /* تجاهل — التركيز قد يكون حاصلًا أصلًا */ }
      await waitMs(900)
      for (const k of ['7', '*', '8', 'enter']) {
        await pcDo({ op: 'key.press', keys: k })
        await waitMs(500)
      }
      await snap('الحاسبة بعد 7×8')
      return 'أُدخل 7×8= بلوحة المفاتيح بعد تركيز نافذة الحاسبة (النتيجة في اللقطة)'
    })
    await step('فتح الرسام ورسم خطين متقاطعين بالسحب', async () => {
      await visualOpenAppFlow(findApp('Paint'))
      await waitMs(2600)
      await glideOnly(400, 350, 700)
      await pcDo({ op: 'mouse.drag', x1: 400, y1: 350, x2: 980, y2: 350 })
      await waitMs(500)
      await pcDo({ op: 'mouse.drag', x1: 690, y1: 280, x2: 690, y2: 560 })
      await waitMs(600)
      await snap('رسم الرسام')
      return 'رُسم خطان متقاطعان بالسحب'
    })
    try { await pcDo({ op: 'key.press', keys: 'win+d' }); await waitMs(900); await snap('لقطة ختامية لسطح المكتب') } catch { /* تجاهل */ }
    lines.push('🏁 انتهت المهمة العملاقة المتسلسلة — كل خطوة موثقة أعلاه بلقطاتها')
    return lines.join('\n')
  }

  const googleSearchFlow = async (term) => {
    const lines = []
    lines.push(await visualOpenAppFlow(VISUAL_APPS.find((a) => a.search === 'Chrome')))
    await waitMs(1800)
    const url = /^https?:\/\//i.test(term) ? term : `https://www.google.com/search?q=${encodeURIComponent(term)}`
    /* تنقّل بشري حقيقي: تركيز كروم ← شريط العنوان ← كتابة ← Enter (لا تشغيل نظامي للرابط) */
    const navOk = await navigateChromeByMouse(url, /بحث|google/i)
    lines.push(navOk ? `بُحث في جوجل عن: ${term} — كُتب الرابط في شريط العنوان وتحقّق العنوان` : `بُحث في جوجل عن: ${term} — كُتب الرابط في شريط العنوان لكن العنوان لم يتغير كما هو متوقع (راجع اللقطة)`)
    await waitMs(1800)
    let titleNow = ''
    try {
      const wl = await pcDo({ op: 'window.list' })
      titleNow = (wl.windows || []).find((w) => /chrome/i.test(w.app || '') || /chrome/i.test(w.title || ''))?.title || ''
    } catch { /* تجاهل */ }
    try { const r = await pcDo({ op: 'shot.capture' }); if (r?.dataUrl) { setShot(r.dataUrl); lines.push('📸 نتائج البحث') } } catch { /* تجاهل */ }
    lines.push(titleNow ? `عنوان نافذة كروم الآن: ${titleNow}` : '⚠️ لم أتحقق من عنوان نافذة كروم بعد البحث — راجع اللقطة')
    return lines.join('\n')
  }

  const openUrlFlow = async (url) => {
    const lines = []
    lines.push(await visualOpenAppFlow(VISUAL_APPS.find((a) => a.search === 'Chrome')))
    await waitMs(1800)
    /* فتح الرابط كإنسان: شريط العنوان في كروم المكبّرة والمركّزة، لا تشغيل نظامي */
    await navigateChromeByMouse(url)
    lines.push(`فُتح الرابط بكتابتِه في شريط العنوان: ${url}`)
    await waitMs(3200)
    try { const r = await pcDo({ op: 'shot.capture' }); if (r?.dataUrl) { setShot(r.dataUrl); lines.push('📸 بعد الفتح') } } catch { /* تجاهل */ }
    return lines.join('\n')
  }

  const desktopIconFlow = async ({ name, right }) => {
    await pcDo({ op: 'key.press', keys: 'win+d' })
    await waitMs(1000)
    const treeRes = await pcDo({ op: 'a11y.tree', depth: 7, maxNodes: 400, walker: 'content' })
    const flat = []
    const walk = (n) => { if (!n) return; if (Array.isArray(n.actions) && n.actions.length) flat.push(n); (n.children || []).forEach(walk) }
    walk(treeRes?.tree)
    const norm = (s) => String(s || '').toLowerCase().replace(/ال(?=\S)/g, '').replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه')
    const ALIASES = { 'كروم': ['google chrome', 'chrome'], 'جوجل كروم': ['google chrome', 'chrome'], 'يوتيوب': ['youtube'], 'المفكرة': ['notepad'], 'الحاسبة': ['calculator'], 'الرسام': ['paint'], 'الإعدادات': ['settings'], 'الاعدادات': ['settings'], 'مستكشف الملفات': ['file explorer', 'explorer'], 'سلة المحذوفات': ['recycle bin'] }
    const candidates = [name, ...(ALIASES[name] || []), ...Object.entries(ALIASES).filter(([, v]) => v.includes(norm(name))).map(([k]) => k)]
    const node = flat.find((n) => n.enabled && n.bounds?.width > 0 && candidates.some((c) => norm(n.name).includes(norm(c)) || norm(c).includes(norm(n.name))))
    if (!node) {
      // احتياط: تعداد عناصر سطح المكتب عبر Shell COM ثم نقر موضعها في شبكة الأيقونات
      const enumRes = await pcExec("$s = New-Object -ComObject Shell.Application; $ns = $s.Namespace('shell:Desktop'); $ns.Items() | ForEach-Object { $_.Name }", undefined, { shell: 'powershell.exe' })
      const names = String(enumRes.output || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean)
      const foundIdx = names.findIndex((nm) => candidates.some((c) => norm(nm).includes(norm(c)) || norm(c).includes(norm(nm))))
      if (foundIdx < 0) throw new Error(`لم أجد أيقونة «${name}» على سطح المكتب — الأيقونات المكتشفة: ${names.slice(0, 12).join('، ') || 'لا شيء'}`)
      const scr2 = await pcDo({ op: 'screen.info' }).catch(() => null)
      const w2 = Number(scr2?.screen?.width) || 1920
      const rowsPerCol = 10
      const col = Math.floor(foundIdx / rowsPerCol)
      const row = foundIdx % rowsPerCol
      const cx2 = Math.round(w2 - 55 - col * 100)
      const cy2 = 48 + row * 92
      await glideClick(cx2, cy2, right ? 'right' : 'left', right ? 1 : 2)
      await waitMs(right ? 1000 : 2300)
      try { const r = await pcDo({ op: 'shot.capture' }); if (r?.dataUrl) setShot(r.dataUrl) } catch { /* تجاهل */ }
      return `${right ? 'نُقر بزر أيمن على' : 'فُتح بالفأرة'} أيقونة «${names[foundIdx]}» (ترتيب ${foundIdx + 1} على سطح المكتب) عند (${cx2}, ${cy2}) — تحقق من اللقطة`
    }
    const cx = Math.round(node.bounds.x + node.bounds.width / 2)
    const cy = Math.round(node.bounds.y + node.bounds.height / 2)
    await glideClick(cx, cy, right ? 'right' : 'left', right ? 1 : 2)
    await waitMs(right ? 1000 : 2300)
    try { const r = await pcDo({ op: 'shot.capture' }); if (r?.dataUrl) setShot(r.dataUrl) } catch { /* تجاهل */ }
    return `${right ? 'نُقر بزر أيمن على' : 'فُتح بالفأرة'} أيقونة «${node.name || name}» عند (${cx}, ${cy})${right ? ' — القائمة السياقية ظاهرة في اللقطة' : ''}`
  }

  const windowByNameFlow = async ({ action, title }) => {
    if (action === 'close') {
      await pcDo({ op: 'window.close', title })
      await waitMs(1200)
      const wl = await pcDo({ op: 'window.list' }).catch(() => null)
      const still = (wl?.windows || []).some((w) => String(w.title || '').toLowerCase().includes(title.toLowerCase()))
      return still ? `⚠️ أُرسل إغلاق «${title}» لكن النافذة ما زالت ظاهرة (قد تنتظر تأكيد حفظ)` : `✅ أُغلقت نافذة «${title}»`
    }
    await pcDo({ op: 'window.focus', title })
    await waitMs(1000)
    const tree = await pcDo({ op: 'a11y.tree', depth: 2, maxNodes: 20 }).catch(() => null)
    return `✅ رُكّزت نافذة «${title}»${tree?.window ? ` — الأمامية الآن: ${tree.window}` : ''}`
  }

  const mouseMoveFlow = async (target) => {
    const scr = await pcDo({ op: 'screen.info' })
    const w = Number(scr?.screen?.width) || 1920
    const h = Number(scr?.screen?.height) || 1080
    const x = target.x != null ? target.x : Math.round((target.rel?.[0] ?? 0.5) * w)
    const y = target.y != null ? target.y : Math.round((target.rel?.[1] ?? 0.5) * h)
    await glideOnly(x, y, 1100)
    const after = await pcDo({ op: 'screen.info' }).catch(() => null)
    return `حُرّك المؤشر بانسيابية إلى (${x}, ${y})${target.label ? ` — ${target.label}` : ''} — موضعه الحقيقي الآن: (${after?.screen?.cursor?.x}, ${after?.screen?.cursor?.y})`
  }

  const maximizeWindowFlow = async () => {
    const treeRes = await pcDo({ op: 'a11y.tree', depth: 2, maxNodes: 30 })
    const root = treeRes?.tree
    const scr = await pcDo({ op: 'screen.info' })
    const w = Number(scr?.screen?.width) || 1920
    const b = root?.bounds
    if (!b?.width) throw new Error('تعذّر تحديد حدود النافذة الأمامية')
    const tx = Math.round(b.x + b.width / 2)
    const ty = b.y + 10
    await glideOnly(tx, ty, 600)
    await pcDo({ op: 'mouse.drag', x1: tx, y1: ty, x2: Math.round(w / 2), y2: 2 })
    await waitMs(1200)
    try { const r = await pcDo({ op: 'shot.capture' }); if (r?.dataUrl) setShot(r.dataUrl) } catch { /* تجاهل */ }
    return `سُحبت النافذة «${root.name || 'الأمامية'}» من شريط عنوانها إلى حافة الشاشة فكبّرت (Snap Assist) — تحقق من اللقطة`
  }

  const calcIntentFlow = async ({ a, op, b }) => {
    const lines = []
    lines.push(await visualOpenAppFlow(VISUAL_APPS.find((x) => x.search === 'Calculator')))
    await waitMs(2200)
    try { await pcDo({ op: 'window.focus', title: 'Calculator' }) } catch { /* تجاهل */ }
    await waitMs(500)
    try {
      await pcExec("Add-Type -Namespace W -Name U -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h,int n);'; $ps = Get-Process | Where-Object { $_.MainWindowTitle -like '*Calculator*' -and $_.MainWindowHandle -ne 0 }; foreach ($p in $ps) { [W.U]::ShowWindow($p.MainWindowHandle,9) | Out-Null; if ([W.U]::SetForegroundWindow($p.MainWindowHandle)) { break } }", undefined, { shell: 'powershell.exe' })
    } catch { /* التركيز قد يكون حاصلًا */ }
    await waitMs(900)
    for (const ch of String(a)) { await pcDo({ op: 'key.press', keys: ch }); await waitMs(300) }
    await pcDo({ op: 'key.press', keys: op })
    await waitMs(400)
    for (const ch of String(b)) { await pcDo({ op: 'key.press', keys: ch }); await waitMs(300) }
    await pcDo({ op: 'key.press', keys: 'enter' })
    await waitMs(700)
    try { const r = await pcDo({ op: 'shot.capture' }); if (r?.dataUrl) { setShot(r.dataUrl); lines.push('📸 الحاسبة بعد الحساب') } } catch { /* تجاهل */ }
    lines.push(`حُسب ${a} ${op} ${b} في الحاسبة — النتيجة في اللقطة أعلاه`)
    return lines.join('\n')
  }

  const presetFlow = async (preset) => {
    const lines = []
    const snap = async (tag) => { try { const r = await pcDo({ op: 'shot.capture' }); if (r?.dataUrl) { setShot(r.dataUrl); lines.push(`📸 ${tag}`) } } catch { /* تجاهل */ } }
    if (preset === 'morning') {
      lines.push(await visualOpenAppFlow(VISUAL_APPS.find((a) => a.search === 'Chrome')))
      await waitMs(2000)
      lines.push(await visualOpenAppFlow(VISUAL_APPS.find((a) => a.search === 'Notepad')))
      await waitMs(900)
      await newNotepadTab()
      await pcDo({ op: 'key.type', text: `صباح الخير — ${new Date().toLocaleString('ar-EG-u-nu-latn')}\nأهداف اليوم:\n1) \n2) \n3) \n` })
      lines.push('كُتبت صفحة أهداف اليوم في المفكرة')
      await snap('بداية اليوم')
    } else if (preset === 'focus') {
      const wl = await pcDo({ op: 'window.list' })
      let count = 0
      for (const w of wl.windows || []) {
        if (/chrome|notepad|settings|إعدادات|explorer/i.test(`${w.title || ''} ${w.app || ''}`)) continue
        try { await pcDo({ op: 'window.state', title: w.title || w.app, action: 'minimize' }); count++; await waitMs(250) } catch { /* تجاهل */ }
      }
      lines.push(`صُغّرت ${count} نافذة مشتتة — بقي الأساسي في المقدمة`)
      await snap('وضع التركيز')
    } else if (preset === 'gaming') {
      try { await pcDo({ op: 'key.press', keys: 'mute' }) } catch { /* تجاهل */ }
      lines.push('كُتم الصوت')
      try { await pcDo({ op: 'key.press', keys: 'win+d' }); await waitMs(700); await pcDo({ op: 'key.press', keys: 'win+d' }) } catch { /* تجاهل */ }
      lines.push('نُظّف سطح المكتب مؤقتًا لوضع اللعب')
      await snap('وضع اللعب')
    } else if (preset === 'meeting') {
      lines.push(await visualOpenAppFlow(VISUAL_APPS.find((a) => a.search === 'Chrome')))
      await waitMs(2000)
      lines.push(await visualOpenAppFlow(VISUAL_APPS.find((a) => a.search === 'Notepad')))
      await waitMs(900)
      await newNotepadTab()
      await pcDo({ op: 'key.type', text: 'أجندة الاجتماع:\n1) \n2) \n3) قرارات:\n' })
      lines.push('فُتح المتصفح والمفكرة بأجندة اجتماع جاهزة')
      await snap('تجهيز الاجتماع')
    } else if (preset === 'closeDay') {
      if (!window.confirm('إغلاق اليوم: سيُقفل سطح المكتب الآن. متابعة؟')) throw new Error('أُلغي من المستخدم')
      await pcDo({ op: 'sys.power', action: 'lock' })
      lines.push('قُفل سطح المكتب — نهاية اليوم')
    }
    return lines.join('\n')
  }

  /* لعب لعبة: بحث جوجل أولًا (إن طُلب) ثم لعبة ثعبان جوجل وتحريكها بالأسهم */
  /* كشف أزرار إغلاق الإعلانات (علامة × بيضاء على خلفية داكنة) من بكسلات اللقطة */
  const findAdCloseMarks = async (dataUrl) => {
    try {
      const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = dataUrl })
      const w = img.naturalWidth
      const h = img.naturalHeight
      if (!w || !h) return []
      const cv = document.createElement('canvas')
      cv.width = w
      cv.height = h
      const cx = cv.getContext('2d', { willReadFrequently: true })
      cx.drawImage(img, 0, 0)
      const px = cx.getImageData(0, 0, w, h).data
      const whiteAt = (x, y) => { if (x < 0 || y < 0 || x >= w || y >= h) return false; const i = (y * w + x) * 4; return px[i] > 205 && px[i + 1] > 205 && px[i + 2] > 205 }
      const darkAt = (x, y) => { if (x < 0 || y < 0 || x >= w || y >= h) return false; const i = (y * w + x) * 4; return px[i] + px[i + 1] + px[i + 2] < 320 }
      const candidates = []
      for (let y = Math.floor(h * 0.04); y < Math.floor(h * 0.9); y += 5) {
        for (let x = Math.floor(w * 0.04); x < Math.floor(w * 0.98); x += 5) {
          let hits = 0
          let total = 0
          for (let t = -9; t <= 9; t += 3) {
            total++
            if (whiteAt(x + t, y + t)) hits++
            if (t !== 0) { total++; if (whiteAt(x + t, y - t)) hits++ }
          }
          if (hits / total < 0.62) continue
          const darks = [[13, 0], [-13, 0], [0, 13], [0, -13], [11, 11], [-11, -11]].filter(([dx, dy]) => darkAt(x + dx, y + dy)).length
          if (darks < 2) continue
          candidates.push({ x, y, score: hits / total, right: x > w * 0.6 })
        }
      }
      candidates.sort((a, b) => (Number(b.right) - Number(a.right)) || (b.score - a.score))
      const picked = []
      for (const c of candidates) {
        if (picked.some((p) => Math.abs(p.x - c.x) < 30 && Math.abs(p.y - c.y) < 30)) continue
        picked.push(c)
        if (picked.length >= 4) break
      }
      return picked
    } catch { return [] }
  }
  /* إغلاق الإعلانات الظاهرة (×) بتكرار حتى تختفي أو تنفد المحاولات */
  const dismissAdsFlow = async (maxTries = 6) => {
    let closed = 0
    for (let i = 0; i < maxTries; i++) {
      const shot = await pcDo({ op: 'shot.capture' }).catch(() => null)
      if (!shot?.dataUrl) break
      const marks = await findAdCloseMarks(shot.dataUrl)
      if (!marks.length) break
      await glideClick(marks[0].x, marks[0].y)
      closed++
      await waitMs(1600)
    }
    return closed
  }

  /* تحليل إطار لعبة الجري (Subway Surfers): موضع اللاعب ومساراته والعوائق */
  const analyzeRunnerFrame = async (dataUrl) => {
    try {
      const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = dataUrl })
      const w = img.naturalWidth
      const h = img.naturalHeight
      if (!w || !h) return null
      const cv = document.createElement('canvas')
      cv.width = w
      cv.height = h
      const cx = cv.getContext('2d', { willReadFrequently: true })
      cx.drawImage(img, 0, 0)
      const px = cx.getImageData(0, 0, w, h).data
      const sx = w / 1920
      const sy = h / 1080
      const at = (x, y) => { const i = (Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))) * 4; return [px[i], px[i + 1], px[i + 2]] }
      let wx = 0, wy = 0, wn = 0
      for (let y = Math.round(620 * sy); y < 900 * sy; y += 4) {
        for (let x = Math.round(350 * sx); x < 1570 * sx; x += 4) {
          const [r, g, b] = at(x, y)
          if (r > 215 && g > 215 && b > 205) { wn++; wx += x; wy += y }
        }
      }
      const player = wn >= 25 ? { x: wx / wn, y: wy / wn } : null
      const laneCenter = (lane, y) => 960 * sx + (lane - 1) * (140 * sx + Math.max(0, y - 300 * sy) * 0.62)
      const laneHalfW = (y) => (55 + Math.max(0, y - 320 * sy) * 0.34) * sx
      let pLane = 1
      if (player) {
        let best = Infinity
        for (let L = 0; L < 3; L++) { const d = Math.abs(player.x - laneCenter(L, player.y)); if (d < best) { best = d; pLane = L } }
      }
      const isObstacle = (r, g, b) =>
        (r >= 60 && r <= 145 && g >= 40 && g <= 115 && b >= 120 && b <= 205) ||
        (r > 205 && g > 150 && b < 135) ||
        (r > 170 && g < 105 && b < 105)
      const lanes = []
      for (let L = 0; L < 3; L++) {
        let nearY = null
        let lowBlocked = false
        let highBlocked = false
        for (let y = Math.round(700 * sy); y >= Math.round(360 * sy); y -= Math.max(6, Math.round(14 * sy))) {
          const cxp = laneCenter(L, y)
          const hw = laneHalfW(y)
          let blocked = 0, total = 0
          for (let x = Math.round(cxp - hw); x <= cxp + hw; x += 8) {
            if (player && Math.abs(x - player.x) < 70 * sx && Math.abs(y - player.y) < 90 * sy) continue
            total++
            const [r, g, b] = at(x, y)
            if (isObstacle(r, g, b)) blocked++
          }
          if (total > 0 && blocked / total > 0.3) {
            if (nearY === null) nearY = y
            if (y > 580 * sy) lowBlocked = true
            if (y < 500 * sy) highBlocked = true
          }
        }
        lanes.push({ lane: L, nearY, lowBlocked, highBlocked })
      }
      return { player, pLane, lanes, sy }
    } catch { return null }
  }
  /* معلومات اللعبة وكيف تُلعب قبل البدء (قاعدة معرفة محلية + ويب للباقي) */
  const GAME_KB = {
    subway: {
      name: 'Subway Surfers',
      info: 'لعبة جري لا نهائية (SYBO): تركض على 3 مسارات سكة حديد بين القطارات والحواجز واللافتات، وتجمع العملات وتتجنب الاصطدام.',
      controls: '←/→ تبديل المسار، ↑ قفز فوق الحواجز المنخفضة، ↓ انزلاق تحت اللافتات. الاصطدام بقطار أو حاجز ينهي الجولة.',
    },
    snake: {
      name: 'Snake',
      info: 'ثعبان يطول بأكل التفاح؛ الاصطدام بالجدران أو بالجسم ينهي الجولة.',
      controls: 'الأسهم الأربعة للتوجيه (بلا انعكاس مباشر).',
    },
  }
  const gameBriefing = async (gameKey, displayName) => {
    const kb = GAME_KB[gameKey]
    if (kb) return [`🎮 ${kb.name} — معلومات: ${kb.info}`, `🎮 كيف تُلعب: ${kb.controls}`]
    let extra = ''
    try {
      const r = await webLookup(`${displayName} game how to play controls`)
      const raw = typeof r === 'string' ? r : (r?.text || r?.answer || r?.summary || '')
      extra = String(raw).replace(/\s+/g, ' ').trim().slice(0, 220)
    } catch { /* تجاهل */ }
    return [`🎮 ${displayName}: سأفتحها وألعبها بالفأرة ولوحة المفاتيح${extra ? ` — ${extra}` : ''}`]
  }
  /* ذاكرة التعلم من الأخطاء: أسباب موت مسجلة تُعدّل عتبات رد الفعل في الجولات التالية */
  const LESSONS_KEY = 'aios_game_lessons_v1'
  const loadLessons = () => { try { return JSON.parse(localStorage.getItem(LESSONS_KEY) || '{}') } catch { return {} } }
  const saveLessons = (o) => { try { localStorage.setItem(LESSONS_KEY, JSON.stringify(o)) } catch { /* ignore */ } }
  const runnerParams = (gameKey) => {
    const base = { jumpY: 600, slideY: 500, switchMargin: 0 }
    const causes = (loadLessons()[gameKey] || {}).causes || {}
    if (causes.barrier) base.jumpY = Math.max(440, 600 - causes.barrier * 60)
    if (causes.sign) base.slideY = Math.min(560, 500 + causes.sign * 35)
    if (causes.train) { base.switchMargin = Math.min(200, causes.train * 60); base.jumpY = Math.min(base.jumpY, Math.max(440, 600 - causes.train * 30)) }
    return base
  }
  const recordLesson = (gameKey, cause) => {
    if (!cause || cause === 'timeout' || cause === 'stopped') return null
    const all = loadLessons()
    const cur = all[gameKey] || { deaths: 0, causes: {} }
    cur.deaths = (cur.deaths || 0) + 1
    cur.causes[cause] = (cur.causes[cause] || 0) + 1
    cur.lastCause = cause
    cur.updatedAt = new Date().toISOString()
    all[gameKey] = cur
    saveLessons(all)
    return cur
  }
  /* لعب حي سريع: حلقة إدراك-قرار-فعل داخل عملية PowerShell واحدة (إطارات متتالية ~5-10/ثانية)
     بدل لقطة ثم تفكير ثم ضغطة عبر HTTP. النتيجة وسبب الخسارة تُكتبان في ملف يقرأه التدفق. */
  const runnerFastFlow = async () => {
    const t0 = Date.now()
    const fail = (reason) => ({ seconds: Math.round((Date.now() - t0) / 1000), actions: 0, reason, cause: null, learned: '' })
    const params = runnerParams('subway')
    let tmpDir = ''
    try {
      const tr = await pcExec('[System.IO.Path]::GetTempPath()', undefined, { shell: 'powershell.exe' })
      tmpDir = String(tr.output || '').trim()
    } catch { /* تجاهل */ }
    if (!tmpDir) return fail('تعذر تحديد مجلد مؤقت')
    const stopFile = `${tmpDir}aios_runner_stop.txt`
    const resultFile = `${tmpDir}aios_runner_result.json`
    const scriptFile = `${tmpDir}aios_runner.ps1`
    const psLines = [
      'Add-Type -AssemblyName System.Drawing',
      'Add-Type -AssemblyName System.Windows.Forms',
      "Add-Type -Namespace A -Name K -MemberDefinition '[DllImport(\"user32.dll\")] public static extern void keybd_event(byte b, byte s, uint f, UIntPtr e); [DllImport(\"user32.dll\")] public static extern IntPtr GetForegroundWindow(); [DllImport(\"user32.dll\", CharSet=CharSet.Auto)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder sb, int n);'",
      'try { $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $W = $b.Width; $H = $b.Height } catch { $W = 1920; $H = 1080 }',
      '$sx = $W / 1920.0; $sy = $H / 1080.0',
      '$cx0 = [int](420 * $sx); $cy0 = [int](60 * $sy); $cw = [int](1280 * $sx); $ch2 = [int](960 * $sy)',
      '$bmp = New-Object System.Drawing.Bitmap $cw, $ch2',
      '$g = [System.Drawing.Graphics]::FromImage($bmp)',
      '$bytes = New-Object byte[] (([int]($W * 4) + 128) * $H)',
      `$stopFile = '${stopFile}'`,
      `$resultFile = '${resultFile}'`,
      '$deadline = (Get-Date).AddSeconds(300)',
      `$jumpY0 = ${params.jumpY}; $slideY0 = ${params.slideY}; $switchMargin = ${params.switchMargin}`,
      "$VK = @{ up = 38; down = 40; left = 37; right = 39 }",
      '$actions = 0; $misses = 0; $lastJump = [DateTime]::MinValue; $lastSlide = [DateTime]::MinValue; $cause = \'timeout\'; $lastLow = $false; $lastHigh = $false; $reason = \'timeout\'',
      'function Send-Key($k) { $v = $VK[$k]; [A.K]::keybd_event($v, 0, 0, [System.UIntPtr]::Zero); Start-Sleep -Milliseconds 30; [A.K]::keybd_event($v, 0, 2, [System.UIntPtr]::Zero) }',
      'function Lane-Center($lane, $y) { return 960 * $sx + ($lane - 1) * (140 * $sx + [Math]::Max(0, $y - 300 * $sy) * 0.62) }',
      '$startTime = Get-Date',
      'while ($true) {',
      '  if (Test-Path $stopFile) { $reason = \'stopped\'; break }',
      '  if ((Get-Date) -gt $deadline) { $reason = \'timeout\'; break }',
      "  $fgSb = New-Object System.Text.StringBuilder 256; [A.K]::GetWindowText([A.K]::GetForegroundWindow(), $fgSb, 256) | Out-Null; if ($fgSb.ToString() -notmatch 'Chrome') { Start-Sleep -Milliseconds 300; continue }",
      '  $g.CopyFromScreen($cx0, $cy0, 0, 0, $bmp.Size)',
      '  $rect = New-Object System.Drawing.Rectangle 0, 0, $cw, $ch2',
      '  $data = $bmp.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)',
      '  $stride = $data.Stride; [System.Runtime.InteropServices.Marshal]::Copy($data.Scan0, $bytes, 0, $stride * $ch2); $bmp.UnlockBits($data)',
      '  $wx = 0; $wy = 0; $wn = 0',
      '  for ($y = [int](620 * $sy); $y -lt 900 * $sy; $y += 6) { $ry = $y - $cy0; if ($ry -lt 0 -or $ry -ge $ch2) { continue }; for ($x = [int](350 * $sx); $x -lt 1570 * $sx; $x += 6) { $rx = $x - $cx0; if ($rx -lt 0 -or $rx -ge $cw) { continue }; $i = ($ry * $stride) + ($rx * 4); if ($bytes[$i + 2] -gt 215 -and $bytes[$i + 1] -gt 215 -and $bytes[$i] -gt 205) { $wn++; $wx += $x; $wy += $y } } }',
      '  if ($wn -lt 25) { $misses++; if ($misses -ge 6) { $reason = \'death\'; break }; Start-Sleep -Milliseconds 120; continue }',
      '  $misses = 0; $px = $wx / $wn; $py = $wy / $wn',
      '  $pLane = 1; $bestD = 1e18; for ($L = 0; $L -lt 3; $L++) { $d = [Math]::Abs($px - (Lane-Center $L $py)); if ($d -lt $bestD) { $bestD = $d; $pLane = $L } }',
      '  $lanes = @()',
      '  for ($L = 0; $L -lt 3; $L++) {',
      '    $nearY = -1; $lowB = $false; $highB = $false',
      '    for ($y = [int](760 * $sy); $y -ge 360 * $sy; $y -= [int](14 * $sy)) {',
      '      $cx = Lane-Center $L $y; $hw = (55 + [Math]::Max(0, $y - 320 * $sy) * 0.34) * $sx',
      '      $blocked = 0; $total = 0; $barrier = 0; $ry = $y - $cy0',
      '      for ($x = [int]($cx - $hw); $x -le $cx + $hw; $x += 8) {',
      '        $rx = $x - $cx0',
      '        if ($rx -lt 0 -or $rx -ge $cw -or $ry -lt 0 -or $ry -ge $ch2) { continue }',
      '        if ([Math]::Abs($x - $px) -lt 70 * $sx -and [Math]::Abs($y - $py) -lt 90 * $sy) { continue }',
      '        $total++; $i = ($ry * $stride) + ($rx * 4); $r = $bytes[$i + 2]; $gg = $bytes[$i + 1]; $b = $bytes[$i]',
      '        if ((($r -ge 60) -and ($r -le 145) -and ($gg -ge 40) -and ($gg -le 115) -and ($b -ge 120) -and ($b -le 205)) -or (($r -gt 205) -and ($gg -gt 150) -and ($b -lt 135)) -or (($r -gt 170) -and ($gg -lt 105) -and ($b -lt 105))) { $blocked++; if (($r -gt 170) -and ($gg -lt 105) -and ($b -lt 105)) { $barrier++ } }',
      '      }',
      '      if ($total -gt 0 -and ($blocked / $total) -gt 0.3) { if ($nearY -lt 0) { $nearY = $y }; if ($y -gt 580 * $sy) { $lowB = $true }; if ($y -lt 500 * $sy) { $highB = $true } }',
      '    }',
      '    $lanes += @{ lane = $L; nearY = $nearY; low = $lowB; high = $highB; bar = $barrier }',
      '  }',
      '  $my = $lanes[$pLane]; $lastLow = $my.low; $lastHigh = $my.high; $lastBarrier = $my.bar',
      '  $key = $null',
      '  if ($my.nearY -ge 0) {',
      '    if (($my.nearY -gt $jumpY0 * $sy) -and $my.low -and (((Get-Date) - $lastJump).TotalMilliseconds -gt 650)) { $key = \'up\'; $lastJump = Get-Date }',
      '    elseif ($my.high -and -not $my.low -and ($my.nearY -lt $slideY0 * $sy) -and (((Get-Date) - $lastSlide).TotalMilliseconds -gt 900)) { $key = \'down\'; $lastSlide = Get-Date }',
      '    else {',
      '      $others = $lanes | Where-Object { $_.lane -ne $pLane } | Sort-Object @{ Expression = { if ($_.nearY -lt 0) { 99999 } else { $_.nearY } }; Descending = $true }',
      '      $tgt = $others[0]',
      '      if ($tgt -and (($tgt.nearY -lt 0) -or (($tgt.nearY - $switchMargin * $sy) -lt $my.nearY))) { if ($tgt.lane -gt $pLane) { $key = \'right\' } else { $key = \'left\' } }',
      '      elseif (($my.nearY -gt $jumpY0 * $sy) -and (((Get-Date) - $lastJump).TotalMilliseconds -gt 650)) { $key = \'up\'; $lastJump = Get-Date }',
      '    }',
      '  }',
      '  if ($key) { Send-Key $key; $actions++ }',
      '  Start-Sleep -Milliseconds 25',
      '}',
      "if ($reason -eq 'death') { if ($lastBarrier -gt 4 -and $lastLow) { $cause = 'barrier' } elseif ($lastLow -and -not $lastHigh) { $cause = 'barrier' } elseif ($lastHigh -and -not $lastLow) { $cause = 'sign' } else { $cause = 'train' } }",
      "$res = @{ seconds = [int]((Get-Date) - $startTime).TotalSeconds; actions = $actions; reason = $reason; cause = $cause }",
      '$res | ConvertTo-Json | Set-Content -Path $resultFile -Encoding ASCII',
      'exit',
    ]
    const psScript = psLines.join('\r\n')
    try { await pcFile({ action: 'write', path: scriptFile, content: psScript }) } catch { /* تجاهل */ }
    await pcExec(`Remove-Item -LiteralPath '${stopFile}' -Force -ErrorAction SilentlyContinue; Remove-Item -LiteralPath '${resultFile}' -Force -ErrorAction SilentlyContinue`, undefined, { shell: 'powershell.exe' }).catch(() => {})
    await pcExec(`Start-Process powershell -ArgumentList '-ExecutionPolicy','Bypass','-File','${scriptFile}' -WindowStyle Hidden`, undefined, { shell: 'powershell.exe' })
    const deadline = Date.now() + 6 * 60 * 1000
    let result = null
    while (Date.now() < deadline) {
      if (abortRef.current) {
        try { await pcFile({ action: 'write', path: stopFile, content: 'stop' }) } catch { /* ignore */ }
        await waitMs(1600)
        break
      }
      await waitMs(2500)
      try {
        const rf = await pcFile({ action: 'read', path: resultFile })
        const txt = String(rf?.content || '')
        if (txt.trim()) { result = JSON.parse(txt.replace(/^\uFEFF/, '')); break }
      } catch { /* بعد */ }
    }
    if (!result) {
      try { await pcFile({ action: 'write', path: stopFile, content: 'stop' }) } catch { /* ignore */ }
      return fail('انتهت مهلة انتظار نتيجة اللعب الحي')
    }
    const lesson = recordLesson('subway', result.cause)
    const learned = lesson && result.cause ? ` (درس مسجل ضد «${result.cause}» — عُدّلت العتبات للجولة التالية حتى لا يتكرر الخطأ)` : ''
    return {
      seconds: Number(result.seconds) || 0,
      actions: Number(result.actions) || 0,
      reason: result.reason === 'death' ? 'خسر الجولة' : result.reason === 'stopped' ? 'أوقف المستخدم' : 'انتهت مهلة الجري',
      cause: result.cause || null,
      learned,
    }
  }

  const playGameFlow = async (term, targetApples = 20, game = 'snake') => {
    const lines = []
    if (term) {
      lines.push(await googleSearchFlow(term))
    } else {
      lines.push(await visualOpenAppFlow(VISUAL_APPS.find((a) => a.search === 'Chrome')))
    }
    await waitMs(1500)
    /* فتح اللعبة كإنسان: تركيز كروم ← شريط العنوان ← كتابة الرابط ← Enter */
    if (game === 'subway') {
      const navSub = await navigateChromeByMouse('https://poki.com/en/g/subway-surfers', /subway/i, 11000)
      lines.push(navSub ? 'فُتحت Subway Surfers من بوكي بالفأرة وتحقّق العنوان' : 'كُتب رابط بوكي لكن العنوان لم يصبح Subway كما هو متوقع (راجع اللقطة)')
      for (const bl of await gameBriefing('subway', 'Subway Surfers')) lines.push(bl)
      await waitMs(5000)
      const adsClosedSub = await dismissAdsFlow()
      if (adsClosedSub) lines.push(`أُغلقت ${adsClosedSub} علامة إعلان (×)`)
      await ensureChromeForeground()
      try {
        const scr = await pcDo({ op: 'screen.info' })
        const sw = Number(scr?.screen?.width) || 1920
        const sh = Number(scr?.screen?.height) || 1080
        await glideOnly(Math.round(sw * 0.58), Math.round(sh * 0.444), 300)
        await pcDo({ op: 'mouse.click', x: Math.round(sw * 0.58), y: Math.round(sh * 0.444), button: 'left', count: 1 })
      } catch { /* تجاهل */ }
      lines.push('ضُغط PRESS TO PLAY — بدء الجري بين القطارات')
      await waitMs(2200)
      const res = await runnerFastFlow()
      try { const r = await pcDo({ op: 'shot.capture' }); if (r?.dataUrl) setShot(r.dataUrl) } catch { /* تجاهل */ }
      lines.push(`🚆 نتيجة جري القطارات (حلقة فيديو حية): صمدت ${res.seconds} ثانية بـ${res.actions} حركة (قفز/انزلاق/تبديل مسار) — ${res.reason}${res.learned}`)
      lines.push(res.seconds >= 20 ? '✅ لعب الذكاء فعليًا: جري وتفادٍ بين القطارات' : '⚠️ توقّف الجري مبكرًا — راجع اللقطة النهائية')
      return lines.join('\n')
    }
    const navOk = await navigateChromeByMouse('https://www.google.com/fbx?fbx=snake_arcade', /snake/i, 11000)
    lines.push(navOk ? 'فُتحت لعبة الثعبان (Google Snake) بكتابة رابطها في شريط العنوان وتحقّق العنوان' : 'كُتب رابط اللعبة في شريط العنوان لكن العنوان لم يصبح Snake كما هو متوقع (راجع اللقطة)')
    await waitMs(2500)
    let chromeTitle0 = ''
    try {
      const wl0 = await pcDo({ op: 'window.list' })
      chromeTitle0 = (wl0.windows || []).find((w) => /snake/i.test(w.title || ''))?.title || ''
    } catch { /* تجاهل */ }
    await ensureChromeForeground()
    const adsClosed = await dismissAdsFlow()
    if (adsClosed) lines.push(`أُغلقت ${adsClosed} علامة إعلان (×) قبل بدء اللعب`)
    try { const r = await pcDo({ op: 'shot.capture' }); if (r?.dataUrl) { setShot(r.dataUrl); lines.push('📸 شاشة لعبة الثعبان') } } catch { /* تجاهل */ }
    /* زر «بدء اللعب» يُحدَّد من بكسلات اللقطة نفسها (أزرار جوجل الزرقاء #1a73e8):
       محتوى كروم لا يظهر في شجرة UIA، والإحداثيات الثابتة تخطئ باختلاف موضع النافذة */
    const analyzePlayButton = async (dataUrl) => {
      try {
        const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = dataUrl })
        const w = img.naturalWidth, h = img.naturalHeight
        if (!w || !h) return { clusters: 0, point: null }
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h
        const cx = cv.getContext('2d', { willReadFrequently: true })
        cx.drawImage(img, 0, 0)
        const px = cx.getImageData(0, 0, w, h).data
        /* لون أزرار جوجل الفعلي rgb(17,85,204) — وبطاقة النتيجة السماوية rgb(77,193,249) مستبعدة بشرط r<60 */
        const isBtnBlue = (i) => { const r = px[i], g = px[i + 1], b = px[i + 2]; return r < 60 && g > 60 && g < 150 && b > 180 }
        const step = 3
        const rows = []
        const yStart = Math.floor(h * 0.1), yEnd = Math.floor(h * 0.88)
        for (let y = yStart; y < yEnd; y += step) {
          let minX = Infinity, maxX = -Infinity
          for (let x = 0; x < w; x += step) {
            if (isBtnBlue((y * w + x) * 4)) { if (x < minX) minX = x; if (x > maxX) maxX = x }
          }
          if (maxX - minX >= 90) rows.push({ y, minX, maxX })
        }
        if (!rows.length) return { clusters: 0, point: null }
        const clusters = []
        let cur = [rows[0]]
        for (let k = 1; k < rows.length; k++) {
          if (rows[k].y - cur[cur.length - 1].y <= step * 2) cur.push(rows[k])
          else { clusters.push(cur); cur = [rows[k]] }
        }
        clusters.push(cur)
        const valid = clusters.filter((c) => (c[c.length - 1].y - c[0].y) >= 16)
        if (!valid.length) return { clusters: 0, point: null }
        const top = valid[0]
        const avg = (f) => top.reduce((s, r) => s + f(r), 0) / top.length
        return { clusters: valid.length, point: { x: Math.round((avg((r) => r.minX) + avg((r) => r.maxX)) / 2), y: Math.round((top[0].y + top[top.length - 1].y) / 2) } }
      } catch { return { clusters: 0, point: null } }
    }
    let det = null
    try {
      const s1 = await pcDo({ op: 'shot.capture' })
      if (s1?.dataUrl) { setShot(s1.dataUrl); det = await analyzePlayButton(s1.dataUrl) }
    } catch { /* تجاهل */ }
    if (!det?.point) {
      /* قد تكون نافذة أخرى (تطبيق المنصة مثلًا) في المقدمة فلا تظهر الأزرار: أعد التركيز والتكبير والتقاط */
      try {
        await pcDo({ op: 'window.focus', title: chromeTitle0 || 'Snake' })
        await waitMs(500)
        await pcDo({ op: 'window.state', title: chromeTitle0 || 'Snake', action: 'maximize' })
        await waitMs(1100)
        await ensureChromeForeground()
        const s1b = await pcDo({ op: 'shot.capture' })
        if (s1b?.dataUrl) { setShot(s1b.dataUrl); det = await analyzePlayButton(s1b.dataUrl) }
      } catch { /* تجاهل */ }
    }
    let started = false
    const fgHeadText = async () => {
      try {
        const fg = await pcDo({ op: 'screen.text' })
        return String(fg?.text || '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 2).join(' ')
      } catch { return '' }
    }
    for (let attempt = 0; attempt < 6 && !started; attempt++) {
      /* المقدمة واللقطة طازجة مباشرة قبل النقر: أي تبديل نافذة بين التحليل والنقر يبطل الإحداثية */
      await ensureChromeForeground()
      const sFresh = await pcDo({ op: 'shot.capture' }).catch(() => null)
      if (sFresh?.dataUrl) { setShot(sFresh.dataUrl); det = await analyzePlayButton(sFresh.dataUrl) }
      if (det && det.clusters === 0 && !det.point && (await chromeHeadIsFront())) {
        /* لا أزرار زرقاء: تعمل اللعبة بالفعل فقط إن وُجدت رقعة الشطرنج الخضراء في اللقطة */
        let hasBoard = false
        try {
          const imgB = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = sFresh.dataUrl })
          const bw = imgB.naturalWidth
          const bh = imgB.naturalHeight
          const cvB = document.createElement('canvas')
          cvB.width = bw
          cvB.height = bh
          const cxB = cvB.getContext('2d', { willReadFrequently: true })
          cxB.drawImage(imgB, 0, 0)
          const pxB = cxB.getImageData(0, 0, bw, bh).data
          let greens = 0
          for (let yy = Math.floor(bh * 0.2); yy < Math.floor(bh * 0.9); yy += 6) {
            for (let xx = Math.floor(bw * 0.2); xx < Math.floor(bw * 0.8); xx += 6) {
              const ii = (yy * bw + xx) * 4
              const r = pxB[ii], g = pxB[ii + 1], b = pxB[ii + 2]
              if ((Math.abs(r - 170) <= 16 && Math.abs(g - 215) <= 16 && Math.abs(b - 81) <= 16) || (Math.abs(r - 162) <= 16 && Math.abs(g - 209) <= 16 && Math.abs(b - 73) <= 16)) greens++
            }
          }
          hasBoard = greens > 800
        } catch { /* تجاهل */ }
        if (hasBoard) { started = true; break }
      }
      if (det?.point) {
        /* تحقق قبل الانزلاق وبعده: أي تبديل نافذة في النافذة الزمنية بينهما يبطل النقرة */
        if (!(await chromeHeadIsFront())) { lines.push('تحقق قبل النقر: كروم ليست أمامية — أعيد المحاولة'); continue }
        await glideOnly(det.point.x, det.point.y, 300)
        if (!(await chromeHeadIsFront())) { lines.push('تحقق بعد الانزلاق: كروم ليست أمامية — أعيد المحاولة'); continue }
        await pcDo({ op: 'mouse.click', x: det.point.x, y: det.point.y, button: 'left', count: 1 })
        lines.push(attempt === 0 ? `حُدّد زر «بدء اللعب» الأزرق من اللقطة عند (${det.point.x}, ${det.point.y}) ونُقر بالانزلاق` : 'أُعيد النقر على زر البدء في موضعه المحسوب من اللقطة')
      } else {
        await glideClick(1015, 688)
        lines.push('لم يُعثر على زر أزرق في اللقطة — ضُغط الموضع المعتاد احتياطيًا')
      }
      await waitMs(1500)
      try {
        const s2 = await pcDo({ op: 'shot.capture' })
        if (s2?.dataUrl) {
          det = await analyzePlayButton(s2.dataUrl)
          if (det.clusters > 0) {
            /* قد تكون القائمة في منتصف تلاشٍ بعد بدء اللعبة: أعد اللقطة بعد مهلة قبل الحكم */
            await waitMs(1600)
            const s2b = await pcDo({ op: 'shot.capture' })
            if (s2b?.dataUrl) det = await analyzePlayButton(s2b.dataUrl)
          }
          if (det.clusters === 0) {
            /* اختفاء الأزرار + كروم أمامية موثّقة = اللعبة تعمل (لا نشترط كلمة Snake في نص المقدمة) */
            if (await chromeHeadIsFront()) {
              started = true
            } else {
              await waitMs(800)
              if (await chromeHeadIsFront()) started = true
              else lines.push('تحقق إضافي: نافذة اللعبة ليست أمامية في اللقطة — أعيد التركيز والمحاولة')
            }
          }
        }
      } catch { /* تجاهل */ }
    }
    if (!started) {
      lines.push('⚠️ أزرار قائمة البدء الزرقاء ما زالت ظاهرة في اللقطة — لم تبدأ اللعبة فعليًا (راجع اللقطة)')
      return lines.join('\n')
    }
    /* ===== لعب ذكي كامل: تحليل اللوحة من اللقطة ← مسار BFS آمن ← تنفيذ بدفعات مضبوطة على نبضة اللعبة ← عدّ التفاح ===== */
    const TICK_MS = 135
    const GW = 17
    const GH = 15
    const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }
    const REV = { up: 'down', down: 'up', left: 'right', right: 'left' }
    const analyzeBoard = async (dataUrl, headHint = null) => {
      try {
        const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = dataUrl })
        const nw = img.naturalWidth
        const nh = img.naturalHeight
        if (!nw || !nh) return null
        /* تصغير للنصف: فكّ وتحليل أسرع بكثير = فترة عمياء أقصر أثناء اللعب */
        const w = Math.ceil(nw / 2)
        const h = Math.ceil(nh / 2)
        const cv = document.createElement('canvas')
        cv.width = w
        cv.height = h
        const cx = cv.getContext('2d', { willReadFrequently: true })
        cx.drawImage(img, 0, 0, w, h)
        const px = cx.getImageData(0, 0, w, h).data
        const nearC = (x, y, tr, tg, tb, tol) => { const i = (y * w + x) * 4; return Math.abs(px[i] - tr) <= tol && Math.abs(px[i + 1] - tg) <= tol && Math.abs(px[i + 2] - tb) <= tol }
        let mnX = Infinity, mxX = -1, mnY = Infinity, mxY = -1
        for (let y = Math.floor(h * 0.08); y < Math.floor(h * 0.95); y += 4) {
          for (let x = Math.floor(w * 0.15); x < Math.floor(w * 0.85); x += 4) {
            if (nearC(x, y, 170, 215, 81, 16) || nearC(x, y, 162, 209, 73, 16)) {
              if (x < mnX) mnX = x
              if (x > mxX) mxX = x
              if (y < mnY) mnY = y
              if (y > mxY) mxY = y
            }
          }
        }
        if (mxX - mnX < 300 || mxY - mnY < 250) return null
        const cw = (mxX - mnX) / GW
        const ch = (mxY - mnY) / GH
        const cells = new Uint8Array(GW * GH)
        const whiteVotes = new Int16Array(GW * GH)
        let apple = null
        const sample = (x, y) => { const i = (Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4; return [px[i], px[i + 1], px[i + 2]] }
        for (let gy = 0; gy < GH; gy++) {
          for (let gx = 0; gx < GW; gx++) {
            const cxp = mnX + (gx + 0.5) * cw
            const cyp = mnY + (gy + 0.5) * ch
            let sn = 0, ap = 0, wh = 0
            for (const [ox, oy] of [[-0.28, -0.28], [0, -0.28], [0.28, -0.28], [-0.28, 0], [0, 0], [0.28, 0], [-0.28, 0.28], [0, 0.28], [0.28, 0.28]]) {
              const [r, g, b] = sample(Math.round(cxp + ox * cw), Math.round(cyp + oy * ch))
              if (b > 150 && b > r + 40 && r > 40 && r < 150 && g > 40 && g < 175) sn++
              else if (r > 180 && g < 115 && b < 115) ap++
              if (r > 205 && g > 205 && b > 205) wh++
            }
            const idx = gy * GW + gx
            whiteVotes[idx] = wh
            if (sn >= 3) cells[idx] = 1
            else if (ap >= 3) { cells[idx] = 2; apple = { x: gx, y: gy } }
          }
        }
        const isSnake = (x, y) => x >= 0 && y >= 0 && x < GW && y < GH && cells[y * GW + x] === 1
        const snakeCells = []
        for (let i = 0; i < cells.length; i++) if (cells[i] === 1) snakeCells.push({ x: i % GW, y: Math.floor(i / GW) })
        if (snakeCells.length < 2) return { cells, head: null, apple, len: snakeCells.length, body: [] }
        const endpoints = snakeCells.filter((c) => Object.values(DIRS).filter(([dx, dy]) => isSnake(c.x + dx, c.y + dy)).length === 1)
        let head = endpoints[0] || snakeCells[0]
        if (endpoints.length >= 2) {
          if (headHint) {
            head = endpoints.reduce((best, c) => (Math.abs(c.x - headHint.x) + Math.abs(c.y - headHint.y) < Math.abs(best.x - headHint.x) + Math.abs(best.y - headHint.y) ? c : best), endpoints[0])
          } else {
            /* بداية الجولة: الثعبان يواجه اليمين دائمًا — الرأس أقصى خلية يمينية */
            head = endpoints.reduce((best, c) => (c.x > best.x ? c : best), endpoints[0])
          }
        }
        const body = []
        const seen = new Set()
        let cur = head
        let prevKey = ''
        while (cur && !seen.has(cur.x + ',' + cur.y)) {
          body.push(cur)
          seen.add(cur.x + ',' + cur.y)
          const next = Object.values(DIRS).map(([dx, dy]) => ({ x: cur.x + dx, y: cur.y + dy }))
            .filter((n) => isSnake(n.x, n.y) && (n.x + ',' + n.y) !== prevKey && !seen.has(n.x + ',' + n.y))[0]
          prevKey = cur.x + ',' + cur.y
          cur = next || null
        }
        let dir = 'right'
        if (body.length >= 2) {
          const dx = body[0].x - body[1].x
          const dy = body[0].y - body[1].y
          dir = Object.keys(DIRS).find((k) => DIRS[k][0] === dx && DIRS[k][1] === dy) || 'right'
        }
        return { cells, head: body[0] || head, dir, apple, len: snakeCells.length, body }
      } catch { return null }
    }
    const bfsTo = (bodySet, head, target) => {
      if (!target || !head) return null
      const key = (x, y) => y * GW + x
      const tail = bodySet.tail
      const q = [[head.x, head.y]]
      const from = new Map()
      const dirFrom = new Map()
      from.set(key(head.x, head.y), null)
      while (q.length) {
        const [x, y] = q.shift()
        if (x === target.x && y === target.y) {
          const dirs = []
          let ck = key(x, y)
          while (from.get(ck) !== null && from.get(ck) !== undefined) { dirs.unshift(dirFrom.get(ck)); ck = from.get(ck) }
          return dirs
        }
        for (const [name, [dx, dy]] of Object.entries(DIRS)) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue
          const nk = key(nx, ny)
          if (from.has(nk)) continue
          if (bodySet.set.has(nk) && nk !== tail) continue
          from.set(nk, key(x, y))
          dirFrom.set(nk, name)
          q.push([nx, ny])
        }
      }
      return null
    }
    const simulate = (body, apple, dirs) => {
      const b = body.map((c) => ({ ...c }))
      let dir = null
      for (const d of dirs) {
        const [dx, dy] = DIRS[d]
        const nh = { x: b[0].x + dx, y: b[0].y + dy }
        if (nh.x < 0 || nh.y < 0 || nh.x >= GW || nh.y >= GH) return null
        const ate = apple && nh.x === apple.x && nh.y === apple.y
        const collision = b.some((c, i) => c.x === nh.x && c.y === nh.y && (ate || i < b.length - 1))
        if (collision) return null
        b.unshift(nh)
        if (!ate) b.pop()
        dir = d
      }
      return { body: b, head: b[0], dir }
    }
    const floodFree = (body) => {
      const set = new Set(body.map((c) => c.y * GW + c.x))
      const seen = new Set([body[0].y * GW + body[0].x])
      const q = [body[0]]
      let count = 0
      while (q.length) {
        const c = q.pop()
        for (const [dx, dy] of Object.values(DIRS)) {
          const nx = c.x + dx
          const ny = c.y + dy
          if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue
          const k = ny * GW + nx
          if (seen.has(k) || set.has(k)) continue
          seen.add(k)
          count++
          q.push({ x: nx, y: ny })
        }
      }
      return count
    }
    const runwayCells = (body, dir) => {
      if (!dir || !body.length) return 0
      const [dx, dy] = DIRS[dir]
      const set = new Set(body.map((c) => c.y * GW + c.x))
      let { x, y } = body[0]
      let n = 0
      for (let k = 0; k < 12; k++) {
        x += dx
        y += dy
        if (x < 0 || y < 0 || x >= GW || y >= GH || set.has(y * GW + x)) break
        n++
      }
      return n
    }
    const greedySurvivalStep = (body, dirNow, apple) => {
      let bestName = null
      let bestSim = null
      let bestScore = -Infinity
      for (const name of Object.keys(DIRS)) {
        if (name === REV[dirNow]) continue
        const sim = simulate(body, apple, [name])
        if (!sim) continue
        let score = floodFree(sim.body) * 10 + runwayCells(sim.body, sim.dir) * 300
        if (sim.head.x === 0 || sim.head.y === 0 || sim.head.x === GW - 1 || sim.head.y === GH - 1) score -= 5000
        if (score > bestScore) { bestScore = score; bestName = name; bestSim = sim }
      }
      return bestName ? { dir: bestName, sim: bestSim } : null
    }
    /* خطة_segment كاملة: مسار تفاحة آمن + إطالة بقاء حتى ممر مباشرة آمن ≥8 خلايا
       (يغطي زمن اللقطة والتحليل وإطلاق الدفعة التالية ~0.7 ثانية ≈ 5 خلايا) */
    const planSegment = (board) => {
      const dirs = []
      let sim = { body: board.body, dir: board.dir }
      const bodySet = {
        set: new Set(board.body.map((c) => c.y * GW + c.x)),
        tail: board.body.length ? board.body[board.body.length - 1].y * GW + board.body[board.body.length - 1].x : -1,
      }
      /* هامش أمان: الحلقة الحدّية محظورة في المسار (عدا خلية التفاحة) لامتصاص انحراف نبضة واحدة عند المناورات */
      const pathSet = new Set(bodySet.set)
      if (board.apple) {
        const ak = board.apple.y * GW + board.apple.x
        for (let x = 0; x < GW; x++) { if (x !== board.apple.x) { pathSet.add(x); pathSet.add((GH - 1) * GW + x) } }
        for (let y = 0; y < GH; y++) { if (y !== board.apple.y) { pathSet.add(y * GW); pathSet.add(y * GW + GW - 1) } }
        pathSet.delete(ak)
      }
      const path = board.apple ? bfsTo({ set: pathSet, tail: bodySet.tail }, board.head, board.apple) : null
      if (path && path.length) {
        const simFull = simulate(board.body, board.apple, path)
        if (simFull && floodFree(simFull.body) >= Math.max(36, board.len + 12)) {
          dirs.push(...path)
          sim = simFull
        }
      }
      let guard = 0
      while ((dirs.length < 10 || runwayCells(sim.body, sim.dir) < 8) && dirs.length < 20 && guard++ < 60) {
        const step = greedySurvivalStep(sim.body, sim.dir, board.apple)
        if (!step) break
        dirs.push(step.dir)
        sim = step.sim
      }
      return dirs.length ? dirs : null
    }
    const burstDirs = async (dirs) => {
      if (!dirs.length) return
      const VK = { up: 38, down: 40, left: 37, right: 39 }
      const seq = dirs.map((d) => VK[d]).join(',')
      /* تعويض زمن حلقة PowerShell (~16ms/مفتاح مقاس عمليًا) ليطابق تباعد النبضة 135ms بدقة */
      const rest = Math.max(60, TICK_MS - 41)
      const ps = "Add-Type -Namespace A -Name K -MemberDefinition '[DllImport(\"user32.dll\")] public static extern void keybd_event(byte b, byte s, uint f, UIntPtr e);'; foreach ($v in @(" + seq + ")) { [A.K]::keybd_event($v, 0, 0, [System.UIntPtr]::Zero); Start-Sleep -Milliseconds 25; [A.K]::keybd_event($v, 0, 2, [System.UIntPtr]::Zero); Start-Sleep -Milliseconds " + rest + " }"
      await pcExec(ps, undefined, { shell: 'powershell.exe' })
    }
    const smartPlay = async () => {
      let eatenRun = 0
      let best = 0
      let restarts = 0
      let prevLen = -1
      let lastHead = null
      let runIter = 0
      let noBoardStreak = 0
      let recoveries = 0
      let reason = 'انتهت مهلة اللعب'
      const deadline = Date.now() + 12 * 60 * 1000
      for (let iter = 0; iter < 600 && Date.now() < deadline; iter++) {
        if (abortRef.current) { reason = 'أوقف المستخدم اللعب'; break }
        const shot = await pcDo({ op: 'shot.capture' }).catch(() => null)
        if (!shot?.dataUrl) { await waitMs(600); continue }
        /* لا setShot هنا: إعادة عرض صورة ضخمة كل تكرار تُبطئ الحلقة وتطيل الفترة العمياء */
        let board = await analyzeBoard(shot.dataUrl, lastHead)
        if (!board) {
          await ensureChromeForeground()
          const shot2 = await pcDo({ op: 'shot.capture' }).catch(() => null)
          if (shot2?.dataUrl) board = await analyzeBoard(shot2.dataUrl, lastHead)
        }
        if (!board || !board.head || board.len > 34) {
          /* شريط رسم القائمة (طول وهمي >34) أثناء تلاشيها: انتظر اكتمال الانتقال دون استهلاك محاولات */
          if (board && board.len > 34) { await waitMs(1200); continue }
          noBoardStreak++
          /* لا رأس ثعبان صالح: إما ماتت (لوحة انتهاء بأزرار زرقاء) أو لقطة قائمة (جسم وهمي طويل) أو نافذة أخرى */
          const detMenu = await analyzePlayButton(shot.dataUrl).catch(() => null)
          if (detMenu?.clusters > 0 && detMenu?.point) {
            if (!(await chromeHeadIsFront())) { await ensureChromeForeground(); continue }
            if (restarts >= 8) { reason = 'ماتت الثعبان مرات متكررة قبل الهدف'; break }
            lines.push(`💀 انتهت الجولة عند ${eatenRun} تفاحة — إعادة البدء (${restarts + 1}/8)`)
            if (eatenRun > best) best = eatenRun
            restarts++
            eatenRun = 0
            prevLen = -1
            lastHead = null
            runIter = 0
            await glideOnly(detMenu.point.x, detMenu.point.y, 300)
            if (!(await chromeHeadIsFront())) { await ensureChromeForeground(); continue }
            await pcDo({ op: 'mouse.click', x: detMenu.point.x, y: detMenu.point.y, button: 'left', count: 1 })
            await waitMs(1600)
            continue
          }
          if (noBoardStreak >= 3 && recoveries < 4) {
            /* لقطات بلا لوحة مرارًا (صفحة أخرى مثلًا): أعد تحميل اللعبة بدل الدوران حتى المهلة */
            recoveries++
            noBoardStreak = 0
            lines.push(`🔄 لا لوحة لعب في اللقطات — إعادة تحميل صفحة اللعبة (${recoveries}/4)`)
            await navigateChromeByMouse('https://www.google.com/fbx?fbx=snake_arcade', /snake/i, 11000)
            await waitMs(2000)
            lastHead = null
            prevLen = -1
            continue
          }
          await waitMs(800)
          continue
        }
        noBoardStreak = 0
        lastHead = board.head
        if (prevLen > 0 && board.len > prevLen) {
          eatenRun += board.len - prevLen
          if (eatenRun > best) best = eatenRun
          lines.push(`🍎 التفاحة رقم ${eatenRun} في هذه الجولة (طول الثعبان ${board.len})`)
          if (eatenRun >= targetApples) { reason = 'تحقق الهدف'; break }
        }
        prevLen = board.len
        const bodySet = {
          set: new Set(board.body.map((c) => c.y * GW + c.x)),
          tail: board.body.length ? board.body[board.body.length - 1].y * GW + board.body[board.body.length - 1].x : -1,
        }
        const execDirs = planSegment(board)
        if (!execDirs) { reason = 'لا حركة آمنة متاحة (محاصرة)'; break }
        if (runIter < 3) lines.push(`🎯 جولة${restarts + 1} خطوة${runIter}: رأس (${board.head.x},${board.head.y}) ${board.dir} تفاحة ${board.apple ? `(${board.apple.x},${board.apple.y})` : '-'} طول ${board.len} جسم ${board.body.length} خطة ${execDirs.length} خطوة`)
        runIter++
        await burstDirs(execDirs)
      }
      if (eatenRun > best) best = eatenRun
      return { eaten: eatenRun, best, restarts, reason }
    }
    for (const bl of await gameBriefing('snake', 'Snake')) lines.push(bl)
    try {
      const res = await smartPlay()
      try { const r = await pcDo({ op: 'shot.capture' }); if (r?.dataUrl) setShot(r.dataUrl) } catch { /* تجاهل */ }
      lines.push(`🍎 نتيجة اللعب الذكي: أفضل جولة ${res.best} تفاحة من هدف ${targetApples} بعد ${res.restarts} إعادة بدء — ${res.reason}`)
      lines.push(res.best >= targetApples ? `✅ تحقّق الهدف: أكلت الثعبان ${res.best} تفاحة` : `⚠️ لم يتحقق هدف ${targetApples} بعد (الأفضل ${res.best}) — راجع اللقطة أعلاه`)
    } catch (e) {
      lines.push(`⚠️ توقّف اللعب الذكي: ${e?.message || 'خطأ غير معروف'}`)
    }
    return lines.join('\n')
  }

  const executePlan = async () => {
    if (!plan) return
    if (!online) { pushToast('اربط الكمبيوتر أولاً ثم نفّذ الخطة', 'warn'); return }
    setRunning(true)
    abortRef.current = false
    if (planCapture || conversationOnly) setShot('')
    recordActivity({ title: 'بدء خطة تحكم بالكمبيوتر', area: 'الكمبيوتر', status: 'info', detail: `${plan.ops.length} خطوة بعد الموافقة` })
    const results = []
    let failed = false
    for (let index = 0; index < plan.ops.length; index += 1) {
      const op = plan.ops[index]
      if (abortRef.current) break
      // لا توجد إعدادات لتجاوز الموافقة: كل عملية تحتاج موافقة مستقلة.
      // eslint-disable-next-line no-await-in-loop
      const approved = await new Promise((resolve) => {
        approvalResolverRef.current = resolve
        setApprovalRequest({ op, index, total: plan.ops.length })
      })
      if (!approved) break
      // eslint-disable-next-line no-await-in-loop
      const res = await executeOperation(op)
      if (!res) { failed = true; results.push(`${describeOperation(op)}: لم تكتمل؛ أوقفت بقية الخطة.`); break }
      results.push(`${describeOperation(op)}: ${describeResult(op, res)}`)
      if (res.__failed) { failed = true; break }
      if (op.wait) {
        // eslint-disable-next-line no-await-in-loop
        await new Promise((r) => setTimeout(r, Math.min(5000, Number(op.wait) || 0)))
      }
      if ((conversationOnly || planCapture) && info?.caps?.screenshot) {
        if (op.op === 'shot.capture' && res.dataUrl) {
          results[results.length - 1] += conversationOnly ? ' لقطة التحقق محلية وتظهر في المحادثة.' : ' معاينة الشاشة محدثة في تبويب «الشاشة».'
        } else if (op.op === 'shot.capture') {
          const reason = res?.note || 'لم يُرجع الجسر صورة قابلة للعرض'
          results[results.length - 1] += ` تعذّرت لقطة التحقق: ${reason}. أوقفت بقية الخطة.`
          note('لقطة تحقق بعد الخطوة', false, reason.slice(0, 60))
          failed = true
          break
        } else {
          try {
            // لقطة محلية من الجسر بعد الخطوة؛ لا تُرسل إلى خدمة سحابية.
            // eslint-disable-next-line no-await-in-loop
            const capture = await pcDo({ op: 'shot.capture' })
            if (capture?.dataUrl) {
              setShot(capture.dataUrl)
              results[results.length - 1] += conversationOnly ? ' التُقطت لقطة تحقق محلية وتظهر في المحادثة.' : ' التُقطت معاينة محلية للتحقق؛ افتح تبويب «الشاشة».'
              note('لقطة تحقق بعد الخطوة', true, 'معاينة محلية متاحة في تبويب الشاشة')
            } else {
              const reason = capture?.note || 'لم يُرجع الجسر صورة قابلة للعرض'
              results[results.length - 1] += ` تعذّرت المعاينة: ${reason}. أوقفت بقية الخطة.`
              note('لقطة تحقق بعد الخطوة', false, reason.slice(0, 60))
              failed = true
              break
            }
          } catch (err) {
            const reason = err?.message || 'تعذّر التقاط الشاشة'
            results[results.length - 1] += ` تعذّرت المعاينة: ${reason}. أوقفت بقية الخطة.`
            note('لقطة تحقق بعد الخطوة', false, reason.slice(0, 60))
            failed = true
            break
          }
        }
      } else if (conversationOnly) {
        results[results.length - 1] += ' تعذّر التحقق بلقطة محلية: الجسر لا يعلن دعم التقاط الشاشة. أوقفت بقية الخطة.'
        failed = true
        break
      }
      // eslint-disable-next-line no-await-in-loop
      await new Promise((r) => setTimeout(r, 220))
    }
    if (!failed && !abortRef.current && results.length && plan?.ops?.length) {
      try {
        const macros = JSON.parse(localStorage.getItem('aios_deck_macros') || '[]')
        macros.unshift({ id: `macro_${Date.now()}`, name: String(plan.title || 'ماكرو مسجل').slice(0, 80), at: new Date().toISOString(), ops: plan.ops })
        localStorage.setItem('aios_deck_macros', JSON.stringify(macros.slice(0, 20)))
        window.dispatchEvent(new Event('aios-macros-changed'))
      } catch { /* التسجيل اختياري */ }
    }
    setRunning(false)
    setApprovalRequest(null)
    setPlan(null)
    const status = abortRef.current ? 'أوقفت تنفيذ الخطة بناءً على طلبك.' : failed ? 'توقفت الخطة عند أول خطوة لم تكتمل؛ لم تُنفّذ الخطوات المتبقية.' : `اكتمل تنفيذ ${results.length} خطوة.`
    recordActivity({ title: abortRef.current ? 'إيقاف خطة الكمبيوتر' : failed ? 'توقفت خطة الكمبيوتر بسبب خطأ' : 'اكتمال خطة الكمبيوتر', area: 'الكمبيوتر', status: abortRef.current ? 'info' : failed ? 'error' : 'success', detail: `${results.length} خطوة مكتملة` })
    setMessages((prev) => [...prev, { id: `m_${Date.now()}_a`, role: 'assistant', text: [status, ...results].join('\n\n') }])
    pushToast(abortRef.current ? 'أُوقفت المهمة' : failed ? 'توقفت الخطة بسبب تعذّر خطوة' : 'اكتملت الخطة', abortRef.current || failed ? 'warn' : 'ok')
  }

  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [messages, plan, planBusy, running])

  return (
    <section className="relative mb-5 flex min-h-[min(78svh,900px)] flex-col overflow-hidden rounded-[26px] border border-black/[0.08] bg-[#ffffff] text-slate-900 shadow-[0_24px_70px_rgba(0,0,0,0.3)] sm:rounded-[30px]">
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -right-24 -top-36 h-80 w-80 rounded-full bg-indigo-500/[0.10] blur-3xl" />
        <div className="absolute -bottom-40 left-1/3 h-72 w-72 rounded-full bg-cyan-500/[0.06] blur-3xl" />
      </div>
      <div className="relative z-10 flex items-center gap-3 border-b border-black/[0.08] bg-[#ffffff]/80 px-4 py-4 backdrop-blur-xl sm:px-6">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-indigo-300/15 bg-indigo-400/10 text-indigo-700 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
          <Icon name="Monitor" size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold tracking-tight text-slate-900">مساعد الكمبيوتر</p>
          <p className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
            <span className={`h-1.5 w-1.5 rounded-full ${online ? 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.7)]' : 'bg-slate-500'}`} />
            {online ? 'جاهز للاتصال بجهازك' : 'اربط الكمبيوتر لبدء التحكم'}
          </p>
        </div>
        <button type="button" onClick={() => onConnect?.()} className={`inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl border px-3.5 text-[11.5px] font-semibold transition ${online ? 'border-black/10 bg-black/[0.05] text-slate-800 hover:bg-black/[0.05]' : 'border-indigo-300/25 bg-indigo-500/15 text-indigo-700 hover:bg-indigo-500/25'}`}>
          <Icon name="Link2" size={15} /> {online ? 'إعداد الاتصال' : 'ربط الكمبيوتر'}
        </button>
      </div>

      {conversationOnly && info?.caps?.accessibility && (
        <label className="relative z-10 flex cursor-pointer items-start gap-2 border-b border-black/[0.08] bg-white/[0.015] px-4 py-2 text-[10px] leading-5 text-slate-500 sm:px-6">
          <input type="checkbox" checked={allowAccessibilityRead} onChange={(event) => setAllowAccessibilityRead(event.target.checked)} disabled={planBusy || running || !!plan} className="mt-1 shrink-0 accent-indigo-400" />
          <span>اسمح لهذه الخطة بقراءة أسماء النوافذ وعناصر التحكم فقط قبل التخطيط. لا تُقرأ قيم الحقول أو كلمات المرور؛ وقد تُرسل الأسماء إلى مزوّد النموذج السحابي. لقطات التحقق بعد موافقتك على كل خطوة تبقى محلية ولا تُرسل.</span>
        </label>
      )}

      {!conversationOnly && <div role="tablist" aria-label="أدوات التحكم بالكمبيوتر" className="relative z-10 flex shrink-0 gap-1 overflow-x-auto border-b border-black/[0.08] px-2 py-2 scroll-thin sm:px-4">
        {visibleTabs.map((item) => (
          <button
            key={item.id}
            id={`deck-tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            aria-controls={`deck-panel-${item.id}`}
            tabIndex={tab === item.id ? 0 : -1}
            onKeyDown={(event) => {
              const index = visibleTabs.findIndex((candidate) => candidate.id === item.id)
              const rtl = getComputedStyle(event.currentTarget.parentElement).direction === 'rtl'
              const forwardKey = rtl ? 'ArrowLeft' : 'ArrowRight'
              let nextIndex = null
              if (event.key === forwardKey) nextIndex = (index + 1) % visibleTabs.length
              else if (event.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) nextIndex = (index - 1 + visibleTabs.length) % visibleTabs.length
              else if (event.key === 'Home') nextIndex = 0
              else if (event.key === 'End') nextIndex = visibleTabs.length - 1
              if (nextIndex !== null && visibleTabs[nextIndex]) {
                event.preventDefault()
                const nextTab = visibleTabs[nextIndex]
                setTab(nextTab.id)
                document.getElementById(`deck-tab-${nextTab.id}`)?.focus()
              }
            }}
            onClick={() => setTab(item.id)}
            className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border px-3 text-[10.5px] font-semibold transition ${tab === item.id ? 'border-indigo-300/25 bg-indigo-400/10 text-indigo-700' : 'border-transparent text-slate-500 hover:border-black/[0.08] hover:bg-white/[0.035] hover:text-slate-800'}`}
          >
            <Icon name={item.icon} size={12} /> {item.label}
          </button>
        ))}
      </div>}

      <div className={`relative z-10 flex flex-1 min-h-0 flex-col ${tab === 'tasks' ? '' : 'overflow-y-auto p-3 sm:p-4'}`}>
        {tab === 'mouse' && (
          <div id="deck-panel-mouse" role="tabpanel" tabIndex={0} aria-labelledby="deck-tab-mouse" aria-label="الفأرة" className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-2">
              <p className="section-label">الإحداثيات</p>
              <div className="flex gap-1.5">
                <input value={px} onChange={(e) => setPx(e.target.value)} dir="ltr" className="field rounded-lg px-2 py-1.5 text-[11px] w-full text-center ltr" placeholder="X" />
                <input value={py} onChange={(e) => setPy(e.target.value)} dir="ltr" className="field rounded-lg px-2 py-1.5 text-[11px] w-full text-center ltr" placeholder="Y" />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button onClick={doMove} disabled={!!busy} className="btn-ghost text-[10.5px] py-1.5 rounded-lg">تحريك المؤشر</button>
                <button onClick={() => doClick('left')} disabled={!!busy} className="btn-primary text-slate-900 text-[10.5px] py-1.5 rounded-lg font-semibold">نقر يسار</button>
                <button onClick={() => doClick('right')} disabled={!!busy} className="btn-ghost text-[10.5px] py-1.5 rounded-lg">نقر يمين</button>
                <button onClick={() => doClick('left', 2)} disabled={!!busy} className="btn-ghost text-[10.5px] py-1.5 rounded-lg">نقر مزدوج</button>
              </div>
              <div className="flex items-center gap-1.5">
                <button onClick={() => doScroll(1)} disabled={!!busy} className="flex-1 btn-ghost text-[10.5px] py-1.5 rounded-lg flex items-center justify-center gap-1"><Icon name="ArrowLeft" size={11} className="rotate-90" /> أعلى</button>
                <input value={scroll} onChange={(e) => setScroll(e.target.value)} dir="ltr" className="field rounded-lg px-1 py-1.5 text-[11px] w-12 text-center ltr" />
                <button onClick={() => doScroll(-1)} disabled={!!busy} className="flex-1 btn-ghost text-[10.5px] py-1.5 rounded-lg flex items-center justify-center gap-1"><Icon name="ArrowRight" size={11} className="rotate-90" /> أسفل</button>
              </div>
            </div>

            <div className="space-y-2">
              <p className="section-label">سحب وإفلات</p>
              <div className="grid grid-cols-2 gap-1.5">
                {['x1', 'y1', 'x2', 'y2'].map((k) => (
                  <input key={k} value={drag[k]} onChange={(e) => setDrag((d) => ({ ...d, [k]: e.target.value }))} dir="ltr" className="field rounded-lg px-2 py-1.5 text-[11px] text-center ltr" placeholder={k.toUpperCase()} />
                ))}
              </div>
              <button onClick={doDrag} disabled={!!busy} className="w-full btn-ghost text-[10.5px] py-1.5 rounded-lg">تنفيذ السحب</button>
              <button onClick={doScreen} disabled={!!busy} className="w-full btn-ghost text-[10.5px] py-1.5 rounded-lg flex items-center justify-center gap-1">
                <Icon name="Radar" size={11} /> أبعاد الشاشة وموضع المؤشر
              </button>
              {screen && (
                <p className="text-[10px] text-slate-500 text-center" dir="ltr">
                  {screen.width}×{screen.height} · cursor {screen.cursor?.x},{screen.cursor?.y}
                </p>
              )}
            </div>
          </div>
        )}

        {tab === 'keys' && (
          <div id="deck-panel-keys" role="tabpanel" tabIndex={0} aria-labelledby="deck-tab-keys" aria-label="الكتابة والاختصارات" className="space-y-2.5">
            <p className="section-label">اكتب في النافذة النشطة على جهازك</p>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={3}
              placeholder="النص المراد كتابته — يدعم العربية بكل دقة"
              className="field rounded-xl w-full px-2.5 py-2 text-[11.5px] text-slate-900 outline-none resize-y scroll-thin"
            />
            <div className="flex gap-1.5">
              <button onClick={doType} disabled={!!busy} className="flex-1 btn-primary text-slate-900 text-[11px] py-2 rounded-lg font-semibold flex items-center justify-center gap-1.5">
                {busy === 'type' ? <Icon name="Loader2" size={12} className="animate-spin" /> : <Icon name="Type" size={12} />} اكتب الآن
              </button>
              <button onClick={() => { setText(''); }} className="px-3 btn-ghost text-[10.5px] rounded-lg">تفريغ</button>
            </div>
            <p className="section-label pt-1">اختصارات</p>
            <div className="flex flex-wrap gap-1.5">
              {COMBOS.map((c) => (
                <button key={c.keys} onClick={() => doCombo(c.keys)} disabled={!!busy} className="chip hover:chip-accent" title={c.keys}>
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {tab === 'windows' && (
          <div id="deck-panel-windows" role="tabpanel" tabIndex={0} aria-labelledby="deck-tab-windows" aria-label="النوافذ والتطبيقات" className="space-y-2">
            <div className="flex gap-1.5">
              <button onClick={loadWindows} disabled={!!busy} className="btn-ghost text-[10.5px] px-2.5 py-1.5 rounded-lg flex items-center gap-1">
                <Icon name="RefreshCw" size={11} className={busy === 'window.list' ? 'animate-spin' : ''} /> تحديث القائمة
              </button>
              <button
                onClick={() => { const name = window.prompt('اسم البرنامج للتشغيل (مثال: notepad أو chrome)', 'notepad'); if (name) run(`launch ${name}`, { op: 'app.launch', name }) }}
                className="btn-primary text-slate-900 text-[10.5px] px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1"
              >
                <Icon name="Rocket" size={11} /> تشغيل تطبيق
              </button>
            </div>
            {windows.length === 0 && <p className="text-[10.5px] text-slate-500 text-center py-4">لا نوافذ — اضغط تحديث القائمة</p>}
            <div className="rounded-xl border border-black/[0.08] divide-y divide-black/[0.08] max-h-[230px] overflow-y-auto scroll-thin">
              {windows.map((w) => (
                <div key={`${w.pid}_${w.title}`} className="flex items-center gap-2 px-2.5 py-1.5">
                  <Icon name="Layout" size={11} className="text-indigo-700 shrink-0" />
                  <span className="flex-1 min-w-0 truncate text-[10.5px] text-slate-800">{w.title}</span>
                  <button onClick={() => run(`focus ${w.title}`, { op: 'window.focus', title: w.title })} className="text-[9.5px] px-1.5 py-0.5 rounded bg-black/[0.05] text-slate-700 hover:bg-black/[0.08]">تركيز</button>
                  <button onClick={() => run(`close ${w.title}`, { op: 'window.close', title: w.title })} className="text-[9.5px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 hover:bg-rose-500/25">إغلاق</button>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'system' && (
          <div id="deck-panel-system" role="tabpanel" tabIndex={0} aria-labelledby="deck-tab-system" aria-label="إعدادات النظام" className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-2">
              <p className="section-label">الصوت</p>
              <div className="flex items-center gap-2">
                <Icon name="Volume2" size={12} className="text-slate-500" />
                <input type="range" min="0" max="100" value={volume} onChange={(e) => setVolume(e.target.value)} className="flex-1 accent-indigo-400" />
                <span className="text-[10px] text-slate-500 w-8 text-center">{volume}</span>
              </div>
              <button onClick={() => run(`volume ${volume}`, { op: 'sys.volume', level: Number(volume) })} disabled={!!busy} className="w-full btn-ghost text-[10.5px] py-1.5 rounded-lg">تطبيق مستوى الصوت</button>

              <p className="section-label pt-1">الحافظة</p>
              <textarea value={clip} onChange={(e) => setClip(e.target.value)} rows={2} placeholder="نص الحافظة" className="field rounded-lg w-full px-2 py-1.5 text-[11px] outline-none resize-y scroll-thin" />
              <div className="grid grid-cols-2 gap-1.5">
                <button onClick={getClip} disabled={!!busy} className="btn-ghost text-[10.5px] py-1.5 rounded-lg flex items-center justify-center gap-1"><Icon name="Download" size={10} /> اقرأ</button>
                <button onClick={setClipboard} disabled={!!busy} className="btn-ghost text-[10.5px] py-1.5 rounded-lg flex items-center justify-center gap-1"><Icon name="UploadCloud" size={10} /> انسخ</button>
              </div>
            </div>

            <div className="space-y-2">
              <p className="section-label">أوامر الطاقة</p>
              <div className="grid grid-cols-2 gap-1.5">
                <button onClick={() => doPower('lock', 'قفل الشاشة')} disabled={!!busy} className="btn-ghost text-[10.5px] py-1.5 rounded-lg flex items-center justify-center gap-1"><Icon name="Lock" size={10} /> قفل</button>
                <button onClick={() => doPower('sleep', 'سكون')} disabled={!!busy} className="btn-ghost text-[10.5px] py-1.5 rounded-lg flex items-center justify-center gap-1"><Icon name="Moon" size={10} /> سكون</button>
                <button onClick={() => doPower('restart', 'إعادة تشغيل')} disabled={!!busy} className="btn-ghost text-[10.5px] py-1.5 rounded-lg text-amber-700 flex items-center justify-center gap-1"><Icon name="RefreshCw" size={10} /> إعادة</button>
                <button onClick={() => doPower('shutdown', 'إيقاف')} disabled={!!busy} className="btn-ghost text-[10.5px] py-1.5 rounded-lg text-rose-600 flex items-center justify-center gap-1"><Icon name="Power" size={10} /> إيقاف</button>
              </div>
              <p className="section-label pt-1">العمليات</p>
              <button onClick={loadProcs} disabled={!!busy} className="w-full btn-ghost text-[10.5px] py-1.5 rounded-lg flex items-center justify-center gap-1">
                <Icon name="RefreshCw" size={10} className={busy === 'proc.list' ? 'animate-spin' : ''} /> عرض أكثر العمليات استهلاكاً
              </button>
              {procs.length > 0 && (
                <div className="rounded-lg border border-black/[0.08] divide-y divide-black/[0.08] max-h-[150px] overflow-y-auto scroll-thin">
                  {procs.slice(0, 14).map((p) => (
                    <div key={p.pid} className="flex items-center gap-1.5 px-2 py-1">
                      <span dir="ltr" className="ltr flex-1 truncate text-[10px] text-slate-700 text-left">{p.name}</span>
                      <span className="text-[9px] text-slate-600">{formatBytes(p.memory)}</span>
                      <button onClick={() => run(`kill ${p.pid}`, { op: 'proc.kill', pid: p.pid })} className="text-[9px] px-1 rounded bg-rose-500/15 text-rose-600">إنهاء</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'screen' && (
          <div id="deck-panel-screen" role="tabpanel" tabIndex={0} aria-labelledby="deck-tab-screen" aria-label="الشاشة" className="space-y-2">
            <div className="flex gap-1.5">
              <button onClick={doShot} disabled={!!busy} className="flex-1 btn-primary text-slate-900 text-[11px] py-2 rounded-lg font-semibold flex items-center justify-center gap-1.5">
                {busy === 'shot.capture' ? <Icon name="Loader2" size={12} className="animate-spin" /> : <Icon name="Camera" size={12} />} التقط الشاشة
              </button>
              {shot && <button onClick={() => setShot('')} className="px-3 btn-ghost text-[10.5px] rounded-lg">مسح</button>}
            </div>
            {shot ? (
              <div className="rounded-xl border border-black/[0.08] overflow-hidden bg-black/40">
                <img src={shot} alt="لقطة الشاشة" className="w-full h-auto block" />
              </div>
            ) : (
              <p className="text-[10.5px] text-slate-500 text-center py-6 leading-relaxed">
                لقطة الشاشة تُرسل من جهازك مباشرة إلى هذه اللوحة.<br />
                مدعومة على Windows — على الأنظمة الأخرى استخدم أدوات النظام.
              </p>
            )}
          </div>
        )}

        {tab === 'tasks' && (
          <div id="deck-panel-tasks" role={conversationOnly ? undefined : 'tabpanel'} tabIndex={conversationOnly ? undefined : 0} aria-labelledby={conversationOnly ? undefined : 'deck-tab-tasks'} aria-label="محادثة مساعد الكمبيوتر" className="relative z-10 flex min-h-0 flex-1 flex-col">
            <div dir="rtl" className="flex min-h-[min(50vh,620px)] flex-1 flex-col overflow-y-auto px-4 py-6 scroll-thin sm:px-8 sm:py-8" aria-live="polite" aria-relevant="additions text">
              <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6">
                {messages.length === 1 && messages[0].id === 'welcome' ? (
                  <div className="flex flex-1 flex-col items-center justify-center px-3 py-12 text-center sm:py-16">
                    <span className="mb-6 flex h-[68px] w-[68px] items-center justify-center rounded-[24px] border border-indigo-300/15 bg-gradient-to-br from-indigo-400/15 to-cyan-300/[0.06] text-indigo-700 shadow-[0_12px_50px_rgba(99,102,241,0.12)]">
                      <Icon name="Sparkles" size={27} />
                    </span>
                    <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.22em] text-indigo-700/70">مساعدك الشخصي للكمبيوتر</p>
                    <h2 className="text-balance text-[25px] font-semibold tracking-tight text-slate-900 sm:text-[32px]">ماذا تريد أن تنجز؟</h2>
                    <p className="mt-4 max-w-xl text-[13px] leading-7 text-slate-500 sm:text-[14px]">
                      اكتب طلبك بطريقتك. سأفهم هدفك وأحدد الخطوات المناسبة، ثم أعرضها عليك للمراجعة قبل أن أبدأ.
                    </p>
                    <div className="mt-7 inline-flex items-center gap-2 rounded-full border border-black/[0.08] bg-white/[0.025] px-3.5 py-2 text-[10.5px] text-slate-500">
                      <Icon name="ShieldCheck" size={14} className="text-emerald-700" /> أنت تتحكم دائماً في الموافقة على التنفيذ
                    </div>
                  </div>
                ) : (
                  messages.filter((message) => message.id !== 'welcome').map((message) => (
                    <div key={message.id} className={`flex items-start gap-3 ${message.role === 'user' ? 'justify-start' : 'justify-end'}`}>
                      {message.role !== 'user' && (
                        <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-indigo-300/10 bg-indigo-400/10 text-indigo-700">
                          <Icon name="Sparkles" size={15} />
                        </span>
                      )}
                      <div className={`max-w-[88%] rounded-2xl px-4 py-3 sm:max-w-[78%] ${message.role === 'user' ? 'rounded-tr-md bg-indigo-500 text-slate-900 shadow-[0_8px_24px_rgba(79,70,229,0.18)]' : 'rounded-tl-md border border-black/[0.08] bg-white/[0.035] text-slate-800'}`}>
                        <p dir="auto" className="whitespace-pre-wrap break-words text-[13.5px] leading-7 sm:text-[14px]">{message.text}</p>
                        {message.retryText && (
                          <button type="button" disabled={planBusy || running || !!plan} onClick={() => makePlan(message.retryText, true)} className="mt-3 inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-black/[0.08] bg-black/[0.05] px-2.5 text-[10.5px] font-semibold text-slate-700 transition hover:bg-black/[0.05] disabled:opacity-50">
                            <Icon name="RefreshCw" size={12} /> إعادة المحاولة
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
                {shot && (
                  <div className="mx-auto w-full max-w-3xl overflow-hidden rounded-2xl border border-emerald-300/15 bg-emerald-300/[0.025]">
                    <p className="border-b border-black/[0.08] px-3 py-2 text-[10px] text-emerald-700/80">آخر لقطة تحقق محلية — لم تُرسل إلى النموذج</p>
                    <img src={shot} alt="لقطة تحقق محلية بعد آخر خطوة" className="block max-h-[300px] w-full bg-black/40 object-contain" />
                  </div>
                )}
                {planBusy && (
                  <div className="flex items-start justify-end gap-3">
                    <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-indigo-300/10 bg-indigo-400/10 text-indigo-700"><Icon name="Sparkles" size={15} /></span>
                    <div className="flex flex-wrap items-center gap-2 rounded-2xl rounded-tl-md border border-black/[0.08] bg-white/[0.035] px-4 py-3 text-[12px] text-slate-500">
                      <Icon name="Loader2" size={15} className="animate-spin text-indigo-700" /> أفهم طلبك وأجهز خطة مناسبة…
                      <button type="button" onClick={() => { abortRef.current = true; try { answerStepApproval(false) } catch { /* ignore */ } pcDo({ op: 'cursor.overlay', action: 'stop' }).catch(() => {}); pushToast('أُوقف كل شيء فورًا', 'warn') }} className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 text-[11px] font-bold text-rose-600 transition hover:bg-rose-500/35"><Icon name="OctagonX" size={13} /> إيقاف فوري</button>
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>
            </div>

            {plan && (
              <div className="mx-4 mb-3 overflow-hidden rounded-2xl border border-indigo-300/15 bg-[#f1f5f9] shadow-[0_14px_40px_rgba(0,0,0,0.18)] sm:mx-auto sm:w-full sm:max-w-3xl">
                <div className="flex items-start gap-3 border-b border-black/[0.08] bg-white/[0.025] px-4 py-4 sm:px-5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-indigo-300/10 bg-indigo-400/10 text-indigo-700"><Icon name="ClipboardList" size={19} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-slate-900">خطة التنفيذ</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{plan.title} · {plan.ops.length} خطوات للمراجعة. ستُطلب موافقتك منفصلة قبل كل خطوة.</p>
                  </div>
                  <span className="hidden rounded-full border border-amber-300/15 bg-amber-300/[0.06] px-2.5 py-1 text-[10px] font-semibold text-amber-700 sm:inline-flex">بانتظارك</span>
                </div>
                <ol className="max-h-[300px] space-y-2 overflow-y-auto p-3 scroll-thin sm:p-4">
                  {plan.ops.map((op, i) => (
                    <li key={i} className="flex items-start gap-3 rounded-xl border border-black/[0.08] bg-white/[0.025] p-3 sm:p-3.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-indigo-300/10 bg-indigo-400/[0.08] text-[11px] font-bold text-indigo-700">{i + 1}</span>
                      <div className="min-w-0 flex-1 pt-0.5">
                        <p className="text-[12px] font-medium leading-relaxed text-slate-800">{describeOperation(op)}</p>
                        {describeOperationDetails(op, info?.cwd) && <pre dir="auto" className="mt-2 whitespace-pre-wrap break-words rounded-lg border border-black/[0.08] bg-slate-100 p-3 text-[10.5px] leading-6 text-slate-500">{describeOperationDetails(op, info?.cwd)}</pre>}
                        {op.wait > 0 && <p className="mt-2 text-[10px] text-slate-500">انتظار بعد الخطوة: {op.wait} مللي ثانية</p>}
                      </div>
                    </li>
                  ))}
                </ol>
                {!conversationOnly && info?.caps?.screenshot && (
                  <label className="mx-3 mb-3 flex cursor-pointer items-start gap-2 rounded-xl border border-black/[0.08] bg-white/[0.025] p-3 text-[10.5px] leading-relaxed text-slate-700 sm:mx-4">
                    <input type="checkbox" checked={planCapture} onChange={(event) => setPlanCapture(event.target.checked)} disabled={running} className="mt-0.5 accent-indigo-400" />
                    <span>التقط معاينة شاشة محلية بعد كل خطوة مكتملة للتحقق البصري. تُعرض آخر لقطة في تبويب «الشاشة» ولا تُرسل إلى السحابة.</span>
                  </label>
                )}
                {!conversationOnly && !info?.caps?.screenshot && (
                  <p className="mx-3 mb-3 rounded-xl border border-black/[0.08] bg-white/[0.025] p-3 text-[10px] leading-relaxed text-slate-500 sm:mx-4">
                    المعاينة بعد الخطوات غير متاحة: الجسر المتصل لا يعلن دعم التقاط الشاشة.
                  </p>
                )}
                <div className="border-t border-black/[0.08] p-3 sm:p-4">
                  {approvalRequest ? (
                    <div role="group" aria-labelledby="pc-step-approval-title" aria-live="assertive" className="rounded-xl border border-amber-300/20 bg-amber-300/[0.05] p-4">
                      <div className="flex items-start gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-300/15 bg-amber-300/[0.08] text-amber-700"><Icon name="ShieldAlert" size={17} /></span>
                        <div className="min-w-0 flex-1">
                          <p id="pc-step-approval-title" className="text-[12px] font-semibold text-amber-700">موافقتك مطلوبة قبل هذه الخطوة</p>
                          <p className="mt-1 text-[10px] text-amber-700/65">الخطوة {approvalRequest.index + 1} من {approvalRequest.total}. لن يُنفّذ الإجراء حتى تضغط موافقة. بعد التنفيذ ستُلتقط لقطة تحقق محلية لا تُرسل إلى النموذج.</p>
                          <p className="mt-3 text-[12px] leading-relaxed text-slate-900">{describeOperation(approvalRequest.op)}</p>
                          {describeOperationDetails(approvalRequest.op, info?.cwd) && <pre dir="auto" className="mt-2 max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-black/[0.08] bg-slate-100 p-3 text-[10px] leading-5 text-slate-500">{describeOperationDetails(approvalRequest.op, info?.cwd)}</pre>}
                        </div>
                      </div>
                      <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                        <button type="button" onClick={() => answerStepApproval(false)} className="min-h-[42px] rounded-xl border border-black/[0.08] px-4 text-[11px] font-semibold text-slate-700 hover:bg-black/[0.05]">رفض وإيقاف بقية الخطة</button>
                        <button type="button" onClick={() => answerStepApproval(true)} className="flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 text-[11px] font-semibold text-slate-900 hover:bg-emerald-400"><Icon name="Check" size={14} /> موافقة على هذه الخطوة</button>
                      </div>
                    </div>
                  ) : running ? (
                    <>
                      <button type="button" onClick={() => { abortRef.current = true }} className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-rose-400/20 bg-rose-400/[0.08] text-[12px] font-semibold text-rose-600">
                        <Icon name="Square" size={14} /> إيقاف قبل الخطوة التالية
                      </button>
                      <p className="mt-2 text-center text-[9.5px] leading-relaxed text-amber-700/75">قد تكتمل العملية الجارية أولاً. الإيقاف لا يعكس آثار الأوامر السابقة ولا يضمن التراجع عن shell أو تغييرات الملفات.</p>
                    </>
                  ) : (
                    <div className="flex flex-col-reverse gap-2 sm:flex-row">
                      <button type="button" onClick={() => setPlan(null)} className="min-h-[44px] rounded-xl border border-black/[0.08] px-5 text-[11px] font-semibold text-slate-700 transition hover:bg-black/[0.05]">إلغاء الخطة</button>
                      {online ? (
                          <button type="button" onClick={executePlan} className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 text-[12px] font-semibold text-slate-900 transition hover:bg-indigo-400">
                          <Icon name="Play" size={14} /> عرض أول خطوة للموافقة
                        </button>
                      ) : (
                        <button type="button" onClick={() => onConnect?.()} className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 text-[12px] font-semibold text-slate-900 transition hover:bg-indigo-400">
                          <Icon name="Link2" size={14} /> ربط الكمبيوتر للمتابعة
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="border-t border-black/[0.08] bg-[#ffffff]/90 px-4 pb-4 pt-3 backdrop-blur-xl sm:px-8 sm:pb-5">
              <div className="mx-auto max-w-3xl">
                <div className="rounded-2xl border border-black/[0.08] bg-[#f1f5f9]/90 p-2.5 shadow-[0_12px_36px_rgba(0,0,0,0.18)] transition focus-within:border-indigo-300/35 focus-within:shadow-[0_0_0_3px_rgba(129,140,248,0.08)]">
                  <label htmlFor="pc-assistant-prompt" className="sr-only">اكتب رسالة لمساعد الكمبيوتر</label>
                  <textarea
                    id="pc-assistant-prompt"
                    value={taskText}
                    onChange={(e) => setTaskText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); makePlan() } }}
                    rows={2}
                    disabled={planBusy || running || !!plan}
                    placeholder={plan ? 'راجع الخطة أعلاه ثم وافق أو ألغِها…' : 'اكتب ما تريد فعله على الكمبيوتر…'}
                    aria-label="اكتب طلبك للتحكم بالكمبيوتر"
                    className="min-h-[66px] w-full resize-none border-0 bg-transparent px-2.5 py-2 text-[14px] leading-7 text-slate-900 outline-none placeholder:text-slate-500 focus:ring-0 disabled:opacity-60"
                  />
                  <div className="flex items-center justify-between gap-3 border-t border-black/[0.08] px-1 pt-2">
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <p className="flex items-center gap-1.5 text-[10px] leading-relaxed text-slate-500"><Icon name="ShieldCheck" size={13} className="shrink-0 text-emerald-700/80" /> موافقتك مطلوبة منفصلة قبل كل خطوة ولا يمكن تعطيلها</p>
                    </div>
                    <button type="button" onClick={() => makePlan()} disabled={planBusy || running || !!plan || !taskText.trim()} aria-label="إرسال الرسالة" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500 text-slate-900 shadow-[0_5px_16px_rgba(99,102,241,0.25)] transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:bg-black/[0.05] disabled:text-slate-600 disabled:shadow-none">
                      {planBusy ? <Icon name="Loader2" size={16} className="animate-spin" /> : <Icon name="ArrowUpRight" size={17} />}
                    </button>
                  </div>
                </div>
                <p className="mt-2.5 text-center text-[10px] text-slate-500">Enter للإرسال <span className="mx-1 text-slate-700">·</span> Shift+Enter لسطر جديد</p>
              </div>
            </div>
          </div>
        )}

        {!conversationOnly && log.length > 0 && (
          <div className="border-t border-slate-200 px-4 py-4 sm:px-6">
            <div className="flex items-center gap-1.5 mb-1">
              <span className="flex-1 text-[11px] font-semibold text-slate-600">سجل العمليات</span>
              <button onClick={() => setLog([])} className="text-[10px] text-slate-500 hover:text-slate-700">تفريغ</button>
            </div>
            <div className="space-y-1 max-h-[150px] overflow-y-auto scroll-thin">
              {log.map((item) => <LogRow key={item.id} item={item} />)}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
