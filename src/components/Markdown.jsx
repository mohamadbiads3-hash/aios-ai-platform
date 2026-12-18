import { Children, isValidElement, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from './Icon'
import QuizCard from './QuizCard'
import FlashCards from './FlashCards'
import LessonCard from './LessonCard'

/* ── أدوات ─────────────────────────────────────────────────── */

const KW = 'const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|class|extends|import|export|from|default|async|await|try|catch|finally|throw|typeof|instanceof|in|of|this|super|yield|def|elif|lambda|pass|with|as|and|or|not|None|True|False|null|undefined|true|false|void|public|private|static|interface|type|enum|struct|func|package|using|namespace|print|echo'

const TOKEN_RE = new RegExp(
  '(\\/\\/[^\\n]*|#[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/|<!--[\\s\\S]*?-->)|("(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|`(?:\\\\.|[^`\\\\])*`)|\\b(\\d+(?:\\.\\d+)?)\\b|(\\b[A-Za-z_$][\\w$]*\\b)(?=\\s*\\()|(\\b(?:' + KW + ')\\b)',
  'g',
)

function highlight(code) {
  const out = []
  let last = 0
  let m
  let key = 0
  TOKEN_RE.lastIndex = 0
  while ((m = TOKEN_RE.exec(code))) {
    if (m.index > last) out.push(code.slice(last, m.index))
    const [full, com, str, num, fn, kw] = m
    let cls = null
    if (com) cls = 'tok-com'
    else if (str) cls = 'tok-str'
    else if (num) cls = 'tok-num'
    else if (fn) cls = 'tok-fn'
    else if (kw) cls = 'tok-kw'
    if (cls) out.push(<span key={`t${key++}`} className={cls}>{full}</span>)
    else out.push(full)
    last = m.index + full.length
    if (full === '') break
  }
  if (last < code.length) out.push(code.slice(last))
  return out
}

/* ── كتلة كود ──────────────────────────────────────────────── */

function CodeBlock({ lang, code, streaming }) {
  const [copied, setCopied] = useState(false)
  const [running, setRunning] = useState(false)
  const isHtml = /^(html|xml|svg)$/.test(lang) || /^\s*<(!doctype|html)/i.test(code)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch { /* ignore */ }
  }

  const mount = document.getElementById('app-shell') || document.body

  return (
    <div className="my-3 rounded-2xl overflow-hidden border border-black/10 bg-[#ffffff]/90">
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-black/[0.05] border-b border-black/[0.08]">
        <span className="text-[11px] tracking-wide text-slate-500 font-mono uppercase ltr">{lang || 'code'}</span>
        <div className="flex items-center gap-1">
          {isHtml && (
            <button
              onClick={() => setRunning(true)}
              className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg text-emerald-700 hover:bg-emerald-400/10 transition-colors"
            >
              <Icon name="Play" size={12} /> تشغيل
            </button>
          )}
          <button
            onClick={copy}
            className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg text-slate-700 hover:bg-black/[0.06] transition-colors"
          >
            <Icon name={copied ? 'Check' : 'Copy'} size={12} /> {copied ? 'تم النسخ' : 'نسخ'}
          </button>
        </div>
      </div>
      <pre className="codeblock p-3 overflow-x-auto scroll-thin max-h-[440px] overflow-y-auto text-slate-800">
        <code>{highlight(code)}{streaming ? <span className="caret" /> : null}</code>
      </pre>
      {running && createPortal(
        <div className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 anim-fade" onClick={() => setRunning(false)}>
          <div
            className="glass rounded-2xl w-full max-w-5xl h-[82vh] flex flex-col overflow-hidden anim-pop"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-black/10 shrink-0">
              <span className="text-sm font-semibold text-slate-800">تنفيذ مباشر للكود</span>
              <button onClick={() => setRunning(false)} className="p-1.5 rounded-lg hover:bg-black/[0.06] text-slate-500">
                <Icon name="X" size={16} />
              </button>
            </div>
            <iframe title="preview" className="flex-1 w-full bg-white" sandbox="allow-scripts allow-forms allow-modals allow-popups" srcDoc={code} />
          </div>
        </div>,
        mount,
      )}
    </div>
  )
}

/* ── التنسيق داخل السطر ────────────────────────────────────── */

const INLINE_RE = /(!\[[^\]]*\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*|\[[^\]]+\]\([^)]+\)|~~[^~]+~~)/g

function inlineNodes(text, keyBase = 'i') {
  const parts = String(text).split(INLINE_RE).filter((p) => p !== undefined && p !== '')
  return parts.map((p, i) => {
    const key = `${keyBase}${i}`
    if (p.startsWith('`') && p.endsWith('`') && p.length > 2) {
      return <code key={key} className="inline">{p.slice(1, -1)}</code>
    }
    if (p.startsWith('**') && p.endsWith('**') && p.length > 4) {
      return <strong key={key}>{p.slice(2, -2)}</strong>
    }
    if (p.startsWith('~~') && p.endsWith('~~') && p.length > 4) {
      return <span key={key} className="line-through text-slate-500">{p.slice(2, -2)}</span>
    }
    if (p.startsWith('*') && p.endsWith('*') && p.length > 2) {
      return <em key={key}>{p.slice(1, -1)}</em>
    }
    if (p.startsWith('![')) {
      const img = p.match(/^!\[([^\]]*)\]\(([^)]+)\)$/)
      if (img && /^(https?:|data:image\/)/i.test(img[2])) {
        return (
          <span key={key} className="my-2 block">
            <img src={img[2]} alt={img[1] || ''} loading="lazy" className="max-h-64 w-auto max-w-full rounded-xl border border-black/10 object-cover" />
            {img[1] && <span className="mt-1 block text-center text-[10px] text-slate-500">{img[1]}</span>}
          </span>
        )
      }
    }
    const link = p.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
    if (link) {
      return <a key={key} href={link[2]} target="_blank" rel="noreferrer noopener">{link[1]}</a>
    }
    return <span key={key}>{p}</span>
  })
}

/* ── تحليل الكتل ───────────────────────────────────────────── */

function splitBlocks(text) {
  const blocks = []
  const fence = /```([a-zA-Z0-9+#._-]*)[ \t]*\n?([\s\S]*?)(```|$)/g
  let last = 0
  let m
  while ((m = fence.exec(text))) {
    if (m.index > last) blocks.push({ type: 'text', content: text.slice(last, m.index) })
    blocks.push({ type: 'code', lang: (m[1] || '').toLowerCase(), content: m[2], streaming: !m[3] })
    last = m.index + m[0].length
    if (!m[3]) break
    if (m[0].length === 0) break
  }
  if (last < text.length) blocks.push({ type: 'text', content: text.slice(last) })
  return blocks
}

function renderTextBlock(content, kp) {
  const lines = String(content).split('\n')
  const nodes = []
  let idx = 0
  let list = null
  let listOrdered = false

  const flushList = () => {
    if (!list) return
    const Tag = listOrdered ? 'ol' : 'ul'
    nodes.push(<Tag key={`${kp}-l${idx++}`}>{list}</Tag>)
    list = null
  }

  const isTableRow = (s) => /^\s*\|.*\|\s*$/.test(s)

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const line = raw.replace(/\s+$/, '')
    const t = line.trim()

    if (!t) { flushList(); continue }

    // جدول
    if (isTableRow(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      flushList()
      const header = line.split('|').slice(1, -1).map((c) => c.trim())
      const rows = []
      let j = i + 2
      while (j < lines.length && isTableRow(lines[j])) {
        rows.push(lines[j].split('|').slice(1, -1).map((c) => c.trim()))
        j++
      }
      nodes.push(
        <div key={`${kp}-t${idx++}`} className="overflow-x-auto scroll-thin my-2">
          <table>
            <thead><tr>{header.map((h, hi) => <th key={hi}>{inlineNodes(h, `${kp}h${hi}`)}</th>)}</tr></thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>{r.map((c, ci) => <td key={ci}>{inlineNodes(c, `${kp}c${ri}_${ci}`)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      i = j - 1
      continue
    }

    const h = t.match(/^(#{1,6})\s+(.*)$/)
    if (h) {
      flushList()
      const level = Math.min(h[1].length, 4)
      const Tag = `h${level}`
      nodes.push(<Tag key={`${kp}-h${idx++}`}>{inlineNodes(h[2], `${kp}hh${idx}`)}</Tag>)
      continue
    }

    if (/^([-*_])\1{2,}$/.test(t)) { flushList(); nodes.push(<hr key={`${kp}-r${idx++}`} />); continue }

    if (t.startsWith('> ')) {
      flushList()
      nodes.push(<blockquote key={`${kp}-q${idx++}`}>{inlineNodes(t.slice(2), `${kp}q${idx}`)}</blockquote>)
      continue
    }

    const ul = line.match(/^\s*[-*+]\s+(.*)$/)
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/)
    if (ul || ol) {
      const ordered = !!ol
      if (list && listOrdered !== ordered) flushList()
      listOrdered = ordered
      if (!list) list = []
      list.push(<li key={`${kp}-li${idx++}`}>{inlineNodes((ul || ol)[1], `${kp}li${idx}`)}</li>)
      continue
    }

    flushList()
    nodes.push(<p key={`${kp}-p${idx++}`}>{inlineNodes(t, `${kp}p${idx}`)}</p>)
  }
  flushList()
  return nodes
}

/* ── المكوّن ───────────────────────────────────────────────── */

export default function Markdown({ text, streaming = false }) {
  const blocks = useMemo(() => splitBlocks(String(text || '')), [text])

  return (
    <div className="md">
      {blocks.map((b, i) => {
        if (b.type === 'code') {
          if (b.lang === 'quiz') return <QuizCard key={i} raw={b.content} streaming={b.streaming} />
          if (b.lang === 'flashcards') return <FlashCards key={i} raw={b.content} streaming={b.streaming} />
          if (b.lang === 'lesson') return <LessonCard key={i} raw={b.content} />
          return <CodeBlock key={i} lang={b.lang} code={b.content} streaming={b.streaming && streaming} />
        }
        return <div key={i}>{renderTextBlock(b.content, `b${i}-`)}</div>
      })}
      {streaming && (String(text).match(/```/g) || []).length % 2 === 0 ? <span className="caret" /> : null}
    </div>
  )
}

export { CodeBlock }
