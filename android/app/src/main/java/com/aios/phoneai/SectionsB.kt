package com.aios.phoneai

import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import android.webkit.WebView
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.random.Random

private fun openUrl(ctx: Context, url: String) {
    try {
        ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
    } catch (_: Exception) {
    }
}

// ═══════════════════════ استوديو بناء التطبيقات ═══════════════════════

private fun tplCss(color: String): String = """
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#070A12;color:#E2E8F0;min-height:100vh}
.grad{background:linear-gradient(135deg,$color,#6366F1)}
h1,h2{color:#fff}.muted{color:#94A3B8}.btn{display:inline-block;border:0;cursor:pointer;color:#fff;background:linear-gradient(135deg,$color,#6366F1);padding:11px 20px;border-radius:12px;font-weight:700;font-size:14px}
.card{background:rgba(15,23,42,.72);border:1px solid rgba(255,255,255,.08);border-radius:18px;padding:18px}
input{width:100%;background:rgba(2,6,23,.6);border:1px solid rgba(255,255,255,.1);border-radius:12px;color:#fff;padding:12px;font-size:15px}
</style>
"""

private fun tplLanding(name: String, color: String): String = """<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>$name</title>${tplCss(color)}</head><body>
<div style="max-width:900px;margin:0 auto;padding:28px 18px">
<div style="text-align:center;padding:44px 10px 28px"><div class="grad" style="width:64px;height:64px;border-radius:18px;margin:0 auto;display:flex;align-items:center;justify-content:center;font-size:30px;color:#fff;font-weight:900">⚡</div>
<h1 style="font-size:32px;margin:16px 0 8px">$name</h1><p class="muted" style="font-size:16px;line-height:1.8">مرحبًا بك في $name — صفحة هبوط جاهزة يمكنك تعديلها ومشاركتها.</p>
<button class="btn" onclick="document.getElementById('features').scrollIntoView({behavior:'smooth'})">اكتشف المزايا</button></div>
<div id="features" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px">
<div class="card"><h2>⚡ سريع</h2><p class="muted">واجهة خفيفة تُفتح فورًا على أي جهاز.</p></div>
<div class="card"><h2>🎨 جميل</h2><p class="muted">تصميم داكن أنيق بهوية المنصة نفسها.</p></div>
<div class="card"><h2>📱 متجاوب</h2><p class="muted">يعمل على الهاتف وسطح المكتب بنفس الجودة.</p></div>
</div>
<div class="card" style="margin-top:16px;text-align:center"><h2>اشترك الآن</h2><p class="muted">اترك بريدك وسنرسل لك الجديد.</p><div style="display:flex;gap:8px;max-width:420px;margin:10px auto 0"><input id="em" type="email" placeholder="بريدك الإلكتروني"><button class="btn" onclick="sub()">اشتراك</button></div><p id="msg" style="color:#6EE7B7"></p></div>
</div><script>function sub(){var e=document.getElementById('em').value;document.getElementById('msg').textContent=e?'تم الاستلام! شكرًا لاشتراكك.':'أدخل بريدًا صحيحًا أولًا.'}</script></body></html>"""

private fun tplStore(name: String, color: String): String = """<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>$name</title>${tplCss(color)}</head><body>
<div style="max-width:960px;margin:0 auto;padding:22px 18px">
<div style="display:flex;justify-content:space-between;align-items:center"><h1 style="margin:0;font-size:24px">🛍️ $name</h1><div class="card" style="padding:8px 14px">السلة: <b id="cart">0</b></div></div>
<p class="muted">منتجات مختارة — أضف إلى السلة وجرّب الحساب.</p>
<div id="grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:14px;margin-top:16px"></div>
<div class="card" style="margin-top:16px;display:flex;justify-content:space-between;align-items:center"><div>المجموع: <b id="total" style="font-size:18px">0</b> ₪</div><button class="btn" onclick="buy()">إتمام الشراء</button></div>
<p id="msg" style="color:#6EE7B7"></p></div>
<script>
var PRODUCTS=[{n:'عطر فاخر',p:149,e:'🌸'},{n:'ساعة ذكية',p:299,e:'⌚'},{n:'سماعات لاسلكية',p:129,e:'🎧'},{n:'حقيبة جلد',p:199,e:'👜'},{n:'نظارة شمسية',p:89,e:'🕶️'},{n:'حذاء رياضي',p:249,e:'👟'}];
var cart=0,total=0;
PRODUCTS.forEach(function(pr,i){var d=document.createElement('div');d.className='card';d.innerHTML='<div style="font-size:42px;text-align:center">'+pr.e+'</div><h2 style="font-size:16px">'+pr.n+'</h2><p class="muted">'+pr.p+' ₪</p><button class="btn" style="width:100%">أضف إلى السلة</button>';d.querySelector('button').onclick=function(){cart++;total+=pr.p;document.getElementById('cart').textContent=cart;document.getElementById('total').textContent=total};document.getElementById('grid').appendChild(d)});
function buy(){document.getElementById('msg').textContent=cart?('تم الشراء! عدد الأصناف: '+cart+' — المجموع '+total+' ₪'):'السلة فارغة — أضف منتجًا أولًا.'}
</script></body></html>"""

private fun tplCalc(name: String, color: String): String = """<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>$name</title>${tplCss(color)}</head><body>
<div style="max-width:420px;margin:0 auto;padding:26px 18px"><h1 style="text-align:center">$name</h1>
<div class="card"><div id="disp" style="font-size:34px;font-weight:800;text-align:left;min-height:48px;color:#fff;direction:ltr">0</div>
<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:9px;margin-top:14px" id="keys"></div></div></div>
<script>
var cur='0',fresh=true;
var KEYS=['7','8','9','÷','4','5','6','×','1','2','3','−','0','.','=','+','C','±','⌫','%'];
var box=document.getElementById('keys');
KEYS.forEach(function(k){var b=document.createElement('button');b.textContent=k;b.className='btn';b.style.padding='15px 0';b.style.fontSize='17px';b.onclick=function(){press(k)};box.appendChild(b)});
function show(){document.getElementById('disp').textContent=cur}
function press(k){if(k==='C'){cur='0';fresh=true}
else if(k==='='){try{var e=cur.replace(/÷/g,'/').replace(/×/g,'*').replace(/−/g,'-');var v=Function('return('+e+')')();cur=isFinite(v)?String(Math.round(v*1e8)/1e8):'خطأ'}catch(e){cur='خطأ'}fresh=true}
else if(k==='⌫'){cur=cur.length>1?cur.slice(0,-1):'0'}
else if(k==='±'){cur=cur.startsWith('-')?cur.slice(1):'-'+cur}
else if(k==='%'){var v=parseFloat(cur);cur=isNaN(v)?cur:String(v/100)}
else{if(fresh||cur==='0'||cur==='خطأ'){cur=k;fresh=false}else{cur+=k}}
show()}
show();
</script></body></html>"""

private fun tplSnake(name: String, color: String): String = """<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>$name</title>${tplCss(color)}</head><body>
<div style="max-width:520px;margin:0 auto;padding:22px 18px;text-align:center"><h1>$name</h1>
<p class="muted">النقاط: <b id="score" style="color:#fff">0</b> — استخدم الأسهم أو الأزرار بالأسفل</p>
<canvas id="cv" width="360" height="360" style="width:min(92vw,360px);height:auto;background:#0B101E;border:1px solid rgba(255,255,255,.12);border-radius:16px"></canvas>
<div style="margin-top:12px;display:grid;grid-template-columns:repeat(3,64px);gap:8px;justify-content:center">
<span></span><button class="btn" data-d="up">▲</button><span></span>
<button class="btn" data-d="left">◀</button><button class="btn" id="go">ابدأ</button><button class="btn" data-d="right">▶</button>
<span></span><button class="btn" data-d="down">▼</button><span></span></div></div>
<script>
var cv=document.getElementById('cv'),g=cv.getContext('2d'),N=18,cell=360/N,snake=[{x:9,y:9}],dir={x:1,y:0},food={x:3,y:3},score=0,timer=null;
function draw(){g.fillStyle='#0B101E';g.fillRect(0,0,360,360);g.fillStyle='#F43F5E';g.beginPath();g.arc(food.x*cell+cell/2,food.y*cell+cell/2,cell*0.35,0,7);g.fill();snake.forEach(function(s,i){g.fillStyle=i?'#6366F1':'#3B82F6';g.fillRect(s.x*cell+1,s.y*cell+1,cell-2,cell-2)})}
function placeFood(){food={x:Math.floor(Math.random()*N),y:Math.floor(Math.random()*N)}}
function step(){var h={x:snake[0].x+dir.x,y:snake[0].y+dir.y};if(h.x<0||h.y<0||h.x>=N||h.y>=N||snake.some(function(s){return s.x===h.x&&s.y===h.y})){clearInterval(timer);timer=null;document.getElementById('go').textContent='العب مجددًا';return}snake.unshift(h);if(h.x===food.x&&h.y===food.y){score++;document.getElementById('score').textContent=score;placeFood()}else snake.pop();draw()}
function setDir(d){var m={up:{x:0,y:-1},down:{x:0,y:1},left:{x:-1,y:0},right:{x:1,y:0}};var n=m[d];if(n&&!(n.x===-dir.x&&n.y===-dir.y))dir=n}
document.addEventListener('keydown',function(e){var map={ArrowUp:'up',ArrowDown:'down',ArrowLeft:'left',ArrowRight:'right'};if(map[e.key]){setDir(map[e.key]);e.preventDefault()}});
document.querySelectorAll('[data-d]').forEach(function(b){b.onclick=function(){setDir(b.dataset.d)}});
document.getElementById('go').onclick=function(){snake=[{x:9,y:9}];dir={x:1,y:0};score=0;document.getElementById('score').textContent=0;placeFood();draw();if(timer)clearInterval(timer);timer=setInterval(step,130);this.textContent='جارية…'};
draw();
</script></body></html>"""

@Composable
fun BuilderSection(store: PrefsStore, log: (String) -> Unit) {
    val context = LocalContext.current
    val templates = listOf("صفحة هبوط", "متجر", "آلة حاسبة", "لعبة ثعبان")
    val palette = listOf(
        "أزرق" to "#3B82F6", "نيلي" to "#6366F1", "زمردي" to "#10B981", "وردي" to "#F43F5E", "عنبري" to "#F59E0B",
    )
    var tpl by remember { mutableIntStateOf(0) }
    var colorIdx by remember { mutableIntStateOf(0) }
    var appName by remember { mutableStateOf("") }
    var prompt by remember { mutableStateOf("") }
    var html by remember { mutableStateOf("") }
    var status by remember { mutableStateOf<String?>(null) }
    var projects by remember {
        mutableStateOf(store.list("builder_projects").mapNotNull {
            val p = dec(it); if (p.size < 3) null else Triple(p[0], p[1], p[2])
        })
    }

    fun saveProjects() = store.saveList("builder_projects", projects.map { enc(it.first, it.second, it.third) })

    fun generate(fromPrompt: Boolean = false) {
        var name = appName.trim()
        var t = tpl
        if (fromPrompt) {
            val p = prompt.lowercase()
            t = when {
                listOf("متجر", "شراء", "منتج", "بيع", "سلة").any { prompt.contains(it) } -> 1
                listOf("لعبة", "ثعبان").any { prompt.contains(it) } -> 3
                listOf("حاسبة", "حساب", "أرقام").any { prompt.contains(it) } -> 2
                else -> 0
            }
            tpl = t
            if (name.isBlank()) {
                name = prompt.replace("ابنِ لي", "").replace("اصنع لي", "").replace("أريد", "")
                    .replace("تطبيق", "").trim().take(24).ifBlank { "تطبيقي" }
                appName = name
            }
            @Suppress("UNUSED_EXPRESSION") p
        }
        if (name.isBlank()) name = "تطبيقي"
        val color = palette[colorIdx].second
        html = when (t) {
            1 -> tplStore(name, color)
            2 -> tplCalc(name, color)
            3 -> tplSnake(name, color)
            else -> tplLanding(name, color)
        }
        status = "تم توليد «$name» بقالب ${templates[t]} — عاينه بالأسفل ثم احفظه أو شاركه."
    }

    fun shareCurrent() {
        if (html.isBlank()) return
        try {
            val dir = File(context.getExternalFilesDir(null), "exports").apply { mkdirs() }
            val safe = appName.trim().ifBlank { "aios-app" }
            val f = File(dir, safe.replace(Regex("[^\\w\\-\\u0600-\\u06FF ]"), "_") + ".html")
            f.writeText(html)
            val uri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider", f)
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = "text/html"
                putExtra(Intent.EXTRA_STREAM, uri)
                putExtra(Intent.EXTRA_SUBJECT, appName.ifBlank { "تطبيقي" })
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            context.startActivity(Intent.createChooser(intent, "مشاركة ملف التطبيق"))
        } catch (e: Exception) {
            status = "تعذّرت المشاركة: ${e.message}"
        }
    }

    val webView = remember {
        WebView(context).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
        }
    }
    LaunchedEffect(html) {
        if (html.isNotBlank()) webView.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
    }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        SectionTitle("استوديو بناء التطبيقات", "ابنِ تطبيق ويب صغيرًا من قالب جاهز أو من وصف، عاينه هنا، احفظه وشارك ملفه.")

        GlassCardBox {
            SectionLabel("1) نوع التطبيق")
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()).padding(top = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                templates.forEachIndexed { i, name ->
                    val sel = tpl == i
                    Box(
                        Modifier.clip(RoundedCornerShape(999.dp))
                            .background(if (sel) SecondaryIndigo.copy(alpha = 0.18f) else Color.White.copy(alpha = 0.04f))
                            .border(1.dp, if (sel) Indigo400.copy(alpha = 0.4f) else HairBorder, RoundedCornerShape(999.dp))
                            .clickable { tpl = i }
                            .padding(horizontal = 13.dp, vertical = 8.dp),
                    ) { Text(name, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = if (sel) Color.White else Muted) }
                }
            }
            Spacer(Modifier.height(10.dp))
            SectionLabel("2) لون التطبيق")
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(top = 4.dp)) {
                palette.forEachIndexed { i, (label, hex) ->
                    val sel = colorIdx == i
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Box(
                            Modifier.size(36.dp).clip(RoundedCornerShape(999.dp))
                                .background(Brush.horizontalGradient(listOf(Color(android.graphics.Color.parseColor(hex)), SecondaryIndigo)))
                                .border(2.dp, if (sel) Color.White else Color.Transparent, RoundedCornerShape(999.dp))
                                .clickable { colorIdx = i },
                        )
                        Text(label, fontSize = 9.5.sp, color = if (sel) Color.White else Muted, modifier = Modifier.padding(top = 3.dp))
                    }
                }
            }
            Spacer(Modifier.height(10.dp))
            SectionLabel("3) اسم التطبيق ووصفه")
            FieldBox(appName, { appName = it }, "اسم تطبيقك…", singleLine = true)
            Spacer(Modifier.height(8.dp))
            FieldBox(prompt, { prompt = it }, "أو صِف فكرتك: ابنِ لي متجر عطور…", minLines = 2)
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                GradientButton("توليد التطبيق", true, Modifier.weight(1f)) { generate(false) }
                GhostButton("ابنِ من الوصف", prompt.isNotBlank()) { generate(true) }
            }
        }

        if (html.isBlank()) {
            GlassCardBox {
                Text("لم تولّد شيئًا بعد.", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Color.White)
                Text("اختر قالبًا ولونًا واسمًا ثم اضغط «توليد التطبيق» — أو اكتب وصفًا واضغط «ابنِ من الوصف» وسيُختار القالب المناسب. ستظهر المعاينة هنا.", fontSize = 12.sp, lineHeight = 19.sp, color = Muted, modifier = Modifier.padding(top = 5.dp))
            }
        } else {
            GlassCardBox {
                SectionLabel("معاينة حية")
                AndroidView(
                    factory = { webView },
                    modifier = Modifier.fillMaxWidth().height(410.dp).padding(top = 8.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .border(1.dp, HairBorder, RoundedCornerShape(14.dp)),
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 10.dp)) {
                    GradientButton("حفظ المشروع", true, Modifier.weight(1f)) {
                        val name = appName.trim().ifBlank { "تطبيقي" }
                        projects = listOf(Triple(name, System.currentTimeMillis().toString(), html)) + projects
                        saveProjects(); status = "حُفظ «$name» في مشاريعك بالأسفل ✓"; log("حفظ مشروع تطبيق من الاستوديو")
                    }
                    GhostButton("مشاركة HTML", true) { shareCurrent() }
                }
            }
        }

        status?.let {
            Text(it, fontSize = 12.sp, lineHeight = 18.sp, color = Color(0xFF6EE7B7), modifier = Modifier.padding(horizontal = 4.dp))
        }

        if (projects.isNotEmpty()) {
            SectionLabel("مشاريعي المحفوظة")
            projects.forEachIndexed { idx, pr ->
                GlassCardBox {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(pr.first, fontSize = 13.5.sp, fontWeight = FontWeight.Bold, color = Color.White)
                            Text(fmtTime(pr.second.toLongOrNull() ?: 0L), fontSize = 10.5.sp, color = LabelColor, modifier = Modifier.padding(top = 2.dp))
                        }
                        GhostButton("فتح", true) {
                            appName = pr.first; html = pr.third
                            status = "فُتح مشروع «${pr.first}» في المعاينة."
                        }
                        Spacer(Modifier.width(6.dp))
                        GhostButton("حذف", true) {
                            projects = projects.toMutableList().also { it.removeAt(idx) }; saveProjects()
                        }
                    }
                }
            }
        }
    }
}

// ═══════════════════════ مركز التحكم بالكمبيوتر ═══════════════════════

private suspend fun bridgeRequest(base: String, token: String, path: String, body: String?): Pair<Int, String> =
    withContext(Dispatchers.IO) {
        val conn = (URL(base.trimEnd('/') + path).openConnection() as HttpURLConnection).apply {
            connectTimeout = 7000
            readTimeout = 30000
            if (body != null) {
                requestMethod = "POST"
                setRequestProperty("Content-Type", "application/json")
                doOutput = true
            }
            if (token.isNotBlank()) setRequestProperty("x-aios-bridge-token", token.trim())
        }
        if (body != null) conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
        val code = conn.responseCode
        val stream = if (code in 200..299) conn.inputStream else conn.errorStream
        val text = stream?.bufferedReader()?.readText() ?: ""
        conn.disconnect()
        code to text
    }

private fun bridgeObj(text: String): JSONObject {
    val o = JSONObject(text)
    if (!o.optBoolean("ok", true)) throw Exception(o.optString("error", "فشل تنفيذ العملية على الجسر"))
    return o
}

@Composable
fun PcSection(store: PrefsStore, log: (String) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var baseUrl by remember { mutableStateOf(store.str("bridge_url", "http://127.0.0.1:8090")) }
    var token by remember { mutableStateOf(store.str("bridge_token")) }
    var busy by remember { mutableStateOf<String?>(null) }
    var status by remember { mutableStateOf<String?>(null) }
    var windows by remember { mutableStateOf<List<Pair<String, String>>>(emptyList()) }
    var apps by remember { mutableStateOf<List<String>>(emptyList()) }
    var shot by remember { mutableStateOf<androidx.compose.ui.graphics.ImageBitmap?>(null) }
    var screenText by remember { mutableStateOf("") }
    var clipText by remember { mutableStateOf("") }
    var execCmd by remember { mutableStateOf("") }
    var execOut by remember { mutableStateOf("") }

    fun act(label: String, block: suspend () -> String) {
        scope.launch {
            busy = label
            try {
                status = block()
            } catch (e: Exception) {
                status = "خطأ: ${e.message ?: "تعذّر الاتصال"}"
            } finally {
                busy = null
            }
        }
    }

    fun doPost(payload: JSONObject): JSONObject {
        val (code, text) = kotlinx.coroutines.runBlocking {
            bridgeRequest(baseUrl, token, "/api/pc/do", payload.toString())
        }
        if (code !in 200..299 && text.isBlank()) throw Exception("فشل الطلب (HTTP $code)")
        return bridgeObj(text)
    }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        SectionTitle("مركز التحكم بالكمبيوتر", "تحكم في كمبيوترك من هاتفك عبر جسر AIOS المحلي — بنفس بروتوكول الموقع.")

        GlassCardBox {
            SectionLabel("اتصال الجسر")
            FieldBox(baseUrl, { baseUrl = it; store.putStr("bridge_url", it) }, "http://127.0.0.1:8090", singleLine = true)
            Spacer(Modifier.height(8.dp))
            FieldBox(token, { token = it; store.putStr("bridge_token", it) }, "توكن الجسر (من نافذة تشغيل الجسر على الكمبيوتر)…", singleLine = true)
            Text(
                "ملاحظة: الجسر يستمع على الكمبيوتر نفسه (127.0.0.1). من الهاتف استخدم عنوانًا تصل منه إلى الكمبيوتر عبر شبكتك أو نفق آمن، مع التوكن نفسه — وبدونه ستظهر رسالة «غير متصل» بصراحة.",
                fontSize = 11.sp, lineHeight = 17.sp, color = Muted, modifier = Modifier.padding(top = 8.dp),
            )
            Spacer(Modifier.height(9.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                GradientButton(if (busy == "فحص الاتصال") "جارٍ الفحص…" else "فحص الاتصال", busy == null, Modifier.weight(1f)) {
                    act("فحص الاتصال") {
                        val (_, text) = bridgeRequest(baseUrl, token, "/api/pc/ping", null)
                        val o = JSONObject(text)
                        log("فحص اتصال جسر الكمبيوتر")
                        "متصل ✓ جسر إصدار ${o.optInt("version")} على ${o.optString("hostname")} — ${o.optString("cpu")}"
                    }
                }
                GhostButton("فتح موقع المنصة", true) { openUrl(context, "https://mohamad-aios-platform-gamma.vercel.app") }
            }
        }

        GlassCardBox {
            SectionLabel("إجراءات سريعة على الكمبيوتر")
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                GhostButton("النوافذ المفتوحة", busy == null, Modifier.weight(1f)) {
                    act("النوافذ") {
                        val o = withContext(Dispatchers.IO) { doPost(JSONObject().put("op", "window.list")) }
                        val arr = o.optJSONArray("windows") ?: org.json.JSONArray()
                        windows = List(arr.length()) { i ->
                            val w = arr.optJSONObject(i)
                            (w?.optString("title") ?: "") to (w?.optString("app") ?: "")
                        }
                        "وجد ${windows.size} نافذة — اضغط أي نافذة لتركيزها على الكمبيوتر."
                    }
                }
                GhostButton("قائمة التطبيقات", busy == null, Modifier.weight(1f)) {
                    act("التطبيقات") {
                        val o = withContext(Dispatchers.IO) { doPost(JSONObject().put("op", "app.list")) }
                        val arr = o.optJSONArray("apps") ?: org.json.JSONArray()
                        apps = List(arr.length()) { i -> arr.optJSONObject(i)?.optString("name") ?: "" }.filter { it.isNotBlank() }
                        "وجد ${apps.size} تطبيقًا — اضغط أي تطبيق لتشغيله على الكمبيوتر."
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                GhostButton("لقطة شاشة", busy == null, Modifier.weight(1f)) {
                    act("لقطة") {
                        val o = withContext(Dispatchers.IO) { doPost(JSONObject().put("op", "shot.capture")) }
                        val dataUrl = o.optString("dataUrl")
                        if (dataUrl.startsWith("data:")) {
                            val bytes = Base64.decode(dataUrl.substringAfter(","), Base64.DEFAULT)
                            val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                            if (bmp != null) shot = bmp.asImageBitmap()
                            "تم التقاط شاشة الكمبيوتر (${o.optInt("bytes")} بايت)."
                        } else {
                            o.optString("note", "الصورة كبيرة جدًا للعرض هنا.")
                        }
                    }
                }
                GhostButton("نص الشاشة", busy == null, Modifier.weight(1f)) {
                    act("نص الشاشة") {
                        val o = withContext(Dispatchers.IO) { doPost(JSONObject().put("op", "screen.text")) }
                        screenText = o.optString("text")
                        "تمت قراءة نص النافذة الأمامية (${o.optInt("lines")} سطرًا)."
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                GhostButton("حافظة الكمبيوتر", busy == null, Modifier.weight(1f)) {
                    act("الحافظة") {
                        val o = withContext(Dispatchers.IO) { doPost(JSONObject().put("op", "clip.get")) }
                        clipText = o.optString("text")
                        "تم جلب حافظة الكمبيوتر."
                    }
                }
                GhostButton("معلومات الشاشة", busy == null, Modifier.weight(1f)) {
                    act("معلومات") {
                        val o = withContext(Dispatchers.IO) { doPost(JSONObject().put("op", "screen.info")) }
                        val s = o.optJSONObject("screen") ?: JSONObject()
                        val w = s.optJSONObject("width"); val h = s.optJSONObject("height")
                        "شاشة الكمبيوتر: ${if (s.has("width")) "${s.optInt("width")}×${s.optInt("height")}" else "غير متاحة"}"
                    }
                }
            }
            busy?.let { Text("جارٍ التنفيذ: $it…", fontSize = 11.5.sp, color = Indigo300, modifier = Modifier.padding(top = 9.dp)) }
            status?.let { Text(it, fontSize = 12.sp, lineHeight = 18.sp, color = SoftInk, modifier = Modifier.padding(top = 9.dp)) }
        }

        shot?.let { bmp ->
            GlassCardBox {
                SectionLabel("شاشة الكمبيوتر الآن")
                Image(
                    bitmap = bmp,
                    contentDescription = "لقطة شاشة الكمبيوتر",
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxWidth().height(210.dp).padding(top = 8.dp).clip(RoundedCornerShape(12.dp)),
                )
            }
        }

        if (windows.isNotEmpty()) {
            GlassCardBox {
                SectionLabel("النوافذ (اضغط للتركيز)")
                windows.forEach { (title, app) ->
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.fillMaxWidth().padding(top = 8.dp)
                            .clip(RoundedCornerShape(10.dp)).background(Color.White.copy(alpha = 0.03f))
                            .border(1.dp, HairBorder, RoundedCornerShape(10.dp))
                            .clickable {
                                act("تركيز نافذة") {
                                    withContext(Dispatchers.IO) { doPost(JSONObject().put("op", "window.focus").put("title", title)) }
                                    "تم تركيز نافذة «$title» على الكمبيوتر."
                                }
                            }
                            .padding(horizontal = 10.dp, vertical = 9.dp),
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(title.ifBlank { app }, fontSize = 12.5.sp, color = Ink, maxLines = 1)
                            if (app.isNotBlank()) Text(app, fontSize = 10.5.sp, color = LabelColor)
                        }
                        Text("تركيز", fontSize = 11.sp, color = Indigo300)
                    }
                }
            }
        }

        if (apps.isNotEmpty()) {
            GlassCardBox {
                SectionLabel("التطبيقات (اضغط للتشغيل على الكمبيوتر)")
                apps.take(60).forEach { appName ->
                    Text(
                        appName,
                        fontSize = 12.5.sp,
                        color = Ink,
                        modifier = Modifier.fillMaxWidth().padding(top = 8.dp)
                            .clip(RoundedCornerShape(10.dp)).background(Color.White.copy(alpha = 0.03f))
                            .border(1.dp, HairBorder, RoundedCornerShape(10.dp))
                            .clickable {
                                act("تشغيل تطبيق") {
                                    withContext(Dispatchers.IO) { doPost(JSONObject().put("op", "app.launch").put("name", appName)) }
                                    "تم طلب تشغيل «$appName» على الكمبيوتر."
                                }
                            }
                            .padding(horizontal = 10.dp, vertical = 9.dp),
                    )
                }
            }
        }

        if (screenText.isNotEmpty()) {
            GlassCardBox {
                SectionLabel("نص النافذة الأمامية على الكمبيوتر")
                Text(screenText.take(3000), fontSize = 12.sp, lineHeight = 19.sp, color = SoftInk, modifier = Modifier.padding(top = 6.dp))
            }
        }
        if (clipText.isNotEmpty()) {
            GlassCardBox {
                SectionLabel("حافظة الكمبيوتر")
                Text(clipText.take(2000), fontSize = 12.5.sp, lineHeight = 19.sp, color = SoftInk, modifier = Modifier.padding(top = 6.dp))
            }
        }

        GlassCardBox {
            SectionLabel("أمر طرفي على الكمبيوتر (متقدم)")
            FieldBox(execCmd, { execCmd = it }, "مثال: hostname", singleLine = true)
            Spacer(Modifier.height(8.dp))
            GradientButton("تشغيل الأمر", execCmd.isNotBlank() && busy == null) {
                act("تنفيذ أمر") {
                    val (_, text) = bridgeRequest(baseUrl, token, "/api/pc/exec", JSONObject().put("command", execCmd).toString())
                    val out = try { JSONObject(text).optString("output", text) } catch (_: Exception) { text }
                    execOut = out.take(4000)
                    "اكتمل تنفيذ الأمر على الكمبيوتر."
                }
            }
            if (execOut.isNotEmpty()) {
                Text(execOut, fontSize = 11.5.sp, lineHeight = 18.sp, color = Color(0xFF86EFAC), modifier = Modifier.padding(top = 9.dp))
            }
        }

        Text(
            "التحكم البصري الكامل المتقدم (فأرة بحركة حقيقية، كتابة، ألعاب) يتم عبر موقع المنصة على الكمبيوتر نفسه حيث يعمل الجسر محليًا — هذا القسم يعرض نفس الجسر والعمليات الأساسية من الهاتف.",
            fontSize = 11.sp, lineHeight = 17.sp, color = LabelColor, modifier = Modifier.padding(horizontal = 4.dp),
        )
    }
}

// ═══════════════════════ الإعدادات المركزية ═══════════════════════

@Composable
fun SettingsSection(
    store: PrefsStore,
    accentId: String,
    onAccent: (String) -> Unit,
    autoLoad: Boolean,
    onAutoLoad: (Boolean) -> Unit,
    onOpenSetup: () -> Unit,
    onClearAll: () -> Unit,
) {
    val context = LocalContext.current
    var confirmClear by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        SectionTitle("الإعدادات المركزية", "لون المنصة وتشغيل النماذج وحفظ بياناتك على الهاتف.")

        GlassCardBox {
            SectionLabel("لون المنصة (نفس ألوان الموقع)")
            ACCENTS.forEach { (id, triple) ->
                val sel = accentId == id
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth().padding(top = 9.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(if (sel) SecondaryIndigo.copy(alpha = 0.13f) else Color.Transparent)
                        .border(1.dp, if (sel) Indigo400.copy(alpha = 0.35f) else Color.Transparent, RoundedCornerShape(12.dp))
                        .clickable { onAccent(id) }
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                ) {
                    Box(
                        Modifier.size(32.dp).clip(RoundedCornerShape(10.dp))
                            .background(Brush.horizontalGradient(listOf(Color(triple.second), Color(triple.third)))),
                    )
                    Spacer(Modifier.width(10.dp))
                    Text(triple.first, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Ink, modifier = Modifier.weight(1f))
                    if (sel) Text("✓", fontSize = 15.sp, color = Indigo300)
                }
            }
        }

        GlassCardBox {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("تشغيل النموذج المنزّل تلقائيًا", fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold, color = Color.White)
                    Text("عند فتح التطبيق، حمّل أول نموذج منزّل على الجهاز وابدأ المحادثة فورًا.", fontSize = 11.5.sp, lineHeight = 17.sp, color = Muted, modifier = Modifier.padding(top = 3.dp))
                }
                Box(
                    Modifier.width(48.dp).height(27.dp).clip(RoundedCornerShape(999.dp))
                        .background(if (autoLoad) Color(0xFF10B981) else Color.White.copy(alpha = 0.12f))
                        .clickable { onAutoLoad(!autoLoad) }
                        .padding(3.dp),
                    contentAlignment = if (autoLoad) Alignment.CenterEnd else Alignment.CenterStart,
                ) {
                    Box(Modifier.size(21.dp).clip(RoundedCornerShape(999.dp)).background(Color.White))
                }
            }
        }

        GlassCardBox {
            SectionLabel("التهيئة والحساب المحلي")
            Text("التطبيق يعمل على الجهاز دون حساب — بياناتك (ملاحظات، بطاقات، مشاريع، سجل) محفوظة محليًا فقط.", fontSize = 12.sp, lineHeight = 18.sp, color = SoftInk)
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                GhostButton("إعادة التهيئة الأولية", true, Modifier.weight(1f)) { onOpenSetup() }
                GhostButton("فتح موقع المنصة", true, Modifier.weight(1f)) { openUrl(context, "https://mohamad-aios-platform-gamma.vercel.app") }
            }
        }

        GlassCardBox {
            SectionLabel("حول التطبيق")
            Text("AI Operating System — تطبيق هاتف أصلي (Kotlin + Compose) بنماذج خفيفة على الجهاز.\nالإصدار 1.2 · الحزمة com.aios.phoneai\nنماذج الكمبيوتر الثقيلة (Ollama/ComfyUI) تعمل على الكمبيوتر والموقع فقط، وليست في تطبيق الهاتف.", fontSize = 12.sp, lineHeight = 19.sp, color = SoftInk)
        }

        GlassCardBox {
            SectionLabel("منطقة الخطر")
            Text("حذف كل بيانات التطبيق: النماذج المنزلة والملاحظات والبطاقات والمشاريع والسجل والإعدادات.", fontSize = 12.sp, lineHeight = 18.sp, color = Color(0xFFFDA4AF))
            Spacer(Modifier.height(10.dp))
            if (!confirmClear) {
                GhostButton("حذف كل البيانات…", true) { confirmClear = true }
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Box(
                        Modifier.weight(1f).clip(RoundedCornerShape(12.dp))
                            .background(Color(0xFFF43F5E).copy(alpha = 0.85f))
                            .clickable { confirmClear = false; onClearAll() }
                            .padding(horizontal = 12.dp, vertical = 11.dp),
                        contentAlignment = Alignment.Center,
                    ) { Text("نعم، احذف كل شيء نهائيًا", fontSize = 12.5.sp, fontWeight = FontWeight.Bold, color = Color.White) }
                    GhostButton("إلغاء", true) { confirmClear = false }
                }
            }
        }
    }
}

// ═══════════════════════ الإدارة ═══════════════════════

@Composable
private fun StatCard(label: String, value: String, sub: String, modifier: Modifier = Modifier) {
    GlassCardBox(modifier = modifier) {
        Text(label, fontSize = 10.sp, color = LabelColor)
        Text(value, fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, color = Color.White, modifier = Modifier.padding(top = 4.dp))
        if (sub.isNotEmpty()) Text(sub, fontSize = 10.5.sp, color = Muted, modifier = Modifier.padding(top = 2.dp))
    }
}

@Composable
fun AdminSection(store: PrefsStore, activity: List<String>, onClearActivity: () -> Unit, chatCount: Int) {
    val context = LocalContext.current
    val modelStore = remember { ModelStore(context.applicationContext) }
    val downloaded = ModelCatalog.models.filter { modelStore.isDownloaded(it) }
    val mb = downloaded.sumOf { modelStore.fileFor(it).length() } / 1048576.0

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        SectionTitle("لوحة التحكم الإدارية", "تشخيص الجهاز والتطبيق وحالة البيانات المحلية — أرقام حقيقية من هاتفك.")
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            StatCard("رسائل المحادثة الحالية", chatCount.toString(), "في هذه الجلسة", Modifier.weight(1f))
            StatCard("نماذج منزلة", "${downloaded.size}", "${String.format(java.util.Locale.US, "%.0f", mb)}MB على الجهاز", Modifier.weight(1f))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            StatCard("عناصر المكتبة", store.list("lib_notes").size.toString(), "ملاحظات محفوظة", Modifier.weight(1f))
            StatCard("مشاريع الاستوديو", store.list("builder_projects").size.toString(), "تطبيقات مولدة", Modifier.weight(1f))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            StatCard("بطاقات تعليمية", store.list("edu_cards").size.toString(), "أسئلة اختبار: ${store.list("edu_quiz").size}", Modifier.weight(1f))
            StatCard("أحداث السجل", activity.size.toString(), "نشاط هذه المنصة", Modifier.weight(1f))
        }
        GlassCardBox {
            SectionLabel("أحدث نشاط")
            if (activity.isEmpty()) {
                Text("لا نشاط مسجلًا بعد — ستظهر هنا أفعالك (تنزيل نموذج، حفظ مشروع، إنهاء جلسة…).", fontSize = 12.sp, color = Muted)
            } else {
                activity.takeLast(6).reversed().forEach { line ->
                    Text(line, fontSize = 11.5.sp, color = SoftInk, modifier = Modifier.padding(top = 6.dp))
                }
            }
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                GhostButton("مسح سجل النشاط", true, Modifier.weight(1f)) { onClearActivity() }
                GhostButton("فتح موقع المنصة", true, Modifier.weight(1f)) { openUrl(context, "https://mohamad-aios-platform-gamma.vercel.app") }
            }
            Spacer(Modifier.height(8.dp))
            GhostButton("المستودع العام على GitHub", true, Modifier.fillMaxWidth()) {
                openUrl(context, "https://github.com/mohamadbiads3-hash/aios-ai-platform")
            }
        }
    }
}

// ═══════════════════════ أمثلة الاستخدام ═══════════════════════

@Composable
fun ExamplesSection(onPick: (String) -> Unit) {
    val examples = listOf(
        "رحلة" to "خطط لي رحلة لثلاثة أيام في إسطنبول مع أماكن الزيارة والطعام",
        "تعليم" to "اشرح لي نظرية فيثاغورس بأمثلة وتمارين قصيرة",
        "كتابة" to "اكتب قصة قصيرة عن رائد فضاء يزور المريخ لأول مرة",
        "ترجمة" to "ترجم الجملة التالية إلى الإنجليزية: العلم نور والجهل ظلام",
        "رياضيات" to "حل المعادلة 2س + 6 = 18 واشرح لي الخطوات",
        "برمجة" to "اشرح بلغة بسيطة كيف تعمل حلقة for في بايثون مع مثال",
        "تلخيص" to "لخص لي فوائد الرياضة اليومية في خمس نقاط",
        "نصيحة" to "أعطني خطة مذاكرة لأسبوع قبل اختبار الرياضيات",
    )
    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        SectionTitle("معرض أمثلة الاستخدام", "اضغط أي مثال ليرسله إلى المحادثة الذكية فورًا (أو يملأ صندوق الكتابة إن لم يكن النموذج جاهزًا).")
        examples.forEach { (cat, prompt) ->
            Column(
                modifier = Modifier.fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp))
                    .background(GlassCard.copy(alpha = 0.55f))
                    .border(1.dp, Color.White.copy(alpha = 0.07f), RoundedCornerShape(18.dp))
                    .clickable { onPick(prompt) }
                    .padding(14.dp),
            ) {
                StatusChip(cat, 2)
                Text(prompt, fontSize = 14.sp, lineHeight = 22.sp, color = Ink, modifier = Modifier.padding(top = 8.dp))
            }
        }
    }
}

// ═══════════════════════ سجل النشاط ═══════════════════════

@Composable
fun ActivitySection(activity: List<String>, onClear: () -> Unit) {
    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("سجل نشاط الجلسة", fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
                Text("أفعالك داخل التطبيق مرتبة زمنيًا، محفوظة على جهازك.", fontSize = 11.5.sp, color = Muted, modifier = Modifier.padding(top = 3.dp))
            }
            if (activity.isNotEmpty()) GhostButton("مسح السجل", true) { onClear() }
        }
        if (activity.isEmpty()) {
            GlassCardBox {
                Text("لا نشاط مسجلًا بعد.", fontSize = 13.sp, color = Muted)
                Text("نزّل نموذجًا أو احفظ ملاحظة أو أنهِ اختبارًا — ستظهر أفعالك هنا.", fontSize = 12.sp, lineHeight = 19.sp, color = Muted, modifier = Modifier.padding(top = 5.dp))
            }
        } else {
            activity.reversed().forEach { line ->
                GlassCardBox {
                    Text(line, fontSize = 12.5.sp, lineHeight = 19.sp, color = SoftInk)
                }
            }
        }
    }
}

// ═══════════════════════ وصفات العمل ═══════════════════════

@Composable
fun WorkflowsSection(onGo: (Int) -> Unit, onNewChat: () -> Unit) {
    data class Recipe(val title: String, val desc: String, val steps: List<String>, val action: Int)

    val recipes = listOf(
        Recipe(
            "أول محادثة محلية",
            "ابدأ محادثة نظيفة مع نموذج هاتفك بعد تنزيله مرة واحدة.",
            listOf("افتح «مصنع النماذج» ونزّل SmolLM2 135M", "اضغط «تشغيل النموذج» حتى يظهر «جاهز»", "ارجع إلى المحادثة واسأل سؤالك الأول"),
            -1,
        ),
        Recipe(
            "جلسة مذاكرة مركزة",
            "بطاقات واختبار ومؤقّت تركيز في قسم التعليم.",
            listOf("أضف بطاقات أسئلة من كتابك", "راجعها بقلب البطاقة وتقييم نفسك", "شغّل مؤقّت 25 دقيقة وأنهِ الجلسة"),
            3,
        ),
        Recipe(
            "بناء تطبيق في دقيقة",
            "من قالب جاهز إلى ملف HTML قابل للمشاركة.",
            listOf("افتح استوديو بناء التطبيقات", "اختر قالبًا ولونًا واسمًا", "ولّد وعاين ثم شارك ملف HTML"),
            2,
        ),
        Recipe(
            "فحص جسر الكمبيوتر",
            "تأكد أن هاتفك يصل إلى جسر التحكم على كمبيوترك.",
            listOf("شغّل الجسر على الكمبيوتر وانسخ توكنه", "ألصق العنوان والتوكن في قسم الكمبيوتر", "اضغط «فحص الاتصال» وراجع النتيجة"),
            4,
        ),
        Recipe(
            "ترتيب اليوم في دقيقتين",
            "لوحة القيادة تجمع مهامك وعاداتك وساعتك.",
            listOf("أضف مهام اليوم من لوحة القيادة", "فعّل عدّادًا لعادة يومية", "اكتب ملاحظة سريعة قبل النوم"),
            0,
        ),
    )

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        SectionTitle("وصفات العمل اليدوية", "خطوات قصيرة مجرّبة داخل التطبيق — زر «تنفيذ» ينقلك للخطوة الأولى مباشرة.")
        recipes.forEach { r ->
            GlassCardBox {
                Text(r.title, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = Color.White)
                Text(r.desc, fontSize = 12.sp, lineHeight = 18.sp, color = Muted, modifier = Modifier.padding(top = 4.dp))
                r.steps.forEachIndexed { i, s ->
                    Text("${i + 1}. $s", fontSize = 12.5.sp, lineHeight = 19.sp, color = SoftInk, modifier = Modifier.padding(top = 7.dp))
                }
                Spacer(Modifier.height(10.dp))
                GradientButton("تنفيذ الوصفة", true) { if (r.action == -1) onNewChat() else onGo(r.action) }
            }
        }
    }
}

// ═══════════════════════ التهيئة الأولية ═══════════════════════

@Composable
fun SetupSection(
    accentId: String,
    onAccent: (String) -> Unit,
    ready: Boolean,
    downloading: Boolean,
    loading: Boolean,
    progress: Float,
    onDownloadRecommended: () -> Unit,
    onEnter: () -> Unit,
) {
    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth().padding(top = 14.dp)) {
            Box(
                Modifier.size(62.dp).clip(RoundedCornerShape(20.dp)).background(gradPrimary),
                contentAlignment = Alignment.Center,
            ) { LightningIcon(32.dp) }
            Spacer(Modifier.height(13.dp))
            Text(
                "AI Operating System",
                style = androidx.compose.ui.text.TextStyle(
                    brush = gradText, fontSize = 22.sp, fontWeight = FontWeight.ExtraBold,
                    textDirection = androidx.compose.ui.text.style.TextDirection.Ltr,
                ),
            )
            Text(
                "منصة الذكاء الاصطناعي المتكاملة على هاتفك — محادثة وتعليم وبناء وتحكم، بنماذج خفيفة على الجهاز.",
                fontSize = 12.5.sp, lineHeight = 20.sp, color = Muted,
                modifier = Modifier.padding(top = 6.dp, start = 16.dp, end = 16.dp),
            )
        }

        GlassCardBox {
            SectionLabel("الخطوة 1 — لون المنصة")
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(top = 8.dp)) {
                ACCENTS.forEach { (id, triple) ->
                    val sel = accentId == id
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Box(
                            Modifier.size(42.dp).clip(RoundedCornerShape(999.dp))
                                .background(Brush.horizontalGradient(listOf(Color(triple.second), Color(triple.third))))
                                .border(2.dp, if (sel) Color.White else Color.Transparent, RoundedCornerShape(999.dp))
                                .clickable { onAccent(id) },
                        )
                        Text(triple.first, fontSize = 9.5.sp, color = if (sel) Color.White else Muted, modifier = Modifier.padding(top = 3.dp))
                    }
                }
            }
        }

        GlassCardBox {
            SectionLabel("الخطوة 2 — نموذج الهاتف الموصى به")
            Text("SmolLM2 135M — الأسرع والأخف (~136MB). يُنزّل مرة واحدة داخل التطبيق ثم يعمل محليًا دون إنترنت أو مفاتيح.", fontSize = 12.5.sp, lineHeight = 19.sp, color = SoftInk)
            if (downloading) {
                Spacer(Modifier.height(10.dp))
                LinearProgressIndicator(
                    progress = { progress.coerceIn(0f, 1f) },
                    modifier = Modifier.fillMaxWidth(),
                    color = SecondaryIndigo,
                    trackColor = Color.White.copy(alpha = 0.07f),
                )
                Text("يُنزّل على جهازك… ${(progress.coerceIn(0f, 1f) * 100).toInt()}%", fontSize = 11.sp, color = Muted, modifier = Modifier.padding(top = 5.dp))
            } else if (loading) {
                Text("يُحمّل النموذج في الذاكرة…", fontSize = 11.5.sp, color = Indigo300, modifier = Modifier.padding(top = 9.dp))
            }
            Spacer(Modifier.height(10.dp))
            if (ready) {
                StatusChip("النموذج جاهز على الجهاز ✓", 1)
            } else {
                GradientButton("تنزيل النموذج الموصى به وتشغيله", !downloading && !loading, Modifier.fillMaxWidth()) { onDownloadRecommended() }
            }
            Text("يمكنك لاحقًا اختيار نموذج أكبر (360M أو Gemma 3 1B) من «مصنع النماذج» — نماذج الكمبيوتر الثقيلة تبقى على الكمبيوتر والموقع.", fontSize = 11.sp, lineHeight = 17.sp, color = Muted, modifier = Modifier.padding(top = 9.dp))
        }

        GlassCardBox {
            SectionLabel("الخطوة 3 — ابدأ")
            Text("ستجد كل أقسام المنصة في القائمة الجانبية (☰): لوحة القيادة، المحادثة، الاستوديو، التعليم، الكمبيوتر، الأدوات…", fontSize = 12.5.sp, lineHeight = 19.sp, color = SoftInk)
            Spacer(Modifier.height(10.dp))
            GradientButton("دخول المنصة", true, Modifier.fillMaxWidth()) { onEnter() }
        }
        Spacer(Modifier.height(6.dp))
    }
}
