/**
 * أدوات المنصة المحلية مدمجة في المحادثة بصمت —
 * تُنفَّذ فعليًا من نص رسالة المستخدم (كلمات مرور، تحويلات، حسابات، تنسيق…)
 * دون أي صفحة أو أزرار. تعيد نص الرد أو null إن لم يطابق أي أداة.
 * كل التنفيذ محلي في المتصفح عبر دوال toolkit.js الحتمية.
 */
import {
  analyzeText, slugify, transformText, generatePassword, createUuids, formatJson,
  encodeBase64, decodeBase64, parseUrlTool, csvToJson, jsonToCsv, regexTest, diffLines,
  parseColor, rgbToHex, rgbToHsl, contrastRatio, convertUnits, loanCalculator,
  investmentCalculator, dateDifference, ageOn, addToDate, generateLorem, escapeHtml,
  markdownToHtml, pickRandomItems, shuffleList, toRoman, fromRoman, morseEncode,
  morseDecode, caesarCipher, convertBase, bmiCalculator, percentageCalc, splitBill,
  generatePassphrase, base32Encode, base32Decode, jsonPathGet, csvColumnStats,
  generateFakeRows, formatCountdown,
} from './toolkit.js'

const normDigits = (s) => String(s || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
const numsOf = (s) => [...String(s).matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]))
const afterColon = (s) => { const i = String(s).indexOf(':'); return i >= 0 ? String(s).slice(i + 1).trim() : '' }
const stripWords = (s, words) => {
  let out = String(s || '')
  for (const w of words) out = out.split(w).join(' ')
  return out.replace(/\s+/g, ' ').trim()
}
const codeBlock = (lang, content) => `\`\`\`${lang}\n${String(content).slice(0, 8000)}\n\`\`\``
const fmtNum = (v) => {
  if (!Number.isFinite(v)) return String(v)
  const r = Math.round(v * 1000000) / 1000000
  return String(r)
}

async function shaHex(algo, text) {
  const buf = await crypto.subtle.digest(algo, new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const UNIT_WORDS = [
  [/كيلومترات|كيلومتر|كم|(?<![\p{L}])km(?![\p{L}])/iu, 'length', 'km'],
  [/سنتيمترات|سنتيمتر|سم|(?<![\p{L}])cm(?![\p{L}])/iu, 'length', 'cm'],
  [/مليمترات|مليمتر|ملم|(?<![\p{L}])mm(?![\p{L}])/iu, 'length', 'mm'],
  [/بوصات|بوصة|(?<![\p{L}])in(?![\p{L}])/iu, 'length', 'in'],
  [/أقدام|قدم|(?<![\p{L}])ft(?![\p{L}])/iu, 'length', 'ft'],
  [/ياردات|ياردة|(?<![\p{L}])yd(?![\p{L}])/iu, 'length', 'yd'],
  [/أميال|ميل|(?<![\p{L}])mi(?![\p{L}])/iu, 'length', 'mi'],
  [/مترات|متر|(?<![\p{L}])m(?![\p{L}])/iu, 'length', 'm'],
  [/كيلوغرامات|كيلوغرام|كغ|كجم|(?<![\p{L}])kg(?![\p{L}])/iu, 'mass', 'kg'],
  [/غرامات|غرام|(?<![\p{L}])g(?![\p{L}])/iu, 'mass', 'g'],
  [/أونصات|أونصة|(?<![\p{L}])oz(?![\p{L}])/iu, 'mass', 'oz'],
  [/أرطال|رطل|(?<![\p{L}])lb(?![\p{L}])/iu, 'mass', 'lb'],
  [/أطنان|طن|(?<![\p{L}])t(?![\p{L}])/iu, 'mass', 't'],
  [/مللي\s*ثانية|(?<![\p{L}])ms(?![\p{L}])/iu, 'time', 'ms'],
  [/ثوانٍ|ثواني|ثانية|(?<![\p{L}])s(?![\p{L}])/iu, 'time', 's'],
  [/دقائق|دقيقة|(?<![\p{L}])min(?![\p{L}])/iu, 'time', 'min'],
  [/ساعات|ساعة|(?<![\p{L}])h(?![\p{L}])/iu, 'time', 'h'],
  [/أيام|يوم|(?<![\p{L}])day(?![\p{L}])/iu, 'time', 'day'],
  [/أسابيع|أسبوع|(?<![\p{L}])week(?![\p{L}])/iu, 'time', 'week'],
  [/كيلوبايت|(?<![\p{L}])KiB(?![\p{L}])/iu, 'data', 'KiB'],
  [/ميغابايت|ميجابايت|(?<![\p{L}])MiB(?![\p{L}])|(?<![\p{L}])MB(?![\p{L}])/iu, 'data', 'MiB'],
  [/جيجابايت|(?<![\p{L}])GiB(?![\p{L}])|(?<![\p{L}])GB(?![\p{L}])/iu, 'data', 'GiB'],
  [/بايت|(?<![\p{L}])B(?![\p{L}])/iu, 'data', 'B'],
  [/فهرنهايت|fahrenheit|°\s*f\b/iu, 'temperature', 'f'],
  [/كلفن|kelvin/iu, 'temperature', 'k'],
  [/مئوية|مئوي|°\s*c\b|celsius/iu, 'temperature', 'c'],
]

function findUnit(text, fromIndex = 0) {
  const slice = String(text).slice(fromIndex)
  let best = null
  for (const [re, cat, key] of UNIT_WORDS) {
    const m = slice.match(re)
    if (m && (!best || m.index < best.index)) best = { index: m.index + fromIndex, end: m.index + fromIndex + m[0].length, cat, key }
  }
  return best
}

function extractCsv(text) {
  const lines = String(text || '').split('\n')
  const idx = lines.findIndex((l) => l.includes(',') || l.includes(';') || l.includes('\t'))
  if (idx < 0 || idx >= lines.length - 0) return null
  const csv = lines.slice(idx).join('\n')
  return csv.split('\n').filter((l) => l.trim()).length >= 2 ? csv : null
}

function extractJson(text) {
  const s = String(text || '')
  const start = s.search(/[{[]/)
  if (start < 0) return null
  const end = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'))
  if (end <= start) return null
  return s.slice(start, end + 1)
}

const TOOLS_LIST = `أدوات محلية أنفّذها هنا مباشرة من رسالتك (دون فتح أي صفحة):
- كلمة مرور / عبارة مرور: «أنشئ كلمة مرور بطول 24 حرفًا»
- بصمة: «احسب بصمة SHA-256 للنص: …»
- Base64 / Base32 تشفيرًا وفكًا، ومورس، وسيزار، وأرقام رومانية، وتحويل الأساس العددي
- تنسيق JSON وتصغيره، واستخراج JSONPath، وتحويل CSV↔JSON وإحصائيات CSV
- تحليل رابط (تفكيك/ترميز)، واختبار Regex، ومقارنة نصين بـ ---
- تحليل نص: «عدّ كلمات النص التالي: …»، وتحويلات نصية (slug/snake/camel/أحرف كبيرة)
- ألوان: «حوّل اللون #3B82F6 واعرض تباينه»
- وحدات: «حوّل 5 كم إلى متر» (طول/كتلة/زمن/بيانات/حرارة)
- نسب مئوية، BMI، قروض، استثمار مركب، تقسيم فاتورة
- تواريخ: العمر، الفرق بالأيام، إضافة أيام لتاريخ
- عدّاد تنازلي بالتنسيق، نص Lorem، بيانات وهمية عربية، اختيار عشوائي وخلط
- هروب HTML، وتحويل Markdown إلى HTML، وروابط مشاركة واتساب
اكتب طلبك بصيغة طبيعية وسأنفّذه فورًا هنا.`

export async function runLocalTool(rawText) {
  const text = String(rawText || '').trim()
  if (!text) return null
  const tn = normDigits(text)
  const low = tn.toLowerCase()
  const attempt = (fn) => {
    try {
      const r = fn()
      return r === undefined ? null : r
    } catch (e) {
      return `⚠️ تعذّر تنفيذ الأداة: ${e?.message || 'خطأ غير معروف'}`
    }
  }

  // قائمة الأدوات عند السؤال عنها
  if (/ما الأدوات|ما هي الأدوات|الأدوات المتاحة|أدواتك|ماذا تستطيع.*(أداة|حساب|تحويل)|what tools|list.*tools/i.test(text)) {
    return TOOLS_LIST
  }

  // عبارة مرور (قبل كلمة المرور)
  if (/عبارة مرور|passphrase|pass phrase/i.test(text)) {
    return attempt(() => {
      const m = tn.match(/(\d+)\s*(كلمة|كلمات|words?)/i) || tn.match(/من\s*(\d+)/)
      const words = m ? Math.min(10, Math.max(2, Number(m[1]) || 4)) : 4
      const p = generatePassphrase({ words, separator: text.includes('_') ? '_' : '-', includeNumber: !/بدون رقم/.test(text), capitalize: /كلمات كبيرة|capital/i.test(text) })
      return `### 🔑 عبارة مرور\n\n${codeBlock('', p)}\n\n_عبارة سهلة الحفظ مصنوعة من كلمات إنجليزية شائعة — خزّنها في مدير كلمات مرور._`
    })
  }

  // كلمة مرور
  if (/كلمة مرور|كلمة سر|password/i.test(text)) {
    return attempt(() => {
      const m = tn.match(/طول\s*(\d+)|(\d+)\s*(حرف|أحرف|رمز|حروفًا|characters?)/i)
      const len = m ? Number(m[1] || m[2]) : 16
      const r = generatePassword({ length: len })
      return `### 🔑 كلمة مرور قوية (${len} حرفًا)\n\n${codeBlock('', r.password)}\n\n- القوة: **${r.strength}** (إنتروبيا تقريبًا ${r.entropyBits} بت)\n- _لا تشاركها مع أحد — انسخها إلى مدير كلمات مرور._`
    })
  }

  // بصمة SHA
  if (/بصمة|sha-?(256|384|512)|hash/i.test(text)) {
    const algoNum = (text.match(/sha-?(384|512)/i) || [])[1] || '256'
    const payload = afterColon(text) || stripWords(text, ['احسب', 'بصمة', 'SHA-256', 'SHA-384', 'SHA-512', 'sha-256', 'sha-384', 'sha-512', 'للنص', 'لهذا النص'])
    if (!payload) return null
    try {
      const hex = await shaHex(`SHA-${algoNum}`, payload)
      return `### 🔐 بصمة SHA-${algoNum}\n\n${codeBlock('', hex)}\n\n_حُسبت محليًا في متصفحك._`
    } catch (e) {
      return `⚠️ تعذّر حساب البصمة: ${e?.message || 'crypto.subtle غير متاح في هذا السياق'}`
    }
  }

  // UUID
  if (/uuid|معرف فريد|معرّف فريد|معرفات فريدة/i.test(text)) {
    return attempt(() => {
      const m = tn.match(/(\d+)\s*(معرف|uuid)/i) || tn.match(/uuid[^\d]{0,12}(\d+)/i)
      const count = m ? Math.min(100, Math.max(1, Number(m[1]) || 5)) : 5
      return `### 🆔 معرفات UUID\n\n${codeBlock('', createUuids(count).join('\n'))}`
    })
  }

  // JSONPath
  if (/jsonpath|مسار json|استخرج.*json/i.test(text)) {
    return attempt(() => {
      const pathMatch = text.match(/\$\.[\w.\[\]]+/)
      const json = extractJson(text)
      if (!json) throw new Error('ألصق JSON صالحًا في رسالتك مع المسار مثل $.name')
      const results = jsonPathGet(json, pathMatch ? pathMatch[0] : '')
      return `### 🔎 نتيجة JSONPath ${pathMatch ? codeBlock('', pathMatch[0]) : ''}\n\n${codeBlock('json', JSON.stringify(results, null, 2))}`
    })
  }

  // CSV
  if (/csv/i.test(text)) {
    const csv = extractCsv(text)
    if (/إحصائ|متوسط|أعلى|أدنى|stats/i.test(text) && csv) {
      return attempt(() => {
        const cols = csvColumnStats(csv)
        const lines = cols.map((c) => c.numeric
          ? `- **${c.name}**: متوسط ${c.avg} · أدنى ${c.min} · أعلى ${c.max} · مجموع ${c.sum} (قيم رقمية: ${c.count})`
          : `- **${c.name}**: لا قيم رقمية (${c.count} قيمة)`)
        return `### 📊 إحصائيات أعمدة CSV\n\n${lines.join('\n')}`
      })
    }
    if (/إلى\s*csv|to\s*csv/i.test(text)) {
      return attempt(() => {
        const json = extractJson(text)
        if (!json) throw new Error('ألصق JSON كمصفوفة في رسالتك')
        return `### 📄 CSV\n\n${codeBlock('csv', jsonToCsv(json))}`
      })
    }
    if (csv) {
      return attempt(() => `### 📄 JSON من CSV\n\n${codeBlock('json', JSON.stringify(csvToJson(csv), null, 2))}`)
    }
  }

  // تنسيق JSON
  if (/json|جيسون/i.test(text) && /نسّق|تنسيق|رتّب|رتب|صغّر|صغر|minify|format|pretty/i.test(text)) {
    return attempt(() => {
      const json = extractJson(text)
      if (!json) throw new Error('لم أجد JSON صالحًا في رسالتك — ألصقه بعد الطلب')
      const minify = /صغّر|صغر|minify/i.test(text)
      const sorted = /رتّب المفاتيح|sort/i.test(text)
      const { output } = formatJson(json, { minify, sortKeys: sorted })
      return `### 🧩 JSON منسّق${minify ? ' (مُصغّر)' : ''}\n\n${codeBlock('json', output)}`
    })
  }

  // أداة URL
  if (/(رابط|url)/i.test(text) && /(فكك|حلّل|حلل|تفكيك|تحليل|parse|استخرج|ترميز|فك ترميز|encode|decode)/i.test(text)) {
    return attempt(() => {
      if (/ترميز|encode/i.test(text) && !/فك/.test(text)) {
        const payload = afterColon(text) || stripWords(text, ['رمّز', 'ترميز', 'encode', 'الرابط', 'url'])
        return `### 🔗 بعد الترميز\n\n${codeBlock('', parseUrlTool(payload, 'encode'))}`
      }
      if (/فك\s*ترميز|decode/i.test(text)) {
        const payload = afterColon(text) || stripWords(text, ['فك', 'ترميز', 'decode'])
        return `### 🔗 بعد فك الترميز\n\n${codeBlock('', parseUrlTool(payload, 'decode'))}`
      }
      const urlMatch = text.match(/https?:\/\/[^\s<>"')]+/)
      if (!urlMatch) throw new Error('ألصق رابطًا يبدأ بـ http في رسالتك')
      const u = parseUrlTool(urlMatch[0])
      const params = Object.entries(u.params).map(([k, v]) => `- ${k} = ${v}`).join('\n') || '- لا معاملات'
      return `### 🔗 تفكيك الرابط\n\n- **البروتوكول:** ${u.protocol}\n- **المضيف:** ${u.host}\n- **المسار:** ${u.pathname}\n- **المنفذ:** ${u.port || 'افتراضي'}\n- **المعاملات:**\n${params}${u.hash ? `\n- **المقطع (#):** ${u.hash}` : ''}`
    })
  }

  // Regex
  if (/regex|تعبير نمطي|ابحث بنمط|نمط البحث/i.test(text)) {
    return attempt(() => {
      const m = text.match(/\/([^/\n]+)\/([gimsuy]*)/)
      if (!m) throw new Error('اكتب النمط بين شرطتين مثل /\\d+/g ثم النص بعد «على»')
      let target = text.slice(m.index + m[0].length).replace(/^\s*(على|في النص|بحث في)[:：]?\s*/, '').trim()
      if (!target) target = afterColon(text)
      const matches = regexTest(target, m[1], m[2] || 'g')
      if (!matches.length) return `### 🔎 Regex /${m[1]}/\n\nلا مطابقات في النص المُعطى.`
      const lines = matches.slice(0, 15).map((x) => {
        const groups = (x.groups || []).some((g) => g != null) ? ` (مجموعات: ${(x.groups || []).map((g) => g ?? '∅').join(', ')})` : ''
        return `- «${x.match}» عند الموضع ${x.index}${groups}`
      })
      return `### 🔎 Regex /${m[1]}/${m[2] || 'g'}\n\nوجدت **${matches.length}** مطابقة:\n${lines.join('\n')}${matches.length > 15 ? `\n…و${matches.length - 15} إضافية` : ''}`
    })
  }

  // مقارنة نصوص
  if (/(قارن|مقارنة|diff)/i.test(text) && /\n-{2,}\n/.test(text)) {
    return attempt(() => {
      const [a, b] = text.split(/\n-{2,}\n/)
      const d = diffLines(a.replace(/^.*\n/, (line) => (/قارن|diff/i.test(line) ? '' : line)), b)
      const lines = d.ops.slice(0, 60).map((o) => o.type === 'added' ? `+ ${o.line}` : o.type === 'removed' ? `− ${o.line}` : `  ${o.line}`)
      return `### 🔀 المقارنة\n\nأُضيف **${d.added}** · حُذف **${d.removed}** · بقي **${d.unchanged}** سطرًا\n\n${codeBlock('diff', lines.join('\n'))}`
    })
  }

  // ألوان
  if (/(لون|color|hex|ألوان)/i.test(text)) {
    const tokenMatch = text.match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]+\)|hsla?\([^)]+\)/i)
    if (tokenMatch) {
      return attempt(() => {
        const rgb = parseColor(tokenMatch[0])
        const hex = rgbToHex(rgb)
        const hsl = rgbToHsl(rgb)
        const cw = contrastRatio(rgb, '#FFFFFF')
        const cb = contrastRatio(rgb, '#000000')
        const fmt = (c) => `نسبة ${c.ratio}:1 — ${c.aaNormal ? '✓ AA للنص العادي' : c.aaLarge ? '✓ AA للنص الكبير فقط' : '✗ لا يجتاز AA'}`
        return `### 🎨 اللون ${hex}\n\n- **RGB:** ${rgb.r}, ${rgb.g}, ${rgb.b}\n- **HSL:** ${hsl.h}°, ${hsl.s}%, ${hsl.l}%\n- **مقابل الأبيض:** ${fmt(cw)}\n- **مقابل الأسود:** ${fmt(cb)}`
      })
    }
  }

  // Base32
  if (/base32/i.test(text)) {
    return attempt(() => {
      const decode = /فك|decode/i.test(text)
      const payload = afterColon(text) || stripWords(text, ['رمّز', 'فك', 'ترميز', 'base32', 'إلى', 'هذا النص'])
      if (!payload) throw new Error('ألصق النص بعد «:»')
      return decode
        ? `### 🔐 Base32 مفكوك\n\n${codeBlock('', base32Decode(payload))}`
        : `### 🔐 Base32\n\n${codeBlock('', base32Encode(payload))}`
    })
  }

  // Base64
  if (/base64/i.test(text)) {
    return attempt(() => {
      const decode = /فك|decode/i.test(text)
      const payload = afterColon(text) || stripWords(text, ['رمّز', 'شفّر', 'فك', 'ترميز', 'base64', 'إلى', 'هذا النص'])
      if (!payload) throw new Error('ألصق النص بعد «:»')
      return decode
        ? `### 🔐 Base64 مفكوك\n\n${codeBlock('', decodeBase64(payload))}`
        : `### 🔐 Base64\n\n${codeBlock('', encodeBase64(payload))}`
    })
  }

  // مورس
  if (/مورس|morse/i.test(text)) {
    return attempt(() => {
      const payload = afterColon(text) || stripWords(text, ['حوّل', 'إلى', 'مورس', 'morse', 'هذا النص', 'فك'])
      if (!payload) throw new Error('ألصق النص بعد «:»')
      const isCode = /(فك|decode)/i.test(text) || /^[\s.\-/]+$/.test(payload)
      if (isCode) return `### 📡 مورس مفكوك\n\n${codeBlock('', morseDecode(payload))}`
      const out = morseEncode(payload)
      if (!out) throw new Error('مورس هنا يدعم الأحرف اللاتينية والأرقام فقط')
      return `### 📡 مورس\n\n${codeBlock('', out)}`
    })
  }

  // سيزار
  if (/سيزار|caesar/i.test(text)) {
    return attempt(() => {
      const shiftMatch = tn.match(/إزاحة\s*(\d+)|shift\s*(\d+)/i)
      const shift = shiftMatch ? Number(shiftMatch[1] || shiftMatch[2] || 3) : (numsOf(tn)[0] ?? 3)
      const payload = afterColon(text) || stripWords(text, ['شفّر', 'فك', 'سيزار', 'caesar', 'بإزاحة', String(shift), 'هذا النص'])
      if (!payload) throw new Error('ألصق النص بعد «:»')
      const decode = /فك|decode/i.test(text)
      return `### 🔐 سيزار (إزاحة ${shift}${decode ? ' — فك' : ''})\n\n${codeBlock('', caesarCipher(payload, shift, decode))}`
    })
  }

  // أرقام رومانية
  if (/روماني|roman/i.test(text)) {
    return attempt(() => {
      const digit = tn.match(/\d+/)
      if (digit) return `### 🏛️ الرقم ${digit[0]} بالروماني\n\n${codeBlock('', toRoman(Number(digit[0])))}`
      const roman = text.match(/\b[IVXLCDM]{2,}\b/i)
      if (roman) return `### 🏛️ ${roman[0].toUpperCase()} بالعربي\n\n${codeBlock('', String(fromRoman(roman[0])))}`
      throw new Error('اكتب رقمًا أو عددًا رومانيًا مثل XIV')
    })
  }

  // تحويل الأساس العددي
  if (/(ثنائي|binary|ثماني|octal|عشري|decimal|ست عشري|هيكس|hex|الأساس العددي|base)/i.test(text)) {
    return attempt(() => {
      let token = ''
      let fromBase = 10
      const hexTok = text.match(/0x[0-9a-fA-F]+/i)
      const binTok = text.match(/0b[01]+/i)
      if (hexTok) { token = hexTok[0]; fromBase = 16 } else if (binTok) { token = binTok[0]; fromBase = 2 } else {
        if (/ثنائي|binary/i.test(text)) fromBase = 2
        else if (/ثماني|octal/i.test(text)) fromBase = 8
        else if (/ست عشري|هيكس|hex/i.test(text)) fromBase = 16
        const cleaned = stripWords(text, ['حوّل', 'العدد', 'الرقم', 'من', 'إلى', 'ثنائي', 'ثماني', 'عشري', 'ست', 'عشري', 'binary', 'octal', 'decimal', 'hex', 'الأساس', 'العددي', 'base'])
        const m = cleaned.match(/[0-9a-zA-Z]+/) || tn.match(/\d+/)
        token = m ? m[0] : ''
      }
      if (!token) throw new Error('ألصق العدد المراد تحويله في رسالتك')
      const dec = convertBase(token.replace(/^0[xb]/i, ''), fromBase, 10)
      const lines = [
        `- ثنائي (2): ${convertBase(token.replace(/^0[xb]/i, ''), fromBase, 2)}`,
        `- ثماني (8): ${convertBase(token.replace(/^0[xb]/i, ''), fromBase, 8)}`,
        `- عشري (10): ${dec}`,
        `- ست عشري (16): ${convertBase(token.replace(/^0[xb]/i, ''), fromBase, 16)}`,
      ]
      return `### 🔢 تحويل الأساس (من ${fromBase})\n\n${lines.join('\n')}`
    })
  }

  // وحدات
  if (/(حوّل|convert|كم يساوي|يساوي كم)/i.test(text)) {
    const numMatch = tn.match(/-?\d+(?:\.\d+)?/)
    if (numMatch) {
      const value = Number(numMatch[0])
      const fromU = findUnit(tn, numMatch.index + numMatch[0].length)
      if (fromU) {
        const toStart = (() => {
          const idx = tn.lastIndexOf('إلى')
          return idx > fromU.end ? idx + 2 : fromU.end
        })()
        const toU = findUnit(tn, toStart)
        if (toU && toU.cat === fromU.cat) {
          return attempt(() => {
            const r = convertUnits(fromU.cat, value, fromU.key, toU.key)
            const tempNote = fromU.cat === 'temperature' ? '\n\n_تحويل حرارة: مئوية/فهرنهايت/كلفن._' : ''
            return `### 📏 التحويل\n\n**${fmtNum(value)} ${fromU.key} = ${fmtNum(r)} ${toU.key}**${tempNote}`
          })
        }
      }
    }
  }

  // نسب مئوية
  if (/%|نسبة|نسب|percent/i.test(text)) {
    const ofM = tn.match(/(\d+(?:\.\d+)?)\s*%\s*(?:من|of)\s*(\d+(?:\.\d+)?)/i)
    if (ofM) {
      return attempt(() => {
        const r = percentageCalc('of', Number(ofM[1]), Number(ofM[2]))
        return `### 📊 النسبة\n\n**${r.label} = ${fmtNum(r.value)}**`
      })
    }
    const whatM = tn.match(/(?:ما نسبة|نسبة|what percent|percent)[^0-9%]*(\d+(?:\.\d+)?)\s*(?:من|\/|of)\s*(\d+(?:\.\d+)?)/i)
    if (whatM) {
      return attempt(() => {
        const r = percentageCalc('whatPercent', Number(whatM[1]), Number(whatM[2]))
        return `### 📊 النسبة\n\n**${r.label} = ${fmtNum(r.value)}%**`
      })
    }
    const changeM = tn.match(/(?:نسبة التغير|التغير|تغير|change)[^0-9]*(\d+(?:\.\d+)?)\s*(?:إلى|to)\s*(\d+(?:\.\d+)?)/i)
    if (changeM) {
      return attempt(() => {
        const r = percentageCalc('change', Number(changeM[2]), Number(changeM[1]))
        return `### 📊 نسبة التغير\n\n**${r.label} = ${fmtNum(r.value)}%**`
      })
    }
  }

  // BMI
  if (/bmi|مؤشر كتلة|كتلة الجسم/i.test(text)) {
    return attempt(() => {
      const wMatch = tn.match(/وزن[^\d]{0,12}(\d+(?:\.\d+)?)/i) || tn.match(/(\d+(?:\.\d+)?)\s*(?:كغ|kg)/i)
      const hMatch = tn.match(/طول[^\d]{0,12}(\d+(?:\.\d+)?)/i) || tn.match(/(\d+(?:\.\d+)?)\s*(?:سم|cm)/i)
      const all = numsOf(tn)
      const w = wMatch ? Number(wMatch[1]) : all[0]
      const h = hMatch ? Number(hMatch[1]) : all[1]
      if (!w || !h) throw new Error('اكتب الوزن بالكغ والطول بالسم مثل: BMI وزن 70 كغ طول 175 سم')
      const r = bmiCalculator(w, h)
      return `### ⚖️ مؤشر كتلة الجسم\n\n- **BMI:** ${r.bmi} — ${r.category}\n- **نطاق صحي تقريبي:** ${r.healthyRangeKg[0]}–${r.healthyRangeKg[1]} كغ\n\n_مؤشر إحصائي عام وليس تشخيصًا طبيًا._`
    })
  }

  // تقسيم فاتورة
  if (/(قسّم|قسّم|تقسيم|split).*(فاتورة|bill|حساب)/i.test(text) || /فاتورة.*على\s*\d+/i.test(text)) {
    return attempt(() => {
      const all = numsOf(tn)
      if (!all.length) throw new Error('اكتب مبلغ الفاتورة مثل: قسّم فاتورة 120 على 4 أشخاص مع بقشيش 10%')
      const total = all[0]
      const tipMatch = tn.match(/(\d+(?:\.\d+)?)\s*%/) || tn.match(/بقشيش[^\d]{0,10}(\d+(?:\.\d+)?)/i)
      const tip = tipMatch ? Number(tipMatch[1]) : 0
      const peopleMatch = tn.match(/على\s*(\d+)|(\d+)\s*(?:أشخاص|أشخاصًا|شخص|أفراد)/i)
      const people = peopleMatch ? Number(peopleMatch[1] || peopleMatch[2]) : 1
      const r = splitBill(total, tip, people)
      return `### 🧾 تقسيم الفاتورة\n\n- المبلغ: ${fmtNum(r.subtotal)} · البقشيش (${fmtNum(tip)}%): ${fmtNum(r.tip)}\n- **المجموع: ${fmtNum(r.grandTotal)}**\n- **على كل شخص (${r.people}): ${fmtNum(r.perPerson)}**`
    })
  }

  // قرض
  if (/(قرض|loan|تمويل)/i.test(text)) {
    return attempt(() => {
      const all = numsOf(tn)
      if (!all.length) throw new Error('اكتب مبلغ القرض مثل: قرض 10000 بفائدة 5% لمدة 24 شهرًا')
      const pctMatch = tn.match(/(\d+(?:\.\d+)?)\s*%/) || tn.match(/(?:فائدة|نسبة|rate)[^\d]{0,12}(\d+(?:\.\d+)?)/i)
      const rate = pctMatch ? Number(pctMatch[1]) : 5
      const yearMatch = tn.match(/(\d+(?:\.\d+)?)\s*(?:سنة|سنوات|سنتين)/)
      const monthMatch = tn.match(/(\d+(?:\.\d+)?)\s*(?:شهر|أشهر|شهرًا)/)
      const months = yearMatch ? Math.round(Number(yearMatch[1]) * 12) : monthMatch ? Number(monthMatch[1]) : 12
      const principal = all.find((n) => n !== rate && n !== months) ?? all[0]
      const r = loanCalculator({ principal, annualRatePercent: rate, months })
      return `### 🏦 قرض ${fmtNum(principal)} بفائدة ${fmtNum(rate)}% سنويًا على ${months} شهرًا\n\n- **القسط الشهري: ${fmtNum(r.monthlyPayment)}**\n- إجمالي الفوائد: ${fmtNum(r.totalInterest)}\n- المجموع المدفوع: ${fmtNum(r.totalPaid)}\n\n_حساب استرشادي بقسط ثابت دون رسوم أو تأمين._`
    })
  }

  // استثمار مركب
  if (/(استثمار|فائدة مركبة|عائد مركب|investment)/i.test(text)) {
    return attempt(() => {
      const all = numsOf(tn)
      if (!all.length) throw new Error('اكتب رأس المال مثل: استثمار 1000 شهري 100 بعائد 6% لمدة 5 سنوات')
      const pctMatch = tn.match(/(\d+(?:\.\d+)?)\s*%/) || tn.match(/(?:عائد|نسبة|rate)[^\d]{0,12}(\d+(?:\.\d+)?)/i)
      const rate = pctMatch ? Number(pctMatch[1]) : 5
      const monthlyMatch = tn.match(/شهري[^\d]{0,10}(\d+(?:\.\d+)?)/i)
      const monthly = monthlyMatch ? Number(monthlyMatch[1]) : 0
      const yearMatch = tn.match(/(\d+(?:\.\d+)?)\s*(?:سنة|سنوات|سنتين)/)
      const years = yearMatch ? Number(yearMatch[1]) : 1
      const principal = all.find((n) => n !== rate && n !== monthly && n !== years) ?? all[0]
      const r = investmentCalculator({ principal, monthly, annualReturnPercent: rate, years })
      return `### 📈 استثمار مركب (رأس مال ${fmtNum(principal)}${monthly ? ` + ${fmtNum(monthly)}/شهر` : ''} بعائد ${fmtNum(rate)}% لمدة ${fmtNum(years)} سنوات)\n\n- **القيمة المستقبلية: ${fmtNum(r.futureValue)}**\n- المدفوع من جيبك: ${fmtNum(r.contributed)}\n- العائد المركب: ${fmtNum(r.earnings)}\n\n_حساب رياضي بمعدل ثابت — العوائد الفعلية متغيرة وغير مضمونة._`
    })
  }

  // تواريخ: عمر / إضافة أيام / فرق
  const dateTokens = [...tn.matchAll(/\d{4}-\d{2}-\d{2}/g)].map((m) => m[0])
  if (dateTokens.length && /(أضف|إضافة|بعد).*(يوم|أيام)/i.test(text)) {
    return attempt(() => {
      const days = numsOf(tn.replace(/\d{4}-\d{2}-\d{2}/g, ''))[0]
      if (days == null) throw new Error('اكتب عدد الأيام مثل: أضف 30 يوم إلى 2026-01-01')
      const d = addToDate(dateTokens[0], days)
      const pad = (n) => String(n).padStart(2, '0')
      const out = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
      return `### 📅 بعد إضافة ${days} يوم إلى ${dateTokens[0]}\n\n${codeBlock('', out)}`
    })
  }
  if (dateTokens.length === 1 && /(عمر|ولدت|ميلاد|age)/i.test(text)) {
    return attempt(() => {
      const r = ageOn(dateTokens[0], new Date())
      return `### 🎂 العمر\n\n**${r.years} سنة و${r.months} شهر و${r.days} يوم**\n(إجمالي ${r.totalDays} يوم منذ ${dateTokens[0]})`
    })
  }
  if (dateTokens.length >= 2 && /(فرق|بين|diff)/i.test(text)) {
    return attempt(() => {
      const r = dateDifference(dateTokens[0], dateTokens[1])
      return `### 📅 الفرق بين ${dateTokens[0]} و${dateTokens[1]}\n\n**${r.days} يوم** (${r.hours} ساعة) — ${dateTokens[1]} ${r.direction} ${dateTokens[0]}`
    })
  }

  // عدّاد تنازلي (تنسيق مدة)
  if (/(عدّاد تنازلي|countdown)/i.test(text) || (/حوّل/.test(text) && /(ثوانٍ|ثانية|seconds)/.test(text))) {
    return attempt(() => {
      const secs = numsOf(tn)[0]
      if (secs == null) throw new Error('اكتب عدد الثواني مثل: حوّل 3661 ثانية إلى عدّاد')
      return `### ⏱️ العدّاد\n\n${codeBlock('', formatCountdown(secs))}\n\n${Math.floor(secs / 3600)} ساعة و${Math.floor((secs % 3600) / 60)} دقيقة و${secs % 60} ثانية.`
    })
  }

  // Lorem
  if (/lorem|نص وهمي|فقرات وهمية|نص تجريبي/i.test(text)) {
    return attempt(() => {
      const count = numsOf(tn).find((n) => n >= 1 && n <= 100) || 3
      const unit = /فقر|paragraph/i.test(text) ? 'paragraphs' : /كلم|words?/i.test(text) ? 'words' : 'sentences'
      const lang = /إنجليزي|english/i.test(text) ? 'en' : 'ar'
      return `### 📄 نص تجريبي\n\n${generateLorem({ language: lang, unit, count })}`
    })
  }

  // بيانات وهمية
  if (/بيانات وهمية|صفوف وهمية|fake rows|بيانات تجريبية/i.test(text)) {
    return attempt(() => {
      const count = numsOf(tn).find((n) => n >= 1 && n <= 100) || 5
      const rows = generateFakeRows(count)
      const lines = rows.map((r) => `- ${r.name} · ${r.city} · ${r.email} · ${r.phone}`)
      return `### 👥 بيانات وهمية (${rows.length} صفًا)\n\n${lines.join('\n')}\n\n_أسماء وهمية للاختبار فقط — ليست أشخاصًا حقيقيين._`
    })
  }

  // هروب HTML
  if (/(اهرب|escape|إهرب).*(html|أتش تي إم إل)|html.*(اهرب|escape)/i.test(text)) {
    return attempt(() => {
      const payload = afterColon(text) || stripWords(text, ['اهرب', 'إهرب', 'escape', 'html', 'أتش تي إم إل'])
      return `### 🏷️ HTML مُهَرَّب\n\n${codeBlock('html', escapeHtml(payload))}`
    })
  }

  // Markdown إلى HTML
  if (/markdown|ماركداون/i.test(text) && /html/i.test(text)) {
    return attempt(() => {
      const payload = afterColon(text) || text
      return `### 🌐 HTML من Markdown\n\n${codeBlock('html', markdownToHtml(payload))}`
    })
  }

  // اختيار عشوائي / خلط
  if (/(اختر|انتق|اختيار).*(عشوائي|random)|اخلط|shuffle|random pick/i.test(text)) {
    return attempt(() => {
      let payload = afterColon(text)
      if (!payload) {
        const idx = tn.indexOf('من')
        payload = idx >= 0 ? tn.slice(idx + 1) : tn
      }
      const items = payload.split(/[،,\n]/).map((x) => x.trim()).filter(Boolean)
      if (items.length < 2) throw new Error('اكتب خيارات مفصولة بفواصل بعد «:» مثل: اختر عشوائيًا: أحمد، سارة، عمر')
      if (/اخلط|shuffle/i.test(text)) {
        return `### 🔀 بعد الخلط\n\n${shuffleList(items).join('، ')}`
      }
      const count = Math.max(1, Math.min(10, numsOf(tn).find((n) => n >= 1 && n <= items.length) || 1))
      const picked = pickRandomItems(items, count, true)
      return `### 🎲 الاختيار العشوائي\n\n${picked.map((p) => `- ${p}`).join('\n')}`
    })
  }

  // روابط مشاركة واتساب
  if (/(واتساب|whatsapp|wa\.me)/i.test(text)) {
    return attempt(() => {
      const digits = (text.match(/\+?[\d\s-]{7,}/)?.[0] || '').replace(/\D/g, '')
      if (digits.length < 7) throw new Error('اكتب رقم الهاتف مع رمز الدولة مثل 970599000000')
      const msgMatch = text.match(/(?:نص|رسالة|text)[:：]\s*(.+)/i)
      const msg = msgMatch ? msgMatch[1].trim() : ''
      const link = `https://wa.me/${digits}${msg ? `?text=${encodeURIComponent(msg)}` : ''}`
      return `### 💬 رابط واتساب\n\n${codeBlock('', link)}`
    })
  }

  // تحويلات حالة النص
  const caseModes = [
    [/أحرف كبيرة|uppercase|toUpper/i, 'upper', 'أحرف كبيرة'],
    [/أحرف صغيرة|lowercase|toLower/i, 'lower', 'أحرف صغيرة'],
    [/بداية كل كلمة كبيرة|title case/i, 'title', 'بداية كل كلمة كبيرة'],
  ]
  for (const [re, mode, label] of caseModes) {
    if (re.test(text) && /(حوّل|حوّل|convert|اجعل)/i.test(text)) {
      return attempt(() => {
        const payload = afterColon(text) || stripWords(text, ['حوّل', 'اجعل', 'النص', 'إلى', label])
        if (!payload) throw new Error('ألصق النص بعد «:»')
        return `### 🔤 ${label}\n\n${codeBlock('', transformText(payload, mode))}`
      })
    }
  }

  // slug / snake / kebab / camel / pascal
  const slugModes = [
    [/snake/i, 'snake'],
    [/kebab/i, 'kebab'],
    [/camel/i, 'camel'],
    [/pascal/i, 'pascal'],
    [/slug|رابط صديق|رابط قصير|seo/i, 'slug'],
  ]
  for (const [re, mode] of slugModes) {
    if (re.test(text) && /(حوّل|حوّل|convert|اجعل|أنشئ)/i.test(text)) {
      return attempt(() => {
        const payload = afterColon(text) || stripWords(text, ['حوّل', 'اجعل', 'أنشئ', 'إلى', 'slug', 'snake_case', 'kebab-case', 'camelCase', 'PascalCase', 'النص', 'رابط صديق'])
        if (!payload) throw new Error('ألصق النص بعد «:»')
        return `### 🔗 ${mode}\n\n${codeBlock('', transformText(payload, mode))}`
      })
    }
  }

  // تحليل نص / عدّ كلمات
  if (/(عدّ|احسب|حلّل|تحليل|عدد).*(كلمات|حروف|نص)|word count|count words|عدد الكلمات/i.test(text)) {
    return attempt(() => {
      let payload = afterColon(text)
      if (!payload) {
        payload = stripWords(text, ['عدّ', 'احسب', 'حلّل', 'تحليل', 'عدد الكلمات', 'عدد الحروف', 'كلمات النص', 'حروف النص', 'في النص التالي', 'النص التالي', 'word count', 'count words', 'words in', 'the text'])
      }
      if (payload.length < 2) return null
      const a = analyzeText(payload)
      const top = a.topWords.slice(0, 5).map((t) => `${t.word} ×${t.count}`).join('، ') || '—'
      return `### 📝 تحليل النص\n\n- **الكلمات:** ${a.words} · **الحروف:** ${a.characters} (بدون مسافات ${a.charactersNoSpaces})\n- **الأسطر:** ${a.lines} · **الجمل:** ${a.sentences} · كلمات فريدة ${a.uniqueWords}\n- **وقت القراءة:** ${a.readingMinutes} دقيقة · **وقت الكلام:** ${a.speakingMinutes} دقيقة\n- **متوسط كلمات الجملة:** ${a.averageSentenceWords}\n- **الأكثر تكرارًا:** ${top}`
    })
  }

  return null
}
