import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  MoonStar, Sun, Moon, Home, BookOpen, Clock, Heart, Sparkles, Compass, Hand,
  Play, Pause, Search, Bookmark, RotateCcw, MapPin, Bell, BellOff, Check, X,
  ChevronLeft, ChevronRight, Navigation, Sunrise, Sunset, CloudSun, Copy,
  CalendarDays, Timer, Info, Target, Quote, Trash2, Volume2, Star, SkipForward,
} from 'lucide-react'
import {
  SURAH_NAMES, AZKAR, AZKAR_CATEGORIES, DUAS, DUA_CATEGORIES, TASBIH_ADHKAR,
  DAILY_VERSES, DAILY_HADITHS, PRAYER_KEYS, PRAYER_METHODS,
} from './islamic/data'

// ── أدوات مساعدة ─────────────────────────────────────────────────────────────
function readLS(key, fallback) {
  try {
    const r = localStorage.getItem(key)
    return r != null ? JSON.parse(r) : fallback
  } catch { return fallback }
}
function useLS(key, initial) {
  const [value, setValue] = useState(() => readLS(key, initial))
  const set = useCallback((val) => {
    setValue((prev) => {
      const next = typeof val === 'function' ? val(prev) : val
      try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* ignore */ }
      return next
    })
  }, [key])
  return [value, set]
}
const fmtNum = (n) => Number(n || 0).toLocaleString('ar-EG')
const pad2 = (n) => String(n).padStart(2, '0')
function dateKey(d = new Date()) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` }
function format12(hhmm) {
  if (!hhmm) return '—'
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm)
  if (!m) return hhmm
  let h = parseInt(m[1], 10)
  const min = m[2]
  const period = h >= 12 ? 'م' : 'ص'
  h = h % 12 === 0 ? 12 : h % 12
  return `${h}:${min} ${period}`
}
function parseTimeToday(hhmm, base = new Date()) {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || '')
  if (!m) return null
  const d = new Date(base)
  d.setHours(parseInt(m[1], 10), parseInt(m[2], 10), 0, 0)
  return d
}
function formatCountdown(ms) {
  if (ms == null || ms < 0) ms = 0
  const s = Math.floor(ms / 1000)
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
  return `${pad2(h)}:${pad2(m)}:${pad2(sec)}`
}
function hijriToday() {
  try {
    return new Intl.DateTimeFormat('ar-u-ca-islamic', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date())
  } catch { return '' }
}
function normalizeArabic(str) {
  return (str || '')
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/[إأآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .toLowerCase().trim()
}
function incrementText(s) { return s } // إبقاء الدالة للتوافق
void incrementText

// ── خطاف مواقيت الصلاة ───────────────────────────────────────────────────────
const FALLBACK_TIMINGS = { Fajr: '05:00', Sunrise: '06:22', Dhuhr: '12:20', Asr: '15:40', Maghrib: '18:24', Isha: '19:52' }

function beep() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) return
    const ctx = new Ctx()
    ;[0, 0.4, 0.8].forEach((t, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = i === 2 ? 660 : 880
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + t)
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + t + 0.05)
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.35)
      osc.connect(gain); gain.connect(ctx.destination)
      osc.start(ctx.currentTime + t); osc.stop(ctx.currentTime + t + 0.4)
    })
  } catch { /* ignore */ }
}

function usePrayerTimes() {
  const [method, setMethodLS] = useLS('noor_prayer_method', 4)
  const [coords, setCoordsLS] = useLS('noor_coords', { lat: 21.3891, lng: 39.8579, label: 'مكة المكرمة' })
  const [notifyOn, setNotifyOn] = useLS('noor_notify', false)
  const [pt, setPt] = useState({ timings: FALLBACK_TIMINGS, hijri: null, source: 'fallback' })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [locating, setLocating] = useState(false)
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const d = new Date()
      const ds = `${pad2(d.getDate())}-${pad2(d.getMonth() + 1)}-${d.getFullYear()}`
      const url = `https://api.aladhan.com/v1/timings/${ds}?latitude=${coords.lat}&longitude=${coords.lng}&method=${method}`
      const res = await fetch(url)
      const json = await res.json()
      if (res.ok && json?.data?.timings) {
        const hj = json.data.date?.hijri
        setPt({
          timings: json.data.timings,
          hijri: hj ? { day: hj.day, monthAr: hj.month?.ar || hj.month?.en, year: hj.year } : null,
          source: 'api',
        })
        setError('')
      } else throw new Error('bad response')
    } catch {
      setError('تعذّر جلب المواقيت من الشبكة — تُعرض مواقيت تقريبية لمكة المكرمة')
      setPt((prev) => (prev.source === 'api' ? prev : { timings: FALLBACK_TIMINGS, hijri: null, source: 'fallback' }))
    } finally { setLoading(false) }
  }, [coords.lat, coords.lng, method])

  useEffect(() => { load() }, [load])

  const locate = useCallback(() => {
    if (!navigator.geolocation) { setError('المتصفح لا يدعم تحديد الموقع'); return }
    setLocating(true); setError('')
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude: lat, longitude: lng } = pos.coords
        let label = 'موقعك الحالي'
        try {
          const r = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=ar`)
          const j = await r.json()
          label = j.city || j.locality || j.principalSubdivision || label
        } catch { /* الاسم الافتراضي يكفي */ }
        setCoordsLS({ lat, lng, label })
        setLocating(false)
      },
      () => { setLocating(false); setError('تعذّر تحديد موقعك — تأكد من منح إذن الموقع، أو اختر مدينة من الإعدادات') },
      { timeout: 10000, maximumAge: 300000 },
    )
  }, [setCoordsLS])

  const derived = useMemo(() => {
    const base = new Date(now)
    const list = PRAYER_KEYS.map((p) => {
      const t = pt.timings[p.key]
      return { ...p, time: t, date: parseTimeToday(t, base) }
    }).filter((p) => p.date)
    let next = list.find((p) => p.date.getTime() > now) || null
    let prev = null
    for (const p of list) if (p.date.getTime() <= now) prev = p
    let nextDate = next?.date || null
    if (!next) {
      const fajr = list.find((p) => p.key === 'Fajr')
      if (fajr) {
        nextDate = new Date(fajr.date); nextDate.setDate(nextDate.getDate() + 1)
        next = { ...fajr, date: nextDate, tomorrow: true }
      }
    }
    const remaining = nextDate ? nextDate.getTime() - now : null
    let progress = 0
    if (next && prev && nextDate) {
      const span = nextDate.getTime() - prev.date.getTime()
      progress = span > 0 ? Math.min(1, Math.max(0, (now - prev.date.getTime()) / span)) : 0
    }
    return { list, next, prev, remaining, progress }
  }, [pt, now])

  // تنبيه عند دخول وقت الصلاة
  const notifiedRef = useRef('')
  useEffect(() => {
    if (!notifyOn || !derived.next || derived.remaining == null) return
    if (derived.remaining <= 1500 && derived.remaining >= 0) {
      const key = `${dateKey()}|${derived.next.key}|${derived.next.date?.getTime()}`
      if (notifiedRef.current !== key) {
        notifiedRef.current = key
        beep()
        try {
          if ('Notification' in window && Notification.permission === 'granted') {
            new Notification(`حان الآن وقت صلاة ${derived.next.name}`, { body: 'تقبّل الله منك صلاتك', silent: true })
          }
        } catch { /* ignore */ }
        try { navigator.vibrate?.([200, 100, 200]) } catch { /* ignore */ }
      }
    }
  }, [notifyOn, derived.next, derived.remaining])

  const toggleNotify = useCallback(async () => {
    if (!notifyOn) {
      try {
        if ('Notification' in window && Notification.permission === 'default') {
          await Notification.requestPermission()
        }
      } catch { /* ignore */ }
    }
    setNotifyOn(!notifyOn)
  }, [notifyOn, setNotifyOn])

  return {
    pt, loading, error, coords, method,
    setMethod: (m) => setMethodLS(m),
    locate, locating, now, notifyOn, toggleNotify,
    ...derived,
  }
}

// ── القبلة ────────────────────────────────────────────────────────────────────
const KAABA = { lat: 21.422487, lng: 39.826206 }
function qiblaBearing(lat, lng) {
  const toRad = (d) => (d * Math.PI) / 180
  const phi1 = toRad(lat), phi2 = toRad(KAABA.lat), dl = toRad(KAABA.lng - lng)
  const y = Math.sin(dl)
  const x = Math.cos(phi1) * Math.tan(phi2) - Math.sin(phi1) * Math.cos(dl)
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}
function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371
  const toRad = (d) => (d * Math.PI) / 180
  const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}

// ── أيقونات الصلوات ────────────────────────────────────────────────────────────
function PrayerIcon({ prayerKey, size = 18 }) {
  const cls = 'shrink-0'
  if (prayerKey === 'Fajr') return <Sunrise size={size} className={cls} />
  if (prayerKey === 'Sunrise') return <Sun size={size} className={cls} />
  if (prayerKey === 'Dhuhr') return <Sun size={size} className={cls} />
  if (prayerKey === 'Asr') return <CloudSun size={size} className={cls} />
  if (prayerKey === 'Maghrib') return <Sunset size={size} className={cls} />
  return <Moon size={size} className={cls} />
}

const NAV = [
  { key: 'home', label: 'الرئيسية', icon: Home },
  { key: 'quran', label: 'القرآن الكريم', short: 'القرآن', icon: BookOpen },
  { key: 'prayer', label: 'مواقيت الصلاة', short: 'الصلاة', icon: Clock },
  { key: 'azkar', label: 'الأذكار', icon: Sparkles },
  { key: 'duas', label: 'الأدعية', icon: Heart },
  { key: 'tasbih', label: 'السبحة', icon: Hand },
  { key: 'qibla', label: 'القبلة', icon: Compass },
]
const TAB_TITLES = {
  home: 'الرئيسية', quran: 'القرآن الكريم', prayer: 'مواقيت الصلاة',
  azkar: 'الأذكار', duas: 'الأدعية', tasbih: 'السبحة الإلكترونية', qibla: 'اتجاه القبلة',
}

const FALLBACK_SURAHS = {
  1: [
    ['بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ', 1], ['ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَٰلَمِينَ', 2],
    ['ٱلرَّحْمَٰنِ ٱلرَّحِيمِ', 3], ['مَٰلِكِ يَوْمِ ٱلدِّينِ', 4],
    ['إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ', 5], ['ٱهْدِنَا ٱلصِّرَٰطَ ٱلْمُسْتَقِيمَ', 6],
    ['صِرَٰطَ ٱلَّذِينَ أَنْعَمْتَ عَلَيْهِمْ غَيْرِ ٱلْمَغْضُوبِ عَلَيْهِمْ وَلَا ٱلضَّآلِّينَ', 7],
  ],
  112: [
    ['قُلْ هُوَ ٱللَّهُ أَحَدٌ', 6222], ['ٱللَّهُ ٱلصَّمَدُ', 6223],
    ['لَمْ يَلِدْ وَلَمْ يُولَدْ', 6224], ['وَلَمْ يَكُن لَّهُۥ كُفُوًا أَحَدٌ', 6225],
  ],
  113: [
    ['قُلْ أَعُوذُ بِرَبِّ ٱلْفَلَقِ', 6226], ['مِن شَرِّ مَا خَلَقَ', 6227],
    ['وَمِن شَرِّ غَاسِقٍ إِذَا وَقَبَ', 6228], ['وَمِن شَرِّ ٱلنَّفَّٰثَٰتِ فِى ٱلْعُقَدِ', 6229],
    ['وَمِن شَرِّ حَاسِدٍ إِذَا حَسَدَ', 6230],
  ],
  114: [
    ['قُلْ أَعُوذُ بِرَبِّ ٱلنَّاسِ', 6231], ['مَلِكِ ٱلنَّاسِ', 6232], ['إِلَٰهِ ٱلنَّاسِ', 6233],
    ['مِن شَرِّ ٱلْوَسْوَاسِ ٱلْخَنَّاسِ', 6234], ['ٱلَّذِى يُوَسْوِسُ فِى صُدُورِ ٱلنَّاسِ', 6235],
    ['مِنَ ٱلْجِنَّةِ وَٱلنَّاسِ', 6236],
  ],
}
const BISMILLAH = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ'

// ════════════════════════════════════════════════════════════════════════════
//  المكوّن الرئيسي
// ════════════════════════════════════════════════════════════════════════════
export default function App() {
  const [tab, setTab] = useState('home')
  const [dark, setDark] = useLS('noor_dark', true)
  const prayer = usePrayerTimes()
  const [azkarCounts, setAzkarCounts] = useLS('noor_azkar_counts', {})
  const [quranTarget, setQuranTarget] = useState(null)
  const [toast, setToast] = useState(null)
  const toastTimer = useRef(null)

  const notify = useCallback((text) => {
    setToast({ text, id: Date.now() })
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 2600)
  }, [])

  // صلوات اليوم المنجزة
  const todayStr = dateKey(new Date(prayer.now))
  const [donePrayers, setDonePrayers] = useLS(`noor_done_${todayStr}`, [])
  const toggleDone = (key) => {
    setDonePrayers((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))
  }

  const goQuran = (surah, ayah) => { setQuranTarget({ surah, ayah: ayah || null, ts: Date.now() }); setTab('quran') }

  const hijri = prayer.pt.hijri
    ? `${fmtNum(prayer.pt.hijri.day)} ${prayer.pt.hijri.monthAr} ${fmtNum(prayer.pt.hijri.year)} هـ`
    : hijriToday()

  return (
    <div dir="rtl" className={`islamic-app ${dark ? '' : 'light'} h-[100dvh] w-full flex overflow-hidden`}>
      {/* الشريط الجانبي — الشاشات الكبيرة */}
      <aside className="hidden md:flex w-64 shrink-0 flex-col gap-1.5 p-4 border-l border-white/10" style={{ borderColor: 'var(--ia-border-soft)' }}>
        <div className="flex items-center gap-3 px-2 pt-2 pb-5">
          <div className="w-12 h-12 rounded-2xl flex items-center justify-center ia-btn-gold shrink-0">
            <MoonStar size={26} />
          </div>
          <div>
            <div className="text-2xl font-black leading-6">نُور</div>
            <div className="text-[11px] ia-muted font-semibold">التطبيق الإسلامي الشامل</div>
          </div>
        </div>
        <nav className="flex flex-col gap-1">
          {NAV.map((n) => (
            <button key={n.key} onClick={() => setTab(n.key)} className={`ia-navitem ${tab === n.key ? 'ia-navitem-on' : ''}`}>
              <n.icon size={19} />
              <span>{n.label}</span>
              {tab === n.key && <ChevronLeft size={15} className="mr-auto" />}
            </button>
          ))}
        </nav>
        <div className="mt-auto ia-card ia-pattern p-4">
          <p className="quran-text text-[17px] leading-[1.9] text-center">أَلَا بِذِكْرِ ٱللَّهِ تَطْمَئِنُّ ٱلْقُلُوبُ</p>
          <p className="text-center text-[11px] ia-muted mt-1">سورة الرعد: ٢٨</p>
        </div>
        <p className="text-center text-[11px] ia-muted pt-1">تقبّل الله طاعاتكم</p>
      </aside>

      {/* العمود الرئيسي */}
      <div className="flex-1 min-w-0 flex flex-col h-full">
        <header className="shrink-0 flex items-center gap-3 px-4 md:px-6 py-3 border-b" style={{ borderColor: 'var(--ia-border-soft)', background: 'var(--ia-card)', backdropFilter: 'blur(10px)' }}>
          <div className="md:hidden w-9 h-9 rounded-xl flex items-center justify-center ia-btn-gold shrink-0">
            <MoonStar size={20} />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg md:text-xl font-extrabold leading-6 truncate">{TAB_TITLES[tab]}</h1>
            <p className="text-[11px] ia-muted truncate hidden sm:block">{hijri}</p>
          </div>
          <div className="mr-auto flex items-center gap-2">
            {prayer.next && (
              <button onClick={() => setTab('prayer')} className="ia-chip !py-1.5 hidden sm:inline-flex" title="وقت الصلاة القادمة">
                <Clock size={14} className="ia-gold" />
                <span className="text-inherit">{prayer.next.name} بعد <span dir="ltr" className="font-mono font-bold">{formatCountdown(prayer.remaining)}</span></span>
              </button>
            )}
            <button onClick={() => setDark(!dark)} className="ia-chip !p-2.5 !rounded-xl" title={dark ? 'الوضع النهاري' : 'الوضع الليلي'} aria-label="تبديل المظهر">
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          </div>
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto scroll-thin">
          <div key={tab} className="anim-fade max-w-5xl mx-auto px-4 md:px-6 py-5 pb-28 md:pb-10">
            {tab === 'home' && (
              <HomeSection
                prayer={prayer} hijri={hijri} azkarCounts={azkarCounts}
                donePrayers={donePrayers} toggleDone={toggleDone}
                onGo={setTab} onQuran={goQuran} notify={notify}
              />
            )}
            {tab === 'quran' && <QuranSection target={quranTarget} notify={notify} />}
            {tab === 'prayer' && (
              <PrayerSection prayer={prayer} hijri={hijri} donePrayers={donePrayers} toggleDone={toggleDone} notify={notify} />
            )}
            {tab === 'azkar' && <AzkarSection counts={azkarCounts} setCounts={setAzkarCounts} notify={notify} />}
            {tab === 'duas' && <DuasSection notify={notify} />}
            {tab === 'tasbih' && <TasbihSection notify={notify} />}
            {tab === 'qibla' && <QiblaSection prayer={prayer} notify={notify} />}
          </div>
        </main>

        {/* شريط التنقل السفلي — الهواتف */}
        <nav className="md:hidden shrink-0 border-t pb-[env(safe-area-inset-bottom,0px)]" style={{ borderColor: 'var(--ia-border-soft)', background: 'var(--ia-card)', backdropFilter: 'blur(12px)' }}>
          <div className="flex">
            {NAV.filter((n) => n.key !== 'qibla').map((n) => (
              <button key={n.key} onClick={() => setTab(n.key)} className={`flex-1 flex flex-col items-center gap-0.5 py-2 transition-colors ${tab === n.key ? 'ia-gold' : 'ia-muted'}`}>
                <n.icon size={20} />
                <span className="text-[9.5px] font-bold">{n.short || n.label}</span>
                <span className={`h-1 w-5 rounded-full ${tab === n.key ? 'ia-btn-gold' : 'bg-transparent'}`} />
              </button>
            ))}
          </div>
        </nav>
      </div>

      {toast && (
        <div key={toast.id} className="fixed z-[90] left-1/2 -translate-x-1/2 bottom-24 md:bottom-8 anim-pop">
          <div className="flex items-center gap-2 px-4 py-2.5 rounded-2xl ia-btn-gold text-sm shadow-2xl whitespace-nowrap">
            <Check size={16} /> {toast.text}
          </div>
        </div>
      )}
    </div>
  )
}

// ── قصاصة نسخ ────────────────────────────────────────────────────────────────
async function copyText(text, notify, msg = 'تم النسخ بنجاح') {
  try {
    await navigator.clipboard.writeText(text)
    notify(msg)
  } catch {
    try {
      const ta = document.createElement('textarea')
      ta.value = text; document.body.appendChild(ta); ta.select()
      document.execCommand('copy'); document.body.removeChild(ta)
      notify(msg)
    } catch { notify('تعذّر النسخ') }
  }
}

// ════════════════════════════════════════════════════════════════════════════
//  الصفحة الرئيسية
// ════════════════════════════════════════════════════════════════════════════
function HomeSection({ prayer, hijri, azkarCounts, donePrayers, toggleDone, onGo, onQuran, notify }) {
  const nowDate = new Date(prayer.now)
  const hour = nowDate.getHours()
  const greeting = hour >= 5 && hour < 12 ? 'صباح الخير' : hour >= 12 && hour < 17 ? 'طاب يومك' : hour >= 17 && hour < 21 ? 'مساء الخير' : 'ليلة مباركة'
  const gregorian = (() => {
    try { return new Intl.DateTimeFormat('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(nowDate) } catch { return '' }
  })()
  const dayIndex = Math.floor((nowDate - new Date(nowDate.getFullYear(), 0, 0)) / 86400000)
  const verse = DAILY_VERSES[dayIndex % DAILY_VERSES.length]
  const hadith = DAILY_HADITHS[dayIndex % DAILY_HADITHS.length]
  const lastRead = readLS('noor_last_read', null)

  const azkarProgress = useMemo(() => {
    const todays = AZKAR.filter((z) => z.cat === 'morning' || z.cat === 'evening')
    const total = todays.reduce((s, z) => s + z.repeat, 0)
    const done = todays.reduce((s, z) => s + Math.min(azkarCounts[z.id] || 0, z.repeat), 0)
    return total ? Math.round((done / total) * 100) : 0
  }, [azkarCounts])

  const obligatory = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']
  const doneCount = obligatory.filter((k) => donePrayers.includes(k)).length

  return (
    <div className="flex flex-col gap-5">
      <div className="anim-fade-up">
        <h2 className="text-2xl md:text-3xl font-black">{greeting} <span className="ia-gold">— تقبّل الله منك</span></h2>
        <p className="ia-muted text-sm mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1"><CalendarDays size={14} /> {gregorian}</span>
          <span className="ia-chip !py-0.5 !px-2.5 !text-[11px] ia-gold-border ia-gold">{hijri}</span>
        </p>
      </div>

      {/* بطاقة الصلاة القادمة */}
      {prayer.next && (
        <section className="ia-card ia-gold-border ia-pattern p-5 md:p-6 anim-fade-up">
          <div className="flex flex-wrap items-center gap-4">
            <div className="w-14 h-14 rounded-2xl ia-btn-gold flex items-center justify-center shrink-0">
              <PrayerIcon prayerKey={prayer.next.key} size={28} />
            </div>
            <div className="min-w-0">
              <p className="text-sm ia-muted font-semibold">الصلاة القادمة {prayer.next.tomorrow ? '(غداً)' : ''}</p>
              <p className="text-2xl font-black leading-7">{prayer.next.name} <span className="text-base ia-gold font-bold">· {format12(prayer.next.time)}</span></p>
            </div>
            <div className="mr-auto text-left">
              <p className="text-[11px] ia-muted font-semibold mb-0.5">المتبقي</p>
              <p dir="ltr" className="font-mono text-2xl md:text-3xl font-bold tracking-wider">{formatCountdown(prayer.remaining)}</p>
            </div>
          </div>
          <div className="h-2 rounded-full mt-4 overflow-hidden" style={{ background: 'var(--ia-card2)' }}>
            <div className="h-full rounded-full transition-all duration-1000" style={{ width: `${Math.round(prayer.progress * 100)}%`, background: 'linear-gradient(90deg, var(--ia-accent), var(--ia-gold))' }} />
          </div>
          <div className="flex flex-wrap gap-2 mt-4">
            <button onClick={() => onGo('prayer')} className="ia-btn-gold px-4 py-2 rounded-xl text-sm inline-flex items-center gap-1.5">
              <Clock size={16} /> مواقيت اليوم كاملة
            </button>
            <button onClick={() => { prayer.toggleNotify(); notify(prayer.notifyOn ? 'تم إيقاف التنبيهات' : 'تم تفعيل تنبيهات الصلاة') }} className="ia-chip">
              {prayer.notifyOn ? <Bell size={16} /> : <BellOff size={16} />} {prayer.notifyOn ? 'التنبيهات مفعّلة' : 'فعّل تنبيهات الصلاة'}
            </button>
            <span className="ia-chip !cursor-default"><MapPin size={14} className="ia-gold" /> {prayer.coords.label}</span>
          </div>
        </section>
      )}

      <div className="grid md:grid-cols-2 gap-5">
        {/* إنجاز صلوات اليوم */}
        <section className="ia-card p-5 anim-fade-up">
          <div className="flex items-center gap-2 mb-1">
            <Target size={18} className="ia-gold" />
            <h3 className="font-extrabold">صلوات اليوم</h3>
            <span className="mr-auto text-sm ia-muted font-bold">{fmtNum(doneCount)} من {fmtNum(5)}</span>
          </div>
          <p className="text-[12px] ia-muted mb-3">علّم على الصلاة بعد أدائها — بارك الله فيك</p>
          <div className="flex flex-col gap-1.5">
            {prayer.list.filter((p) => obligatory.includes(p.key)).map((p) => {
              const done = donePrayers.includes(p.key)
              const isNext = prayer.next?.key === p.key && !prayer.next?.tomorrow
              return (
                <button key={p.key} onClick={() => toggleDone(p.key)} className={`flex items-center gap-3 px-3 py-2.5 rounded-xl border transition-all text-right ${done ? 'ia-gold-border' : ''} ${isNext ? 'ia-next-glow' : ''}`} style={{ borderColor: done ? 'var(--ia-border)' : 'var(--ia-border-soft)', background: 'var(--ia-card)' }}>
                  <span className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 transition-all ${done ? 'ia-btn-gold !border-transparent' : ''}`} style={{ borderColor: 'var(--ia-gold)' }}>
                    {done && <Check size={14} strokeWidth={3.5} />}
                  </span>
                  <span className={`font-bold ${done ? 'line-through opacity-70' : ''}`}>{p.name}</span>
                  {isNext && <span className="ia-chip ia-chip-on !py-0 !px-2 !text-[10px]">القادمة</span>}
                  <span className="mr-auto text-sm ia-muted font-semibold" dir="ltr">{format12(p.time)}</span>
                </button>
              )
            })}
          </div>
          {doneCount === 5 && <p className="text-center ia-gold font-extrabold mt-3 text-sm">أتممت صلوات اليوم كاملة — تقبّل الله منك</p>}
        </section>

        {/* آية وتدبر */}
        <section className="ia-card ia-pattern p-5 flex flex-col anim-fade-up">
          <div className="flex items-center gap-2 mb-2">
            <BookOpen size={18} className="ia-gold" />
            <h3 className="font-extrabold">آية للتدبر</h3>
            <button onClick={() => copyText(verse.text + ' — ' + verse.ref, notify)} className="mr-auto ia-muted hover:ia-gold transition-colors" title="نسخ الآية"><Copy size={15} /></button>
          </div>
          <p className="quran-text text-[22px] text-center leading-[2] flex-1 flex items-center justify-center py-3">﴿ {verse.text} ﴾</p>
          <p className="text-center text-[12px] ia-muted font-bold">{verse.ref}</p>
          <div className="hair my-4" style={{ background: 'linear-gradient(to left, transparent, var(--ia-border), transparent)' }} />
          <div className="flex items-start gap-2">
            <Quote size={16} className="ia-gold shrink-0 mt-1" />
            <div>
              <p className="text-[14px] leading-7 font-semibold">«{hadith.text}»</p>
              <p className="text-[11px] ia-muted font-bold mt-0.5">قال رسول الله ﷺ — {hadith.narrator}</p>
            </div>
          </div>
        </section>
      </div>

      {/* متابعة القراءة + تقدم الأذكار */}
      <div className="grid md:grid-cols-2 gap-5">
        {lastRead?.surah ? (
          <button onClick={() => onQuran(lastRead.surah, lastRead.ayah)} className="ia-card ia-card-hover p-5 text-right anim-fade-up">
            <div className="flex items-center gap-2.5">
              <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0" style={{ background: 'rgba(214,178,94,.14)', border: '1px solid var(--ia-border)' }}>
                <BookOpen size={20} className="ia-gold" />
              </div>
              <div>
                <p className="text-[12px] ia-muted font-bold">تابِع من حيث توقفت</p>
                <p className="font-extrabold text-lg leading-6">سورة {lastRead.name}{lastRead.ayah ? ` — الآية ${fmtNum(lastRead.ayah)}` : ''}</p>
              </div>
              <ChevronLeft size={20} className="mr-auto ia-gold" />
            </div>
          </button>
        ) : (
          <button onClick={() => onQuran(1, null)} className="ia-card ia-card-hover p-5 text-right anim-fade-up">
            <div className="flex items-center gap-2.5">
              <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0" style={{ background: 'rgba(214,178,94,.14)', border: '1px solid var(--ia-border)' }}>
                <BookOpen size={20} className="ia-gold" />
              </div>
              <div>
                <p className="text-[12px] ia-muted font-bold">ابدأ القراءة</p>
                <p className="font-extrabold text-lg leading-6">افتح المصحف الشريف</p>
              </div>
              <ChevronLeft size={20} className="mr-auto ia-gold" />
            </div>
          </button>
        )}

        <button onClick={() => onGo('azkar')} className="ia-card ia-card-hover p-5 text-right anim-fade-up">
          <div className="flex items-center gap-2 mb-2">
            <Sparkles size={18} className="ia-gold" />
            <span className="font-extrabold">أذكار اليوم</span>
            <span className="mr-auto text-sm ia-muted font-bold">{fmtNum(azkarProgress)}٪</span>
          </div>
          <div className="h-2.5 rounded-full overflow-hidden" style={{ background: 'var(--ia-card2)' }}>
            <div className="h-full rounded-full transition-all duration-500" style={{ width: `${azkarProgress}%`, background: 'linear-gradient(90deg, var(--ia-accent), var(--ia-gold))' }} />
          </div>
          <p className="text-[12px] ia-muted mt-2">أذكار الصباح والمساء بعدّادات تفاعلية</p>
        </button>
      </div>

      {/* روابط سريعة */}
      <section>
        <h3 className="font-extrabold mb-3 flex items-center gap-2"><Sparkles size={17} className="ia-gold" /> استكشف التطبيق</h3>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {[
            { key: 'quran', icon: BookOpen, title: 'القرآن الكريم', sub: 'تلاوة وحفظ وبحث' },
            { key: 'prayer', icon: Clock, title: 'مواقيت الصلاة', sub: 'حسب موقعك' },
            { key: 'azkar', icon: Sparkles, title: 'الأذكار', sub: 'صباح ومساء ونوم' },
            { key: 'duas', icon: Heart, title: 'الأدعية', sub: 'أدعية مأثورة' },
            { key: 'tasbih', icon: Hand, title: 'السبحة الإلكترونية', sub: 'بعدّاد ذكي' },
            { key: 'qibla', icon: Compass, title: 'بوصلة القبلة', sub: 'اتجاه الكعبة المشرفة' },
          ].map((c) => (
            <button key={c.key} onClick={() => onGo(c.key)} className="ia-card ia-card-hover p-4 text-right anim-fade-up">
              <c.icon size={24} className="ia-gold mb-2" />
              <p className="font-extrabold text-[15px]">{c.title}</p>
              <p className="text-[12px] ia-muted">{c.sub}</p>
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}

// ════════════════════════════════════════════════════════════════════════════
//  القرآن الكريم
// ════════════════════════════════════════════════════════════════════════════
function QuranSection({ target, notify }) {
  const [openSurah, setOpenSurah] = useState(null) // {num, ayahs, offline}
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [inQuery, setInQuery] = useState('')
  const [meta, setMeta] = useState({})
  const [fontSize, setFontSize] = useLS('noor_quran_font', 27)
  const [bookmarks, setBookmarks] = useLS('noor_bookmarks', [])
  const [showBookmarks, setShowBookmarks] = useState(false)
  const [selectedAyah, setSelectedAyah] = useState(null)
  const [playingIdx, setPlayingIdx] = useState(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [mode, setMode] = useState('ayah') // ayah | surah
  const audioRef = useRef(null)
  const cacheRef = useRef({})
  const pendingAyahRef = useRef(null)

  // بيانات السور الوصفية (عدد الآيات، مكية/مدنية)
  useEffect(() => {
    let cancelled = false
    fetch('https://api.alquran.cloud/v1/meta')
      .then((r) => r.json())
      .then((j) => {
        if (cancelled) return
        const refs = j?.data?.surahs?.references || []
        const map = {}
        refs.forEach((r) => { map[r.number] = { ayahs: r.numberOfAyahs, type: r.revelationType } })
        if (Object.keys(map).length) setMeta(map)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  const openSurahByNum = useCallback(async (num, ayah = null) => {
    pendingAyahRef.current = ayah
    setSelectedAyah(ayah ? ayah - 1 : null)
    setError(''); setInQuery('')
    try { localStorage.setItem('noor_last_read', JSON.stringify({ surah: num, name: SURAH_NAMES[num - 1], ayah })) } catch { /* ignore */ }
    if (cacheRef.current[num]) {
      setOpenSurah(cacheRef.current[num])
      if (ayah) setTimeout(scrollToAyah, 150)
      return
    }
    setLoading(true)
    try {
      const res = await fetch(`https://api.alquran.cloud/v1/surah/${num}`)
      const json = await res.json()
      if (!res.ok || !json?.data?.ayahs) throw new Error('no data')
      const obj = { num, ayahs: json.data.ayahs, offline: false }
      cacheRef.current[num] = obj
      setOpenSurah(obj)
    } catch {
      if (FALLBACK_SURAHS[num]) {
        const obj = {
          num, offline: true,
          ayahs: FALLBACK_SURAHS[num].map(([text, number], i) => ({ text, number, numberInSurah: i + 1 })),
        }
        cacheRef.current[num] = obj
        setOpenSurah(obj)
        setError('وضع عدم الاتصال: تُعرض سور قصيرة محفوظة داخل التطبيق')
      } else {
        setOpenSurah(null)
        setError('تعذّر تحميل السورة — تحقق من الاتصال بالإنترنت ثم أعد المحاولة')
      }
    } finally { setLoading(false) }
    if (ayah) setTimeout(scrollToAyah, 300)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function scrollToAyah() {
    const idx = pendingAyahRef.current
    if (!idx) return
    document.getElementById(`ayah-${idx - 1}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  // فتح سورة قادمة من الرئيسية / المحفوظات
  useEffect(() => {
    if (target?.surah) openSurahByNum(target.surah, target.ayah)
  }, [target, openSurahByNum])

  useEffect(() => {
    return () => { try { audioRef.current?.pause() } catch { /* ignore */ } }
  }, [])

  // ── التلاوة الصوتية ──
  const playAyahAt = (idx) => {
    if (!openSurah) return
    const a = audioRef.current
    if (!a) return
    const ayah = openSurah.ayahs[idx]
    if (!ayah) return
    setMode('ayah'); setPlayingIdx(idx); setSelectedAyah(idx)
    a.src = `https://cdn.islamic.network/quran/audio/128/ar.alafasy/${ayah.number}.mp3`
    a.play().catch(() => notify('تعذّر تشغيل الصوت — تحقق من الاتصال'))
  }
  const playSurahAudio = () => {
    const a = audioRef.current
    if (!a || !openSurah) return
    if (mode === 'surah' && !a.paused) { a.pause(); return }
    setMode('surah'); setPlayingIdx(null)
    a.src = `https://cdn.islamic.network/quran/audio-surah/128/ar.alafasy/${openSurah.num}.mp3`
    a.play().catch(() => notify('تعذّر تشغيل تلاوة السورة'))
  }
  const togglePause = () => {
    const a = audioRef.current
    if (!a || !a.src) return
    if (a.paused) a.play().catch(() => {}) ; else a.pause()
  }
  const onAudioEnded = () => {
    if (mode === 'ayah' && playingIdx != null && openSurah && playingIdx < openSurah.ayahs.length - 1) {
      playAyahAt(playingIdx + 1)
    } else { setPlayingIdx(null); setIsPlaying(false) }
  }

  const toggleBookmark = (surahNum, ayahNum, text) => {
    setBookmarks((prev) => {
      const i = prev.findIndex((b) => b.surah === surahNum && b.ayah === ayahNum)
      if (i >= 0) { notify('أُزيلت من المحفوظات'); return prev.filter((_, j) => j !== i) }
      notify('حُفظت الآية في المحفوظات')
      return [{ surah: surahNum, ayah: ayahNum, name: SURAH_NAMES[surahNum - 1], text: (text || '').slice(0, 90), ts: Date.now() }, ...prev].slice(0, 100)
    })
  }
  const isBookmarked = (s, a) => bookmarks.some((b) => b.surah === s && b.ayah === a)

  const filteredNames = SURAH_NAMES.map((name, i) => ({ name, num: i + 1 }))
    .filter(({ name, num }) => {
      const q = normalizeArabic(query)
      if (!q) return true
      return normalizeArabic(name).includes(q) || String(num) === q
    })
    .filter(({ num }) => !showBookmarks || bookmarks.some((b) => b.surah === num))

  const highlight = (text) => {
    if (!inQuery.trim()) return text
    const parts = text.split(inQuery.trim())
    if (parts.length === 1) return text
    return parts.map((p, i, arr) => (
      <span key={i}>{p}{i < arr.length - 1 && <mark className="rounded px-0.5" style={{ background: 'rgba(214,178,94,.45)', color: 'inherit' }}>{inQuery.trim()}</mark>}</span>
    ))
  }

  return (
    <div>
      <audio
        ref={audioRef}
        preload="none"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={onAudioEnded}
      />

      {!openSurah ? (
        <>
          <div className="flex flex-col sm:flex-row gap-3 mb-4">
            <div className="relative flex-1">
              <Search size={18} className="absolute right-3.5 top-1/2 -translate-y-1/2 ia-muted pointer-events-none" />
              <input className="ia-input !pr-11" placeholder="ابحث باسم السورة أو رقمها…" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <button onClick={() => setShowBookmarks(!showBookmarks)} className={`ia-chip self-start sm:self-center ${showBookmarks ? 'ia-chip-on' : ''}`}>
              <Bookmark size={15} /> المحفوظات ({fmtNum(bookmarks.length)})
            </button>
          </div>

          {error && (
            <div className="ia-card ia-gold-border p-4 mb-4 flex items-center gap-3">
              <Info size={18} className="ia-gold shrink-0" />
              <p className="text-sm font-semibold flex-1">{error}</p>
              <button onClick={() => setError('')} className="ia-muted"><X size={16} /></button>
            </div>
          )}

          {loading && !openSurah && (
            <div className="ia-card p-10 text-center">
              <div className="inline-block w-10 h-10 rounded-full border-4 animate-spin" style={{ borderColor: 'var(--ia-border)', borderTopColor: 'var(--ia-gold)' }} />
              <p className="ia-muted font-bold mt-3 text-sm">جارٍ فتح المصحف…</p>
            </div>
          )}

          {!loading && bookmarks.length > 0 && !showBookmarks && (
            <section className="mb-5">
              <h3 className="font-extrabold mb-2 flex items-center gap-2 text-[15px]"><Bookmark size={16} className="ia-gold" /> آخر المحفوظات</h3>
              <div className="flex flex-col gap-2">
                {bookmarks.slice(0, 3).map((b, i) => (
                  <button key={i} onClick={() => openSurahByNum(b.surah, b.ayah)} className="ia-card ia-card-hover px-4 py-3 text-right flex items-center gap-3">
                    <span className="ia-chip ia-chip-on !py-0.5 !px-2.5 !text-[11px] shrink-0">{b.name} : {fmtNum(b.ayah)}</span>
                    <span className="quran-text text-[16px] truncate flex-1">{b.text}…</span>
                    <ChevronLeft size={17} className="ia-gold shrink-0" />
                  </button>
                ))}
              </div>
            </section>
          )}

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredNames.map(({ name, num }) => (
              <button key={num} onClick={() => openSurahByNum(num)} className="ia-card ia-card-hover p-4 text-right flex items-center gap-3 group">
                <span className="relative w-11 h-11 shrink-0 flex items-center justify-center">
                  <span className="absolute inset-0 rotate-45 rounded-[10px] border transition-colors" style={{ borderColor: 'var(--ia-gold)', background: 'rgba(214,178,94,.07)' }} />
                  <span className="relative font-black text-[15px] ia-gold">{fmtNum(num)}</span>
                </span>
                <span className="min-w-0">
                  <span className="block font-extrabold text-[16px] truncate">سورة {name}</span>
                  <span className="block text-[11.5px] ia-muted font-semibold">
                    {meta[num] ? `${meta[num].type === 'Medinan' ? 'مدنية' : 'مكية'} · ${fmtNum(meta[num].ayahs)} آية` : 'المصحف الشريف'}
                    {bookmarks.some((b) => b.surah === num) && <span className="ia-gold"> · بها محفوظات</span>}
                  </span>
                </span>
                <ChevronLeft size={17} className="mr-auto ia-muted group-hover:ia-gold transition-colors shrink-0" />
              </button>
            ))}
          </div>
          {filteredNames.length === 0 && !loading && (
            <div className="ia-card p-8 text-center ia-muted font-bold">لا نتائج مطابقة لبحثك</div>
          )}
        </>
      ) : (
        <div className="anim-fade">
          {/* رأس السورة */}
          <div className="ia-card ia-gold-border ia-pattern px-5 py-4 mb-4">
            <div className="flex flex-wrap items-center gap-3">
              <button onClick={() => { setOpenSurah(null); setPlayingIdx(null); try { audioRef.current?.pause() } catch { /* ignore */ } }} className="ia-chip">
                <ChevronRight size={16} /> قائمة السور
              </button>
              <div className="text-center flex-1 min-w-[140px]">
                <h2 className="text-2xl font-black">سورة {SURAH_NAMES[openSurah.num - 1]}</h2>
                <p className="text-[11.5px] ia-muted font-bold">
                  {meta[openSurah.num] ? `${meta[openSurah.num].type === 'Medinan' ? 'مدنية' : 'مكية'} · ${fmtNum(meta[openSurah.num].ayahs)} آية` : ''}
                  {openSurah.offline ? ' · نسخة محفوظة (دون اتصال)' : ''}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button onClick={() => setFontSize(Math.max(20, fontSize - 2))} className="ia-chip !px-3" title="تصغير الخط">أ−</button>
                <button onClick={() => setFontSize(Math.min(44, fontSize + 2))} className="ia-chip !px-3" title="تكبير الخط">أ+</button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 mt-3 justify-center">
              <button onClick={playSurahAudio} className="ia-btn-gold px-4 py-2 rounded-xl text-sm inline-flex items-center gap-1.5">
                {mode === 'surah' && isPlaying ? <Pause size={16} /> : <Play size={16} />} تلاوة السورة — مشاري العفاسي
              </button>
              {(mode === 'ayah' || mode === 'surah') && audioRef.current?.src && (
                <button onClick={() => { const a = audioRef.current; if (a.paused) a.play().catch(() => {}); else a.pause() }} className="ia-chip">
                  {isPlaying ? <Pause size={15} /> : <Play size={15} />} {isPlaying ? 'إيقاف مؤقت' : 'استئناف'}
                </button>
              )}
              <div className="relative">
                <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 ia-muted pointer-events-none" />
                <input className="ia-input !pr-9 !py-2 !w-52 !text-[13px]" placeholder="بحث داخل السورة…" value={inQuery} onChange={(e) => setInQuery(e.target.value)} />
              </div>
            </div>
          </div>

          {error && openSurah.offline && (
            <div className="ia-card p-3.5 mb-4 flex items-center gap-2.5 text-sm font-semibold">
              <Info size={16} className="ia-gold shrink-0" /> {error}
            </div>
          )}

          {/* نص السورة */}
          <div className="ia-card px-5 py-6 md:px-8">
            {openSurah.num !== 1 && openSurah.num !== 9 && (
              <p className="quran-text text-center mb-5 ia-gold" style={{ fontSize: fontSize * 0.95 }}>{BISMILLAH}</p>
            )}
            {loading ? (
              <p className="text-center ia-muted font-bold py-10">جارٍ التحميل…</p>
            ) : (
              <p className="quran-text text-justify" style={{ fontSize }} dir="rtl">
                {openSurah.ayahs.map((a, i) => (
                  <span
                    key={a.numberInSurah}
                    id={`ayah-${i}`}
                    onClick={() => { setSelectedAyah(i); if (!openSurah.offline) playAyahAt(i) }}
                    className={`cursor-pointer rounded-lg px-0.5 transition-colors ${selectedAyah === i ? 'ayah-playing' : ''} ${playingIdx === i && mode === 'ayah' ? 'ayah-playing' : ''}`}
                    title={`الآية ${a.numberInSurah} — اضغط للتلاوة`}
                  >
                    {highlight(a.text)}
                    <span className="ayah-num">{fmtNum(a.numberInSurah)}</span>{' '}
                  </span>
                ))}
              </p>
            )}
          </div>

          {/* شريط إجراءات الآية المحددة */}
          {selectedAyah != null && openSurah.ayahs[selectedAyah] && (
            <div className="ia-card ia-gold-border mt-4 px-4 py-3 flex flex-wrap items-center gap-2 anim-pop sticky bottom-20 md:bottom-4 z-20" style={{ background: 'var(--ia-card2)' }}>
              <span className="font-extrabold text-sm">الآية {fmtNum(openSurah.ayahs[selectedAyah].numberInSurah)}</span>
              {!openSurah.offline && (
                <button onClick={() => playAyahAt(selectedAyah)} className="ia-chip"><Volume2 size={15} /> تلاوة</button>
              )}
              <button onClick={() => toggleBookmark(openSurah.num, openSurah.ayahs[selectedAyah].numberInSurah, openSurah.ayahs[selectedAyah].text)} className={`ia-chip ${isBookmarked(openSurah.num, openSurah.ayahs[selectedAyah].numberInSurah) ? 'ia-chip-on' : ''}`}>
                <Bookmark size={15} /> {isBookmarked(openSurah.num, openSurah.ayahs[selectedAyah].numberInSurah) ? 'محفوظة' : 'حفظ'}
              </button>
              <button onClick={() => copyText(`${openSurah.ayahs[selectedAyah].text} [سورة ${SURAH_NAMES[openSurah.num - 1]}: ${openSurah.ayahs[selectedAyah].numberInSurah}]`, notify)} className="ia-chip">
                <Copy size={15} /> نسخ
              </button>
              {!openSurah.offline && (
                <button onClick={() => playAyahAt(selectedAyah)} className="ia-chip" title="التالي تلقائياً"><SkipForward size={15} /> تشغيل من هنا</button>
              )}
              <button onClick={() => { try { localStorage.setItem('noor_last_read', JSON.stringify({ surah: openSurah.num, name: SURAH_NAMES[openSurah.num - 1], ayah: openSurah.ayahs[selectedAyah].numberInSurah })) } catch { /* ignore */ } notify('حُفظ موضع القراءة') }} className="ia-chip ia-gold-border">حفظ موضع القراءة</button>
            </div>
          )}

          {/* تنقل بين السور */}
          <div className="flex items-center justify-between mt-4">
            {openSurah.num > 1 ? (
              <button onClick={() => openSurahByNum(openSurah.num - 1)} className="ia-chip"><ChevronRight size={15} /> السورة السابقة</button>
            ) : <span />}
            {openSurah.num < 114 ? (
              <button onClick={() => openSurahByNum(openSurah.num + 1)} className="ia-chip">السورة التالية <ChevronLeft size={15} /></button>
            ) : <span />}
          </div>
        </div>
      )}
    </div>
  )
}

// ════════════════════════════════════════════════════════════════════════════
//  مواقيت الصلاة
// ════════════════════════════════════════════════════════════════════════════
function PrayerSection({ prayer, hijri, donePrayers, toggleDone, notify }) {
  const obligatory = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']
  return (
    <div className="flex flex-col gap-4">
      <section className="ia-card ia-gold-border ia-pattern p-5 text-center">
        <p className="ia-chip ia-gold-border ia-gold !text-[12px] mb-2"><CalendarDays size={13} /> {hijri}</p>
        {prayer.next ? (
          <>
            <p className="ia-muted font-bold text-sm">الصلاة القادمة {prayer.next.tomorrow ? '(صلاة غداً)' : ''}</p>
            <div className="flex items-center justify-center gap-3 mt-1">
              <span className="w-11 h-11 rounded-2xl ia-btn-gold flex items-center justify-center"><PrayerIcon prayerKey={prayer.next.key} size={24} /></span>
              <h2 className="text-3xl font-black">{prayer.next.name}</h2>
              <span className="ia-gold font-extrabold text-lg">{format12(prayer.next.time)}</span>
            </div>
            <p dir="ltr" className="font-mono text-4xl md:text-5xl font-bold tracking-wider mt-2">{formatCountdown(prayer.remaining)}</p>
            <div className="h-2 rounded-full mt-3 overflow-hidden max-w-md mx-auto" style={{ background: 'var(--ia-card2)' }}>
              <div className="h-full rounded-full transition-all duration-1000" style={{ width: `${Math.round(prayer.progress * 100)}%`, background: 'linear-gradient(90deg, var(--ia-accent), var(--ia-gold))' }} />
            </div>
          </>
        ) : <p className="ia-muted font-bold">جارٍ تحميل المواقيت…</p>}
      </section>

      {prayer.error && (
        <div className="ia-card p-3.5 flex items-center gap-2.5 text-sm font-semibold">
          <Info size={16} className="ia-gold shrink-0" /> <span className="flex-1">{prayer.error}</span>
        </div>
      )}

      <section className="ia-card p-3 md:p-4 flex flex-col gap-1.5">
        {prayer.list.map((p) => {
          const isNext = prayer.next?.key === p.key && !prayer.next?.tomorrow
          const passed = p.date && p.date.getTime() <= prayer.now
          const done = donePrayers.includes(p.key)
          const canCheck = obligatory.includes(p.key)
          return (
            <div key={p.key} className={`flex items-center gap-3 px-3.5 py-3 rounded-2xl border transition-all ${isNext ? 'ia-gold-border ia-next-glow' : ''} ${passed && !isNext ? 'opacity-55' : ''}`} style={{ borderColor: isNext ? 'var(--ia-border)' : 'transparent', background: isNext ? 'var(--ia-card2)' : 'transparent' }}>
              <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${isNext ? 'ia-btn-gold' : ''}`} style={isNext ? {} : { background: 'var(--ia-card2)', border: '1px solid var(--ia-border-soft)' }}>
                <PrayerIcon prayerKey={p.key} size={19} />
              </span>
              <span className="font-extrabold text-lg">{p.name}</span>
              {isNext && <span className="ia-chip ia-chip-on !py-0.5 !px-2.5 !text-[11px]">القادمة الآن</span>}
              {done && canCheck && <span className="ia-chip !py-0.5 !px-2.5 !text-[11px]">أُدّيت</span>}
              <span className="mr-auto font-bold text-lg" dir="ltr">{format12(p.time)}</span>
              {canCheck && (
                <button onClick={() => { toggleDone(p.key); notify(done ? `أُلغيت علامة ${p.name}` : `تقبّل الله صلاة ${p.name}`) }} className={`w-9 h-9 rounded-full border-2 flex items-center justify-center shrink-0 transition-all ${done ? 'ia-btn-gold !border-transparent' : ''}`} style={{ borderColor: 'var(--ia-gold)' }} title={done ? 'إلغاء' : 'صلّيتها — علّم هنا'} aria-label={`تعليم ${p.name}`}>
                  {done && <Check size={17} strokeWidth={3.5} />}
                </button>
              )}
            </div>
          )
        })}
      </section>

      <section className="ia-card p-5">
        <h3 className="font-extrabold mb-3 flex items-center gap-2"><MapPin size={17} className="ia-gold" /> موقعك وطريقة الحساب</h3>
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <span className="ia-chip ia-gold-border ia-gold !cursor-default"><MapPin size={14} /> {prayer.coords.label}</span>
          <span className="ia-muted text-[12px] font-semibold" dir="ltr">{prayer.coords.lat.toFixed(3)}, {prayer.coords.lng.toFixed(3)}</span>
          <button onClick={() => { prayer.locate(); notify('جارٍ تحديد موقعك…') }} disabled={prayer.locating} className="ia-btn-gold px-4 py-2 rounded-xl text-sm inline-flex items-center gap-1.5">
            <Navigation size={15} /> {prayer.locating ? 'جارٍ التحديد…' : 'تحديد موقعي'}
          </button>
          <button onClick={() => { prayer.toggleNotify(); notify(prayer.notifyOn ? 'أُوقفت تنبيهات الصلاة' : 'فُعّلت تنبيهات الصلاة') }} className={`ia-chip ${prayer.notifyOn ? 'ia-chip-on' : ''}`}>
            {prayer.notifyOn ? <Bell size={15} /> : <BellOff size={15} />} تنبيهات الأذان
          </button>
        </div>
        <label className="block text-sm font-bold ia-muted mb-1.5">طريقة حساب المواقيت</label>
        <select
          className="ia-input max-w-md"
          value={prayer.method}
          onChange={(e) => { prayer.setMethod(parseInt(e.target.value, 10)); notify('تم تحديث طريقة الحساب') }}
        >
          {PRAYER_METHODS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <p className="text-[12px] ia-muted mt-3 flex items-center gap-1.5">
          <Timer size={13} /> {prayer.loading ? 'جارٍ تحديث المواقيت من شبكة Aladhan…' : prayer.pt.source === 'api' ? 'المواقيت محدّثة من شبكة Aladhan العالمية' : 'تُعرض مواقيت تقريبية لمكة المكرمة لتعذر الاتصال'}
        </p>
      </section>
    </div>
  )
}

// ════════════════════════════════════════════════════════════════════════════
//  الأذكار
// ════════════════════════════════════════════════════════════════════════════
function AzkarSection({ counts, setCounts, notify }) {
  const [cat, setCat] = useState(() => {
    const h = new Date().getHours()
    return h >= 5 && h < 17 ? 'morning' : 'evening'
  })
  const list = AZKAR.filter((z) => z.cat === cat)
  const total = list.reduce((s, z) => s + z.repeat, 0) || 1
  const doneSum = list.reduce((s, z) => s + Math.min(counts[z.id] || 0, z.repeat), 0)
  const pct = Math.round((doneSum / total) * 100)
  const allDone = pct >= 100

  const tap = (z) => {
    const cur = counts[z.id] || 0
    if (cur >= z.repeat) return
    const next = cur + 1
    setCounts((prev) => ({ ...prev, [z.id]: next }))
    try { navigator.vibrate?.(12) } catch { /* ignore */ }
    if (next >= z.repeat) notify('أتممت هذا الذكر — تقبّل الله منك')
  }
  const resetOne = (id, e) => {
    e.stopPropagation()
    setCounts((prev) => ({ ...prev, [id]: 0 }))
  }
  const resetCat = () => {
    setCounts((prev) => {
      const n = { ...prev }
      list.forEach((z) => { n[z.id] = 0 })
      return n
    })
    notify('أُعيد تعيين عدّادات هذا القسم')
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2 overflow-x-auto tabs-x pb-1 -mx-1 px-1">
        {AZKAR_CATEGORIES.map((c) => (
          <button key={c.key} onClick={() => setCat(c.key)} className={`ia-chip ${cat === c.key ? 'ia-chip-on' : ''}`}>{c.label}</button>
        ))}
      </div>

      <section className="ia-card px-4 py-3.5 flex items-center gap-3">
        <div className="flex-1">
          <div className="flex items-center justify-between text-[13px] font-bold mb-1.5">
            <span>{AZKAR_CATEGORIES.find((c) => c.key === cat)?.label}</span>
            <span className="ia-muted">{fmtNum(doneSum)} / {fmtNum(total)} — {fmtNum(pct)}٪</span>
          </div>
          <div className="h-2.5 rounded-full overflow-hidden" style={{ background: 'var(--ia-card2)' }}>
            <div className="h-full rounded-full transition-all duration-500" style={{ width: `${pct}%`, background: 'linear-gradient(90deg, var(--ia-accent), var(--ia-gold))' }} />
          </div>
        </div>
        <button onClick={resetCat} className="ia-chip shrink-0" title="إعادة تعيين"><RotateCcw size={15} /> تصفير</button>
      </section>

      {allDone && (
        <div className="ia-card ia-gold-border ia-pattern p-4 text-center anim-pop">
          <p className="quran-text text-xl ia-gold">﴿ وَاذْكُر رَّبَّكَ كَثِيرًا ﴾</p>
          <p className="font-extrabold mt-1">أتممت أذكار هذا القسم بحمد الله — تقبّل الله منك</p>
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-3">
        {list.map((z) => {
          const cur = counts[z.id] || 0
          const complete = cur >= z.repeat
          const p = Math.min(100, (cur / z.repeat) * 100)
          return (
            <button key={z.id} onClick={() => tap(z)} className={`ia-card ia-card-hover p-4 text-right relative overflow-hidden active:scale-[.995] ${complete ? 'ia-gold-border' : ''}`}>
              <p className="quran-text text-[20px] leading-[2] mb-3 select-none">{z.text}</p>
              {z.virtue && <p className="text-[12.5px] ia-gold font-bold mb-2 flex items-start gap-1.5"><Star size={13} className="mt-0.5 shrink-0" /> {z.virtue}</p>}
              <div className="flex items-center gap-2">
                <span className={`ia-chip !py-1 ${complete ? 'ia-chip-on' : ''}`}>
                  {complete ? <Check size={14} /> : null} {fmtNum(cur)} / {fmtNum(z.repeat)}
                </span>
                <span className="text-[11px] ia-muted font-semibold">{z.source}</span>
                {cur > 0 && (
                  <span onClick={(e) => resetOne(z.id, e)} className="mr-auto ia-muted hover:ia-gold p-1 transition-colors" title="تصفير هذا الذكر">
                    <RotateCcw size={14} />
                  </span>
                )}
                {complete && <span className="text-[12px] ia-gold font-extrabold">تم بحمد الله</span>}
              </div>
              <div className="absolute bottom-0 right-0 h-1 transition-all duration-300" style={{ width: `${p}%`, background: 'linear-gradient(90deg, var(--ia-accent), var(--ia-gold))' }} />
            </button>
          )
        })}
      </div>
      <p className="text-center text-[13px] ia-muted font-semibold">اضغط على بطاقة الذكر لتكرار العدّ — تُحفظ تقدّماتك تلقائياً على جهازك</p>
    </div>
  )
}

// ════════════════════════════════════════════════════════════════════════════
//  الأدعية
// ════════════════════════════════════════════════════════════════════════════
function DuasSection({ notify }) {
  const [cat, setCat] = useState('الكل')
  const [query, setQuery] = useState('')
  const [favOnly, setFavOnly] = useState(false)
  const [favs, setFavs] = useLS('noor_dua_favs', [])

  const toggleFav = (id) => {
    setFavs((prev) => (prev.includes(id) ? prev.filter((f) => f !== id) : [...prev, id]))
  }
  const list = DUAS.filter((d) => {
    if (cat !== 'الكل' && d.cat !== cat) return false
    if (favOnly && !favs.includes(d.id)) return false
    if (query.trim() && !normalizeArabic(d.title + d.text).includes(normalizeArabic(query))) return false
    return true
  })

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={18} className="absolute right-3.5 top-1/2 -translate-y-1/2 ia-muted pointer-events-none" />
          <input className="ia-input !pr-11" placeholder="ابحث في الأدعية…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <button onClick={() => setFavOnly(!favOnly)} className={`ia-chip self-start ${favOnly ? 'ia-chip-on' : ''}`}>
          <Heart size={15} fill={favOnly ? 'currentColor' : 'none'} /> المفضلة ({fmtNum(favs.length)})
        </button>
      </div>
      <div className="flex gap-2 overflow-x-auto tabs-x pb-1 -mx-1 px-1">
        {DUA_CATEGORIES.map((c) => (
          <button key={c} onClick={() => setCat(c)} className={`ia-chip ${cat === c ? 'ia-chip-on' : ''}`}>{c === 'الكل' ? 'كل الأدعية' : c}</button>
        ))}
      </div>

      {list.length === 0 && (
        <div className="ia-card p-8 text-center ia-muted font-bold">
          {favOnly ? 'لا أدعية مفضلة بعد — اضغط القلب على أي دعاء لإضافته هنا' : 'لا نتائج مطابقة لبحثك'}
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-3">
        {list.map((d) => {
          const fav = favs.includes(d.id)
          return (
            <article key={d.id} className={`ia-card ia-card-hover p-4 flex flex-col ${fav ? 'ia-gold-border' : ''}`}>
              <div className="flex items-center gap-2 mb-2">
                <span className="ia-chip ia-chip-on !py-0.5 !px-2.5 !text-[11px]">{d.cat}</span>
                <h3 className="font-extrabold text-[15px]">{d.title}</h3>
                <div className="mr-auto flex items-center gap-1">
                  <button onClick={() => toggleFav(d.id)} className={`p-1.5 rounded-lg transition-all ${fav ? 'ia-gold scale-110' : 'ia-muted'}`} title={fav ? 'إزالة من المفضلة' : 'إضافة للمفضلة'} aria-label="المفضلة">
                    <Heart size={18} fill={fav ? 'currentColor' : 'none'} />
                  </button>
                  <button onClick={() => copyText(`${d.text} — ${d.source}`, notify)} className="ia-muted hover:ia-gold p-1.5 rounded-lg transition-colors" title="نسخ الدعاء" aria-label="نسخ">
                    <Copy size={16} />
                  </button>
                </div>
              </div>
              <p className="quran-text text-[20px] leading-[2] flex-1">{d.text}</p>
              <p className="text-[11.5px] ia-muted font-bold mt-2">{d.source}</p>
            </article>
          )
        })}
      </div>
    </div>
  )
}

// ════════════════════════════════════════════════════════════════════════════
//  السبحة الإلكترونية
// ════════════════════════════════════════════════════════════════════════════
function TasbihSection({ notify }) {
  const [tb, setTb] = useLS('noor_tasbih', { dhikrIdx: 0, count: 0, rounds: 0, total: 0 })
  const [target, setTarget] = useLS('noor_tasbih_target', 100)
  const dhikr = TASBIH_ADHKAR[tb.dhikrIdx] || TASBIH_ADHKAR[0]
  const progress = target > 0 ? Math.min(1, tb.count / target) : 0
  const R = 104
  const CIRC = 2 * Math.PI * R

  const tap = () => {
    try { navigator.vibrate?.(15) } catch { /* ignore */ }
    setTb((prev) => {
      let count = prev.count + 1
      let rounds = prev.rounds
      let finished = false
      if (target > 0 && count >= target) { rounds += 1; count = 0; finished = true }
      if (finished) {
        setTimeout(() => {
          try { navigator.vibrate?.([180, 90, 180]) } catch { /* ignore */ }
          notify(`أتممت ${fmtNum(target)} مرة — تقبّل الله منك`)
        }, 0)
      }
      return { ...prev, count, rounds, total: prev.total + 1 }
    })
  }
  const pickDhikr = (idx) => setTb((prev) => ({ ...prev, dhikrIdx: idx, count: 0 }))
  const resetRound = () => setTb((prev) => ({ ...prev, count: 0 }))
  const resetAll = () => { setTb({ dhikrIdx: 0, count: 0, rounds: 0, total: 0 }); notify('تم تصفير السبحة بالكامل') }

  return (
    <div className="flex flex-col items-center gap-5 max-w-xl mx-auto w-full">
      <div className="flex gap-2 flex-wrap justify-center">
        {TASBIH_ADHKAR.map((d, i) => (
          <button key={d} onClick={() => pickDhikr(i)} className={`ia-chip ${tb.dhikrIdx === i ? 'ia-chip-on' : ''}`}>{d}</button>
        ))}
      </div>

      <button onClick={tap} className="relative w-[240px] h-[240px] md:w-[280px] md:h-[280px] rounded-full shrink-0 active:scale-[.97] transition-transform select-none touch-manipulation" aria-label="سبّح">
        <svg viewBox="0 0 240 240" className="absolute inset-0 w-full h-full -rotate-90">
          <circle cx="120" cy="120" r={R} fill="none" strokeWidth="7" style={{ stroke: 'var(--ia-card2)' }} />
          <circle
            cx="120" cy="120" r={R} fill="none" strokeWidth="7" strokeLinecap="round"
            strokeDasharray={CIRC} strokeDashoffset={CIRC * (1 - progress)}
            style={{ stroke: 'var(--ia-gold)', transition: 'stroke-dashoffset .25s ease' }}
          />
        </svg>
        <span className="absolute inset-[18px] rounded-full ia-pattern flex flex-col items-center justify-center gap-1 px-6 text-center" style={{ background: 'var(--ia-card)', border: '1px solid var(--ia-border)' }}>
          <span key={`${tb.dhikrIdx}-${tb.count}`} className="anim-pop quran-text text-[26px] md:text-[30px] leading-[1.6] ia-gold pointer-events-none">{dhikr}</span>
          <span className="text-5xl md:text-6xl font-black font-mono pointer-events-none" dir="ltr">{tb.count}</span>
          <span className="ia-muted text-[12px] font-bold pointer-events-none">{target > 0 ? `من ${fmtNum(target)}` : 'عدّ مفتوح'}</span>
        </span>
      </button>
      <p className="ia-muted text-sm font-semibold -mt-2">اضغط الدائرة الكبيرة للتسبيح</p>

      <div className="flex flex-wrap gap-2 justify-center">
        {[33, 100, 500, 1000, 0].map((t) => (
          <button key={t} onClick={() => { setTarget(t); notify(t === 0 ? 'وضع العدّ المفتوح' : `الهدف ${fmtNum(t)} مرة`) }} className={`ia-chip ${target === t ? 'ia-chip-on' : ''}`}>
            <Target size={14} /> {t === 0 ? 'مفتوح' : fmtNum(t)}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-3 w-full">
        <div className="ia-card p-3.5 text-center">
          <p className="text-2xl font-black ia-gold">{fmtNum(tb.rounds)}</p>
          <p className="text-[12px] ia-muted font-bold">جولة مكتملة</p>
        </div>
        <div className="ia-card p-3.5 text-center">
          <p className="text-2xl font-black ia-gold">{fmtNum(tb.total)}</p>
          <p className="text-[12px] ia-muted font-bold">المجموع الكلي</p>
        </div>
        <div className="ia-card p-3.5 text-center">
          <p className="text-2xl font-black ia-gold">{fmtNum(tb.count)}</p>
          <p className="text-[12px] ia-muted font-bold">في الجولة الحالية</p>
        </div>
      </div>

      <div className="flex gap-2">
        <button onClick={resetRound} className="ia-chip"><RotateCcw size={15} /> تصفير الجولة</button>
        <button onClick={resetAll} className="ia-chip"><Trash2 size={15} /> تصفير الكل</button>
      </div>
      <p className="text-[13px] ia-muted font-semibold text-center leading-7 max-w-md">
        قال رسول الله ﷺ: <span className="font-bold" style={{ color: 'var(--ia-text)' }}>«كلمتان خفيفتان على اللسان، ثقيلتان في الميزان، حبيبتان إلى الرحمن: سبحان الله وبحمده، سبحان الله العظيم»</span> — متفق عليه
      </p>
    </div>
  )
}

// ════════════════════════════════════════════════════════════════════════════
//  بوصلة القبلة
// ════════════════════════════════════════════════════════════════════════════
function QiblaSection({ prayer, notify }) {
  const [heading, setHeading] = useState(null)
  const [compassOn, setCompassOn] = useState(false)
  const [compassError, setCompassError] = useState('')

  const lat = prayer.coords.lat, lng = prayer.coords.lng
  const bearing = qiblaBearing(lat, lng)
  const distance = haversineKm(lat, lng, KAABA.lat, KAABA.lng)

  useEffect(() => {
    if (!compassOn) return
    const handler = (e) => {
      let h = null
      if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading
      else if (typeof e.alpha === 'number') h = (360 - e.alpha) % 360
      if (h != null && !Number.isNaN(h)) setHeading(h)
    }
    window.addEventListener('deviceorientationabsolute', handler, true)
    window.addEventListener('deviceorientation', handler, true)
    return () => {
      window.removeEventListener('deviceorientationabsolute', handler, true)
      window.removeEventListener('deviceorientation', handler, true)
    }
  }, [compassOn])

  const enableCompass = async () => {
    setCompassError('')
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        const res = await DeviceOrientationEvent.requestPermission()
        if (res !== 'granted') { setCompassError('تم رفض إذن مستشعر الاتجاه — فعّله من إعدادات المتصفح'); return }
      }
      setCompassOn(true)
      notify('بوصلة القبلة مفعّلة — حرّك جوالك')
    } catch {
      setCompassError('تعذّر تفعيل البوصلة على هذا الجهاز')
    }
  }

  const dialRotation = heading != null ? -heading : 0
  const ticks = Array.from({ length: 36 }, (_, i) => i * 10)

  return (
    <div className="flex flex-col items-center gap-5 max-w-xl mx-auto w-full">
      <p className="text-center ia-muted text-sm font-semibold leading-7 max-w-md">
        استقبل الكعبة المشرفة بقلبك وجوارحك قبل جسدك — حدّد موقعك ثم وجّه المؤشر الأسود نحو الكعبة
      </p>

      <div className="relative w-[280px] h-[280px] md:w-[320px] md:h-[320px]">
        <div className="absolute inset-0 rounded-full ia-pattern" style={{ background: 'var(--ia-card)', border: '2px solid var(--ia-border)' }} />
        <div className="absolute inset-0 transition-transform duration-150 ease-linear" style={{ transform: `rotate(${dialRotation}deg)` }}>
          {ticks.map((deg) => (
            <span key={deg} className="absolute left-1/2 top-1/2 w-[2px] origin-bottom" style={{ height: '10px', background: deg % 90 === 0 ? 'var(--ia-gold)' : 'var(--ia-muted)', transform: `translate(-50%,-100%) rotate(${deg}deg) translateY(-${deg % 90 === 0 ? 128 : 134}px)`, opacity: deg % 90 === 0 ? 1 : 0.45 }} />
          ))}
          <span className="absolute top-2 left-1/2 -translate-x-1/2 font-black ia-gold text-sm">شمال</span>
          <span className="absolute bottom-2 left-1/2 -translate-x-1/2 font-black ia-muted text-sm">جنوب</span>
          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 font-black ia-muted text-sm">شرق</span>
          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 font-black ia-muted text-sm">غرب</span>
          {/* مؤشر الكعبة */}
          <span className="absolute inset-0" style={{ transform: `rotate(${bearing}deg)` }}>
            <span className="absolute top-6 left-1/2 -translate-x-1/2 flex flex-col items-center" style={{ transform: `rotate(${-bearing}deg)` }}>
              <span className="w-8 h-8 rounded-[6px] bg-neutral-900 border border-yellow-500/70 flex flex-col overflow-hidden shadow-lg">
                <span className="h-[7px] bg-yellow-500 w-full shrink-0" />
              </span>
              <span className="text-[10px] font-black ia-gold mt-0.5 whitespace-nowrap" style={{ textShadow: '0 1px 6px rgba(0,0,0,.4)' }}>الكعبة</span>
            </span>
          </span>
        </div>
        <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-center pointer-events-none">
          <span className="block text-lg font-black">{fmtNum(Math.round(bearing))}°</span>
          <span className="block text-[10.5px] ia-muted font-bold leading-4">من الشمال<br />باتجاه الكعبة</span>
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 w-full">
        <div className="ia-card p-4 text-center">
          <p className="text-xl font-black ia-gold">{fmtNum(Math.round(bearing))}°</p>
          <p className="text-[12px] ia-muted font-bold">زاوية القبلة من الشمال</p>
        </div>
        <div className="ia-card p-4 text-center">
          <p className="text-xl font-black ia-gold">{fmtNum(Math.round(distance))} كم</p>
          <p className="text-[12px] ia-muted font-bold">المسافة إلى الكعبة</p>
        </div>
      </div>

      {compassError && (
        <div className="ia-card p-3.5 w-full flex items-center gap-2.5 text-sm font-semibold">
          <Info size={16} className="ia-gold shrink-0" /> {compassError}
        </div>
      )}
      {heading != null && compassOn && (
        <p className="ia-chip ia-chip-on !py-1.5"><Navigation size={14} /> البوصلة تعمل — اتجاه جوالك الآن {fmtNum(Math.round(heading))}°</p>
      )}
      {heading == null && (
        <p className="text-[12.5px] ia-muted font-semibold text-center leading-6 max-w-md">
          المؤشر يُظهر زاوية القبلة من الشمال. فعّل البوصلة لتدوير القرص مع حركة جوالك، ووجه الجوال حتى يقع المؤشر في الأعلى.
        </p>
      )}

      <div className="flex flex-wrap gap-2 justify-center">
        <button onClick={() => { prayer.locate(); notify('جارٍ تحديد موقعك…') }} disabled={prayer.locating} className="ia-btn-gold px-4 py-2.5 rounded-xl text-sm inline-flex items-center gap-1.5">
          <MapPin size={16} /> {prayer.locating ? 'جارٍ التحديد…' : 'تحديد موقعي'}
        </button>
        <button onClick={enableCompass} className="ia-chip !py-2.5">
          <Compass size={16} className="ia-gold" /> تفعيل البوصلة
        </button>
      </div>
      <p className="ia-muted text-[13px] font-semibold">الموقع الحالي: <span className="ia-gold font-extrabold">{prayer.coords.label}</span></p>
    </div>
  )
}
