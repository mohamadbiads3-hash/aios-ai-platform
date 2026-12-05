import { useCallback, useEffect, useRef, useState } from 'react'

/* ── القراءة الصوتية (Text To Speech) ─────────────────────────── */

let cachedVoices = []

function loadVoices() {
  if (typeof window === 'undefined' || !window.speechSynthesis) return []
  const v = window.speechSynthesis.getVoices() || []
  if (v.length) cachedVoices = v
  return cachedVoices
}

export function arabicVoice() {
  const voices = loadVoices()
  return (
    voices.find((v) => /ar[-_]SA/i.test(v.lang)) ||
    voices.find((v) => /^ar/i.test(v.lang)) ||
    null
  )
}

export function ttsSupported() {
  return typeof window !== 'undefined' && !!window.speechSynthesis
}

/** ينطق نصاً عربياً بعد تنظيف تنسيقات Markdown. */
export function speak(text, { onEnd } = {}) {
  if (!ttsSupported()) return false
  const clean = String(text || '')
    .replace(/```[\s\S]*?```/g, ' كود برمجي. ')
    .replace(/[#*_>`]/g, '')
    .replace(/\[(.*?)\]\(.*?\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  if (!clean) return false
  window.speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(clean.slice(0, 4000))
  const v = arabicVoice()
  if (v) u.voice = v
  u.lang = v?.lang || 'ar-SA'
  u.rate = 1
  u.pitch = 1
  u.onend = () => onEnd?.()
  u.onerror = () => onEnd?.()
  window.speechSynthesis.speak(u)
  return true
}

export function stopSpeaking() {
  if (ttsSupported()) window.speechSynthesis.cancel()
}

export function useSpeaking() {
  const [speaking, setSpeaking] = useState(false)
  const say = useCallback((text) => {
    setSpeaking(true)
    const ok = speak(text, { onEnd: () => setSpeaking(false) })
    if (!ok) setSpeaking(false)
    return ok
  }, [])
  const stop = useCallback(() => { stopSpeaking(); setSpeaking(false) }, [])
  useEffect(() => () => stopSpeaking(), [])
  return { speaking, say, stop }
}

/* ── الإدخال الصوتي (Speech To Text) ──────────────────────────── */

export function useRecognition(lang = 'ar-SA') {
  const [supported, setSupported] = useState(false)
  const [listening, setListening] = useState(false)
  const [error, setError] = useState('')
  const recRef = useRef(null)
  const keepRef = useRef(false)

  useEffect(() => {
    if (typeof window === 'undefined') return
    setSupported(!!(window.SpeechRecognition || window.webkitSpeechRecognition))
    loadVoices()
    if (window.speechSynthesis) {
      window.speechSynthesis.onvoiceschanged = () => loadVoices()
    }
  }, [])

  const stop = useCallback(() => {
    keepRef.current = false
    try { recRef.current?.stop() } catch { /* ignore */ }
    setListening(false)
  }, [])

  const start = useCallback((onText) => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SR) { setError('المتصفح لا يدعم الإدخال الصوتي'); return false }
    try { recRef.current?.abort() } catch { /* ignore */ }
    const rec = new SR()
    rec.lang = lang
    rec.continuous = false
    rec.interimResults = true
    rec.onstart = () => { setListening(true); setError('') }
    rec.onresult = (e) => {
      let final = ''
      let interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]
        if (r.isFinal) final += r[0].transcript
        else interim += r[0].transcript
      }
      onText?.({ final, interim, done: !!final })
    }
    rec.onerror = (e) => {
      setListening(false)
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') setError('يجب السماح باستخدام الميكروفون')
      else if (e.error === 'no-speech') setError('لم أسمع صوتاً، حاول مرة أخرى')
      else setError('تعذّر الإدخال الصوتي')
    }
    rec.onend = () => setListening(false)
    recRef.current = rec
    try { rec.start(); return true } catch { setError('تعذّر بدء الميكروفون'); return false }
  }, [lang])

  useEffect(() => () => { try { recRef.current?.abort() } catch { /* ignore */ } }, [])

  return { supported, listening, error, start, stop }
}
