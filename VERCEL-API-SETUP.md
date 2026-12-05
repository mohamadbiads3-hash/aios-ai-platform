# إعداد وظائف API على Vercel

يحتوي المشروع الآن على وظائف Vercel ضمن نفس المستودع: `GET /api/healthz` و`POST /api/llm/provider/models` و`POST /api/llm/provider/chat`. لا تنشئ مشروع Vercel جديداً لإضافتها.

## متغيرات البيئة

تحتاج بيئة Vercel Production (وأي Preview تريد تفعيل الاستدلال فيه) إلى متغيرات Supabase العامة المستخدمة بالفعل في بناء الواجهة:

- `VITE_SUPABASE_URL` — عنوان مشروع Supabase.
- `VITE_SUPABASE_PUBLISHABLE_KEY` أو `VITE_SUPABASE_ANON_KEY` — المفتاح العام، وليس `service_role`.

يمكن بدلاً من أسماء Vite ضبط `SUPABASE_URL` و`SUPABASE_PUBLISHABLE_KEY` أو `SUPABASE_ANON_KEY` لتقتصر قيم المصادقة على دوال الخادم. لا تضف مفتاح `service_role` إلى هذه المسارات. يفضل عند توافره تعيين `APP_ORIGINS` إلى النطاقات الدقيقة المسموح بها، مفصولة بفواصل؛ يُقبل أيضاً الأصل المطابق لمضيف دالة Vercel نفسها.

## الحماية والسلوك

يجب أن يتضمن طلب المزود رمز الجلسة الحالي من Supabase في ترويسة Bearer. تتحقق الوظيفة من الرمز عبر `/auth/v1/user`، وتتحقق من الأصل، وتحد حجم JSON إلى 96KB، وتطبق حداً قصيراً للمعدل، ثم تعيد استخدام موصل `server/provider-llm.js`. مفتاح API الذي أدخله المستخدم يُمرر إلى المزود المختار فقط لذلك الطلب ولا يُخزن أو يسجل. حدود المعدل داخل ذاكرة وظيفة Vercel مؤقتة لكل نسخة تشغيل، وليست حصة عالمية مضمونة.

## التطوير المحلي

يجب تشغيل `npm run dev:full` لإقلاع Vite وExpress معاً. يمرر Vite `/api/healthz` و`/api/llm/*` إلى Express. ويمكن ضبط `VITE_LLM_API_BASE` عند الحاجة إلى خادم منفصل؛ عندها يتوقع فحص الصحة مسار `/healthz` على ذلك الخادم.

نجاح مسار API لا يعني توفر تدريب GPU، ولا يفعّل نماذج Manus المدمجة. هذه الوظائف تغطي استدلال مزود خارجي بمفتاح API يقدمه المستخدم.
