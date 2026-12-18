import { useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from './Icon'
import { auth } from '../lib/auth'
import { supabaseConfigured } from '../lib/supabaseClient'

/**
 * بوابة تسجيل الدخول: التصفح حر كضيف، لكن إرسال رسائل الذكاء الاصطناعي
 * يتطلب تسجيل الدخول بواسطة Google (مع حفظ البيانات في قاعدة Supabase السحابية).
 */
export default function LoginRequiredModal({ open, onClose, pushToast }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!open) return null
  const mount = document.getElementById('app-shell') || document.body

  const google = async () => {
    setBusy(true)
    setError('')
    try {
      await auth.signInWithGoogle()
    } catch (e) {
      setBusy(false)
      setError(e?.message || 'تعذّر بدء تسجيل الدخول بواسطة Google')
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="تسجيل الدخول مطلوب">
      <div className="w-full max-w-sm rounded-3xl border border-black/[0.08] bg-[#ffffff] p-6 text-center shadow-2xl anim-pop">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-500/20 border border-indigo-400/30 text-indigo-700"><Icon name="Lock" size={24} /></span>
        <h2 className="mt-4 text-[17px] font-black text-slate-900">تسجيل الدخول مطلوب للذكاء الاصطناعي</h2>
        <p className="mt-1.5 text-[12px] leading-relaxed text-slate-500">
          يمكنك تصفح المنصة كاملة بحرية دون حساب، لكن إرسال الرسائل للذكاء الاصطناعي يتطلب تسجيل الدخول بواسطة Google.
          بعد الدخول تُحفظ محادثاتك وإعداداتك في قاعدة البيانات السحابية الخاصة بك وتتزامن بين أجهزتك.
        </p>
        {supabaseConfigured ? (
          <>
            <button
              type="button"
              onClick={google}
              disabled={busy}
              className="mt-4 flex min-h-[46px] w-full items-center justify-center gap-2.5 rounded-xl bg-white px-4 text-[13px] font-extrabold text-slate-800 shadow-lg transition hover:bg-slate-100 disabled:opacity-60"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-[15px] font-black shadow-inner" style={{ color: '#4285F4' }}>G</span>
              {busy ? 'جارٍ الانتقال إلى Google…' : 'تسجيل الدخول بواسطة Google'}
            </button>
            <button
              type="button"
              onClick={() => { onClose?.(); window.location.hash = '#/settings' }}
              className="mt-2.5 text-[11px] font-bold text-indigo-700 hover:text-indigo-700 underline underline-offset-2"
            >
              أو سجّل الدخول بالبريد من الإعدادات ← الحساب والتخزين السحابي
            </button>
          </>
        ) : (
          <p className="mt-4 rounded-xl border border-amber-400/30 bg-amber-400/[0.08] px-3 py-2.5 text-[11.5px] leading-relaxed text-amber-700">
            قاعدة البيانات السحابية غير مُعدّة بعد على هذا النشر (متغيرات VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY مفقودة).
          </p>
        )}
        {error && <p role="alert" className="mt-2.5 text-[11.5px] font-bold text-rose-600">{error}</p>}
        <button
          type="button"
          onClick={() => { onClose?.(); pushToast?.('أكمل التصفح كضيف — يمكنك الدخول في أي وقت من الإعدادات', 'info') }}
          className="mt-3 w-full rounded-xl border border-black/[0.08] bg-black/[0.05] px-4 py-2.5 text-[12px] font-bold text-slate-800 transition hover:bg-black/[0.05]"
        >
          متابعة التصفح دون دخول
        </button>
        <p className="mt-3 text-[10px] leading-relaxed text-slate-500">
          الأدوات المحلية الفورية داخل المحادثة (حسابات وتحويلات واختبارات حسابية) تبقى متاحة لك كضيف.
        </p>
      </div>
    </div>,
    mount,
  )
}
