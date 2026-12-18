/**
 * تنظيف روابط ملاحظات الويب قبل إرسالها للمزودات ذات السياق الصغير:
 * روابط news.google.com التحويلية (مئات الأحرف من Base64) تسمّم سياق
 * SambaNova-class فترفض الطلب كاملًا (مُتحقق حيًّا) — تُستبدل بمصدرها النصي
 * بينما تبقى الروابط الحقيقية القصيرة كما هي.
 */
export function cleanWebNotesForProvider(notes) {
  return String(notes || '').replace(/\(https?:\/\/news\.google\.com\/[^)]+\)/g, '(رابط أخبار جوجل)')
}
