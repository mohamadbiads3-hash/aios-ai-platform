import { useEffect, useState } from 'react'
import Icon from './Icon'
import { auth } from '../lib/auth'
import { db } from '../lib/db'
import { supabaseConfigured } from '../lib/supabaseClient'

export default function CloudAccount() {
  const [user, setUser] = useState(() => auth.getCurrentUser())
  const [mode, setMode] = useState('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [importing, setImporting] = useState(false)

  useEffect(() => auth.onAuthChange(setUser), [])
  useEffect(() => auth.onPasswordRecovery(() => {
    setMode('update')
    setPassword('')
    setError('')
    setMessage('اختر كلمة مرور جديدة لحسابك.')
  }), [])

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')
    setBusy(true)
    try {
      if (mode === 'signup') {
        const result = await auth.signUp({ email, password, displayName })
        if (result.needsEmailConfirmation) {
          setMessage('أُنشئ الحساب. افتح رسالة التأكيد المرسلة إلى بريدك، ثم ارجع وسجّل الدخول.')
          setMode('signin')
          setPassword('')
        } else setMessage('تم إنشاء الحساب وتسجيل الدخول.')
      } else if (mode === 'forgot') {
        await auth.resetPassword(email)
        setMessage('أُرسل رابط إعادة تعيين كلمة المرور إذا كان البريد مسجلاً.')
      } else if (mode === 'update') {
        await auth.updatePassword(password)
        setMode('signin')
        setPassword('')
        setMessage('تم تحديث كلمة المرور. يمكنك متابعة استخدام حسابك.')
      } else {
        await auth.signIn({ email, password })
        setMessage('تم تسجيل الدخول. تُحفظ البيانات الجديدة في مساحة حسابك السحابية.')
        setPassword('')
      }
    } catch (exception) {
      setError(exception?.message || 'تعذّر إكمال العملية. تحقّق من الاتصال والبيانات ثم أعد المحاولة.')
    } finally {
      setBusy(false)
    }
  }

  const importLocal = async () => {
    setError('')
    setMessage('')
    setImporting(true)
    try {
      const result = await db.importLocalToCloud()
      setMessage(`اكتمل الاستيراد: ${result.imported} سجل، مع الإبقاء على ${result.keptRemote} سجل سحابي أحدث. لم تُحذف النسخة المحلية.`)
    } catch (exception) {
      setError(exception?.message || 'تعذّر استيراد بيانات الجهاز.')
    } finally {
      setImporting(false)
    }
  }

  const signOut = async () => {
    setError('')
    setMessage('')
    try { await auth.signOut(); setMessage('تم تسجيل الخروج. سيبقى وضع الضيف محلياً على هذا الجهاز.') }
    catch (exception) { setError(exception?.message || 'تعذّر تسجيل الخروج.') }
  }

  return (
    <section className="mb-5 rounded-2xl border border-cyan-300/15 bg-gradient-to-br from-cyan-400/[0.07] via-[#ffffff]/90 to-indigo-400/[0.06] p-4 md:p-5" aria-labelledby="cloud-account-title">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cyan-300/15 bg-cyan-300/[0.08] text-cyan-700"><Icon name="Cloud" size={18} /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="cloud-account-title" className="text-sm font-bold text-slate-900">الحساب والتخزين السحابي</h2>
            <span className={`rounded-full border px-2 py-0.5 text-[9.5px] font-semibold ${user ? 'border-emerald-300/20 bg-emerald-300/[0.08] text-emerald-700' : supabaseConfigured ? 'border-amber-300/20 bg-amber-300/[0.07] text-amber-700' : 'border-rose-300/20 bg-rose-300/[0.07] text-rose-600'}`}>
              {user ? 'حساب متصل' : supabaseConfigured ? 'وضع ضيف محلي' : 'يلزم إعداد Supabase'}
            </span>
          </div>
          <p className="mt-1 text-[11px] leading-5 text-slate-500">
            {user ? `تُحفظ المحادثات والإعدادات والمشاريع لهذا الحساب فقط. ${user.email || ''}` : supabaseConfigured ? 'يمكنك التصفح كضيف بحرية، لكن إرسال رسائل الذكاء الاصطناعي يتطلب تسجيل الدخول بواسطة Google — وتُزامَن بياناتك سحابيًا بعد الدخول.' : 'بعد إعداد مشروع Supabase الحقيقي ستُفعّل حسابات البريد والتخزين السحابي؛ لا تستخدم مفتاح service_role هنا.'}
          </p>
        </div>
      </div>

      {!supabaseConfigured ? (
        <div className="mt-4 rounded-xl border border-black/[0.08] bg-slate-100 p-3 text-[10.5px] leading-5 text-slate-700">
          أضف `VITE_SUPABASE_URL` و`VITE_SUPABASE_PUBLISHABLE_KEY` إلى متغيرات بناء Vercel بعد تشغيل migration في Supabase، ثم أعد نشر الواجهة. ملف `SUPABASE-SETUP.md` داخل المشروع يشرح الخطوات.
        </div>
      ) : user && mode !== 'update' ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {db.hasLocalData() && <button type="button" onClick={importLocal} disabled={importing} className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-cyan-300/15 bg-cyan-300/[0.07] px-3 text-[10.5px] font-semibold text-cyan-100 transition hover:bg-cyan-300/[0.12] disabled:opacity-50">
            <Icon name={importing ? 'Loader2' : 'UploadCloud'} size={13} className={importing ? 'animate-spin' : ''} /> استيراد بيانات هذا الجهاز
          </button>}
          <button type="button" onClick={signOut} className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-black/[0.08] px-3 text-[10.5px] font-semibold text-slate-700 transition hover:bg-black/[0.05]"><Icon name="LogOut" size={13} /> تسجيل الخروج</button>
          <div className="basis-full rounded-lg border border-black/[0.08] bg-slate-100 p-2.5">
            <p className="text-[9.5px] leading-5 text-slate-500">
              معرّف المستخدم (<span dir="ltr" className="codeblock">sub</span>) — للتحقق من جلستك عند استخدام الخدمات السحابية ومزامنة بياناتك:
            </p>
            <button
              type="button"
              title="نسخ معرّف المستخدم"
              onClick={() => {
                if (navigator.clipboard?.writeText) {
                  navigator.clipboard.writeText(user.id).then(() => setMessage('تم نسخ معرّف المستخدم.')).catch(() => setError('تعذّر النسخ التلقائي — انسخ المعرّف يدويًا.'))
                }
              }}
              className="group mt-1.5 flex w-full items-center gap-2 text-right codeblock text-[10.5px] text-indigo-700 bg-[#f8fafc] border border-black/[0.08] rounded-lg px-2 py-1.5 hover:border-indigo-400/40 transition-colors"
            >
              <Icon name="Copy" size={10} className="shrink-0 text-slate-500 group-hover:text-indigo-700" />
              <span dir="ltr" className="ltr flex-1 truncate text-left">{user.id}</span>
              <span className="text-[9px] text-slate-500 shrink-0">نسخ sub</span>
            </button>
          </div>
        </div>
      ) : (
        <>
        {supabaseConfigured && (
          <div className="mt-4">
            <button
              type="button"
              disabled={busy}
              onClick={async () => { setError(''); setBusy(true); try { await auth.signInWithGoogle() } catch (e) { setBusy(false); setError(e?.message || 'تعذّر الدخول بواسطة Google') } }}
              className="flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-xl bg-white px-4 text-[12.5px] font-extrabold text-slate-800 shadow transition hover:bg-slate-100 disabled:opacity-60"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-[15px] font-black shadow-inner" style={{ color: '#4285F4' }}>G</span>
              الدخول بواسطة Google — الأسرع
            </button>
            <div className="flex items-center gap-2.5 mt-3.5" aria-hidden="true">
              <span className="h-px flex-1 bg-black/[0.05]" />
              <span className="text-[10px] font-bold text-slate-500">أو بالبريد الإلكتروني</span>
              <span className="h-px flex-1 bg-black/[0.05]" />
            </div>
          </div>
        )}
        <form onSubmit={submit} className="mt-4 grid gap-2 sm:grid-cols-2">
          {mode === 'signup' && <label className="sm:col-span-2 text-[10.5px] text-slate-500">الاسم المعروض<input value={displayName} onChange={(event) => setDisplayName(event.target.value)} autoComplete="name" maxLength={80} className="mt-1.5 min-h-[40px] w-full rounded-lg border border-black/[0.08] bg-slate-100 px-3 text-[12px] text-slate-900 outline-none focus:border-cyan-300/40" /></label>}
          <label className="text-[10.5px] text-slate-500">البريد الإلكتروني<input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" className="mt-1.5 min-h-[40px] w-full rounded-lg border border-black/[0.08] bg-slate-100 px-3 text-[12px] text-slate-900 outline-none focus:border-cyan-300/40" /></label>
          {mode !== 'forgot' && <label className="text-[10.5px] text-slate-500">{mode === 'update' ? 'كلمة المرور الجديدة' : 'كلمة المرور'}<input type="password" required minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={mode === 'signup' || mode === 'update' ? 'new-password' : 'current-password'} className="mt-1.5 min-h-[40px] w-full rounded-lg border border-black/[0.08] bg-slate-100 px-3 text-[12px] text-slate-900 outline-none focus:border-cyan-300/40" /></label>}
          <div className="sm:col-span-2 flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy} className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-cyan-600 px-4 text-[11px] font-bold text-slate-900 transition hover:bg-cyan-500 disabled:opacity-50"><Icon name={busy ? 'Loader2' : 'Cloud'} size={13} className={busy ? 'animate-spin' : ''} />{mode === 'signup' ? 'إنشاء حساب' : mode === 'forgot' ? 'إرسال رابط الاستعادة' : mode === 'update' ? 'حفظ كلمة المرور الجديدة' : 'تسجيل الدخول'}</button>
            {mode === 'signin' && <button type="button" onClick={() => { setMode('signup'); setError(''); setMessage('') }} className="min-h-[38px] px-2 text-[10.5px] font-semibold text-cyan-700 hover:text-slate-900">إنشاء حساب جديد</button>}
            {mode === 'signin' && <button type="button" onClick={() => { setMode('forgot'); setError(''); setMessage('') }} className="min-h-[38px] px-2 text-[10.5px] text-slate-500 hover:text-slate-900">نسيت كلمة المرور؟</button>}
            {mode !== 'signin' && <button type="button" onClick={() => { setMode('signin'); setError(''); setMessage('') }} className="min-h-[38px] px-2 text-[10.5px] text-slate-500 hover:text-slate-900">العودة لتسجيل الدخول</button>}
          </div>
        </form>
        </>
      )}

      {message && <p role="status" className="mt-3 rounded-lg border border-emerald-300/15 bg-emerald-300/[0.05] px-3 py-2 text-[10.5px] leading-5 text-emerald-700">{message}</p>}
      {error && <p role="alert" className="mt-3 rounded-lg border border-rose-300/15 bg-rose-300/[0.05] px-3 py-2 text-[10.5px] leading-5 text-rose-600">{error}</p>}
      <p className="mt-3 text-[9.5px] leading-5 text-slate-500">الحساب مستقل. بيانات المصدر السابق لا تُنقل تلقائيًا، والاستيراد اليدوي لا يحذف النسخة الأصلية.</p>
    </section>
  )
}
