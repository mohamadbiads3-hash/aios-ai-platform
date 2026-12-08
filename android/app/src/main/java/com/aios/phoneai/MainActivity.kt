package com.aios.phoneai

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

private data class ChatMsg(val mine: Boolean, val text: String)

// ── هوية الموقع (نفس متغيرات src/index.css) ──────────────────────────────
private val Bg = Color(0xFF070A12)                 // --color-bg
private val PrimaryBlue = Color(0xFF3B82F6)        // --color-primary
private val SecondaryIndigo = Color(0xFF6366F1)    // --color-secondary
private val GlassCard = Color(0xFF0F172A)          // rgba(15,23,42,…) للبطاقات الزجاجية
private val Ink = Color(0xFFE2E8F0)
private val SoftInk = Color(0xFFDDE4EF)
private val Muted = Color(0xFF94A3B8)
private val LabelColor = Color(0xFF64748B)
private val Indigo300 = Color(0xFFA5B4FC)
private val Indigo400 = Color(0xFF818CF8)
private val EmeraldDot = Color(0xFF34D399)
private val RoseDot = Color(0xFFFB7185)
private val AmberDot = Color(0xFFFBBF24)
private val HairBorder = Color.White.copy(alpha = 0.08f)

private val gradPrimary = Brush.horizontalGradient(listOf(PrimaryBlue, SecondaryIndigo))
private val gradText = Brush.horizontalGradient(listOf(Color(0xFF93C5FD), Color(0xFFA5B4FC), Color(0xFFC4B5FD)))

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(
                colorScheme = darkColorScheme(
                    primary = PrimaryBlue,
                    secondary = SecondaryIndigo,
                    background = Bg,
                    surface = GlassCard,
                    onBackground = Ink,
                    onSurface = Ink,
                )
            ) {
                Surface(modifier = Modifier.fillMaxSize(), color = Bg) {
                    androidx.compose.runtime.CompositionLocalProvider(
                        LocalLayoutDirection provides LayoutDirection.Rtl
                    ) {
                        PhoneAiScreen()
                    }
                }
            }
        }
    }
}

/** خلفية الموقع: توهجات زرقاء/نيليّة شعاعية + شبكة 46px خفيفة (app-atmosphere + app-grid). */
@Composable
private fun Atmosphere() {
    Canvas(modifier = Modifier.fillMaxSize()) {
        val w = size.width
        val h = size.height
        drawRect(
            brush = Brush.radialGradient(
                colors = listOf(PrimaryBlue.copy(alpha = 0.18f), Color.Transparent),
                center = Offset(w * 0.88f, -h * 0.08f),
                radius = w * 0.95f,
            )
        )
        drawRect(
            brush = Brush.radialGradient(
                colors = listOf(SecondaryIndigo.copy(alpha = 0.16f), Color.Transparent),
                center = Offset(w * 0.04f, h * 0.04f),
                radius = w * 0.85f,
            )
        )
        drawRect(
            brush = Brush.radialGradient(
                colors = listOf(SecondaryIndigo.copy(alpha = 0.09f), Color.Transparent),
                center = Offset(w * 0.6f, h * 1.08f),
                radius = w * 0.9f,
            )
        )
        val step = 46.dp.toPx()
        var x = step
        while (x < w) {
            drawLine(Color.White.copy(alpha = 0.055f), Offset(x, 0f), Offset(x, h * 0.45f), strokeWidth = 1f)
            x += step
        }
        var y = step
        while (y < h * 0.45f) {
            drawLine(Color.White.copy(alpha = 0.055f), Offset(0f, y), Offset(w, y), strokeWidth = 1f)
            y += step
        }
    }
}

/** أيقونة برق (Zap) كشعار الموقع. */
@Composable
private fun LightningIcon(size: androidx.compose.ui.unit.Dp, color: Color = Color.White) {
    Canvas(modifier = Modifier.size(size)) {
        val w = this.size.width
        val h = this.size.height
        val path = Path().apply {
            moveTo(w * 0.58f, h * 0.04f)
            lineTo(w * 0.22f, h * 0.56f)
            lineTo(w * 0.44f, h * 0.56f)
            lineTo(w * 0.36f, h * 0.96f)
            lineTo(w * 0.78f, h * 0.40f)
            lineTo(w * 0.54f, h * 0.40f)
            close()
        }
        drawPath(path, color)
    }
}

/** أيقونة إرسال (طائرة ورقية) كزر إرسال الموقع الدائري. */
@Composable
private fun SendIcon(size: androidx.compose.ui.unit.Dp, color: Color = Color.White) {
    Canvas(modifier = Modifier.size(size)) {
        val w = this.size.width
        val h = this.size.height
        val path = Path().apply {
            moveTo(w * 0.08f, h * 0.92f)
            lineTo(w * 0.95f, h * 0.08f)
            lineTo(w * 0.58f, h * 0.92f)
            lineTo(w * 0.42f, h * 0.62f)
            close()
        }
        drawPath(path, color)
    }
}

/** زر أساسي بتدرّج الموقع (.btn-primary). */
@Composable
private fun GradientButton(
    text: String,
    enabled: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .background(gradPrimary)
            .then(if (enabled) Modifier.clickable { onClick() } else Modifier)
            .padding(horizontal = 14.dp, vertical = 11.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text,
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
            color = Color.White.copy(alpha = if (enabled) 1f else 0.55f),
        )
    }
}

/** زر شفاف بحدّ كما في قوائم الموقع. */
@Composable
private fun GhostButton(
    text: String,
    enabled: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .border(1.dp, HairBorder, RoundedCornerShape(12.dp))
            .background(Color.White.copy(alpha = 0.03f))
            .then(if (enabled) Modifier.clickable { onClick() } else Modifier)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text,
            fontSize = 12.sp,
            fontWeight = FontWeight.Medium,
            color = if (enabled) Ink else Muted,
        )
    }
}

/** شريحة حالة كما في .chip / .chip-on / .chip-accent بالموقع. */
@Composable
private fun StatusChip(text: String, kind: Int) {
    val (border, bg, fg) = when (kind) {
        1 -> Triple(Color(0xFF34D399).copy(alpha = 0.3f), Color(0xFF34D399).copy(alpha = 0.1f), Color(0xFF6EE7B7))
        2 -> Triple(Indigo400.copy(alpha = 0.3f), SecondaryIndigo.copy(alpha = 0.12f), Color(0xFFC7D2FE))
        else -> Triple(HairBorder, Color.White.copy(alpha = 0.035f), Muted)
    }
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(7.dp))
            .background(bg)
            .border(1.dp, border, RoundedCornerShape(7.dp))
            .padding(horizontal = 7.dp, vertical = 2.dp)
    ) {
        Text(text, fontSize = 10.sp, lineHeight = 14.sp, color = fg)
    }
}

@Composable
private fun PhoneAiScreen() {
    val context = LocalContext.current
    val store = remember { ModelStore(context.applicationContext) }
    val engine = remember { LiteEngine(context.applicationContext) }
    val scope = rememberCoroutineScope()
    val listState = rememberLazyListState()

    var tab by remember { mutableStateOf(0) } // 0 = المحادثة الذكية، 1 = نماذج الهاتف
    var selectedId by remember { mutableStateOf(ModelCatalog.models[0].id) }
    val selected = ModelCatalog.models.first { it.id == selectedId }
    var downloaded by remember { mutableStateOf(store.isDownloaded(selected)) }
    LaunchedEffect(selectedId) {
        downloaded = store.isDownloaded(selected)
    }

    var downloading by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var progress by remember { mutableFloatStateOf(0f) }
    var readyBackend by remember { mutableStateOf("") }
    var errorText by remember { mutableStateOf<String?>(null) }
    var messages by remember { mutableStateOf<List<ChatMsg>>(emptyList()) }
    var input by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var plusOpen by remember { mutableStateOf(false) }
    var sendJob by remember { mutableStateOf<Job?>(null) }

    DisposableEffect(Unit) {
        onDispose { engine.close() }
    }

    val isReadyForSelected = engine.loadedModelName == selected.fileName && readyBackend.isNotEmpty()
    val statusDot = when {
        isReadyForSelected -> EmeraldDot
        downloaded -> AmberDot
        else -> RoseDot
    }
    val statusText = when {
        isReadyForSelected -> "محلي على الجهاز · $readyBackend · جاهز"
        downloaded -> "النموذج منزّل على الهاتف — بانتظار التشغيل"
        else -> "نموذج هاتف محلي · لم يُنزّل بعد"
    }

    fun startDownloadAndLoad() {
        scope.launch {
            downloading = true
            errorText = null
            progress = 0f
            try {
                val file = store.download(selected) { p -> progress = p }
                loading = true
                readyBackend = engine.load(file)
                downloaded = true
            } catch (e: Throwable) {
                errorText = e.message ?: "فشل التنزيل أو تحميل النموذج"
            } finally {
                downloading = false
                loading = false
            }
        }
    }

    fun loadExisting() {
        scope.launch {
            loading = true
            errorText = null
            try {
                readyBackend = engine.load(store.fileFor(selected))
            } catch (e: Throwable) {
                errorText = e.message ?: "فشل تحميل النموذج"
            } finally {
                loading = false
            }
        }
    }

    fun deleteSelected() {
        if (engine.loadedModelName == selected.fileName) {
            engine.close()
            readyBackend = ""
        }
        store.delete(selected)
        downloaded = false
        errorText = null
    }

    fun clearChat() {
        engine.newConversation()
        messages = emptyList()
        plusOpen = false
    }

    fun send() {
        val q = input.trim()
        if (q.isEmpty() || busy || !isReadyForSelected) return
        input = ""
        plusOpen = false
        val withQuestion = messages + ChatMsg(mine = true, text = q) + ChatMsg(mine = false, text = "")
        messages = withQuestion
        val answerIndex = withQuestion.lastIndex
        busy = true
        sendJob = scope.launch {
            try {
                engine.send(q) { accumulated ->
                    messages = messages.mapIndexed { idx, m ->
                        if (idx == answerIndex) m.copy(text = accumulated) else m
                    }
                }
            } catch (e: CancellationException) {
                messages = messages.mapIndexed { idx, m ->
                    if (idx == answerIndex) m.copy(text = (m.text + "\n\n⏹ تم إيقاف التوليد").trim()) else m
                }
                throw e
            } catch (e: Throwable) {
                messages = messages.mapIndexed { idx, m ->
                    if (idx == answerIndex) m.copy(text = "حدث خطأ أثناء التوليد: ${e.message ?: "غير معروف"}") else m
                }
            } finally {
                busy = false
                sendJob = null
            }
        }
    }

    fun stopSend() {
        sendJob?.cancel()
    }

    LaunchedEffect(messages.size, messages.lastOrNull()?.text?.length) {
        if (messages.isNotEmpty()) {
            try {
                listState.animateScrollToItem(messages.lastIndex)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
            }
        }
    }

    Box(modifier = Modifier.fillMaxSize().background(Bg)) {
        Atmosphere()
        Column(modifier = Modifier.fillMaxSize()) {

            // ── الشريط العلوي الزجاجي (TopBar بالموقع) ──────────────────────
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(GlassCard.copy(alpha = 0.72f))
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    // الشعار كشعار الشريط الجانبي بالموقع
                    Box(
                        modifier = Modifier
                            .size(36.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(gradPrimary),
                        contentAlignment = Alignment.Center,
                    ) {
                        LightningIcon(18.dp)
                    }
                    Spacer(modifier = Modifier.width(10.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            "AI Operating System",
                            style = TextStyle(
                                fontSize = 13.5.sp,
                                lineHeight = 17.sp,
                                fontWeight = FontWeight.ExtraBold,
                                color = Color.White,
                                textDirection = TextDirection.Ltr,
                            ),
                        )
                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 2.dp)) {
                            Box(
                                modifier = Modifier
                                    .size(6.dp)
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(statusDot)
                            )
                            Spacer(modifier = Modifier.width(5.dp))
                            Text(statusText, fontSize = 10.5.sp, color = Muted, maxLines = 1)
                        }
                    }
                    // منتقي النموذج كبيل الشريط العلوي بالموقع
                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(12.dp))
                            .background(Color.White.copy(alpha = 0.04f))
                            .border(1.dp, Color.White.copy(alpha = 0.1f), RoundedCornerShape(12.dp))
                            .clickable { tab = 1 }
                            .padding(horizontal = 9.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(
                            modifier = Modifier
                                .size(6.dp)
                                .clip(RoundedCornerShape(999.dp))
                                .background(statusDot)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            selected.name.substringBefore(" —"),
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = Color(0xFFF1F5F9),
                            maxLines = 1,
                        )
                        Spacer(modifier = Modifier.width(4.dp))
                        Text("⌄", fontSize = 12.sp, color = Muted)
                    }
                }
                Box(modifier = Modifier.fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = 0.07f)))
            }

            // ── زر «محادثة جديدة» + تبويبات مساحات العمل (الشريط الجانبي بالموقع) ──
            Column(modifier = Modifier.padding(horizontal = 12.dp)) {
                Spacer(modifier = Modifier.height(10.dp))
                GradientButton(
                    text = "+  محادثة جديدة",
                    enabled = !busy && !downloading && !loading,
                    modifier = Modifier.fillMaxWidth(),
                    onClick = { clearChat(); tab = 0 },
                )
                Spacer(modifier = Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("المحادثة الذكية", "نماذج الهاتف").forEachIndexed { idx, label ->
                        val active = tab == idx
                        Row(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(12.dp))
                                .background(
                                    if (active) Color(0xFF6366F1).copy(alpha = 0.14f) else Color.Transparent
                                )
                                .border(
                                    1.dp,
                                    if (active) Indigo400.copy(alpha = 0.25f) else Color.Transparent,
                                    RoundedCornerShape(12.dp)
                                )
                                .clickable { tab = idx }
                                .padding(horizontal = 10.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            if (active) {
                                Box(
                                    modifier = Modifier
                                        .width(3.dp)
                                        .height(20.dp)
                                        .clip(RoundedCornerShape(999.dp))
                                        .background(gradPrimary)
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                            }
                            if (idx == 0) {
                                LightningIcon(14.dp, if (active) Indigo300 else Muted)
                            } else {
                                Text("AI", fontSize = 9.sp, fontWeight = FontWeight.Bold, color = if (active) Indigo300 else Muted)
                            }
                            Spacer(modifier = Modifier.width(7.dp))
                            Text(
                                label,
                                fontSize = 12.5.sp,
                                fontWeight = if (active) FontWeight.SemiBold else FontWeight.Medium,
                                color = if (active) Color.White else Muted,
                            )
                        }
                    }
                }
            }

            if (tab == 0) {
                // ── المحادثة (Chat بالموقع) ──────────────────────────────────
                if (messages.isEmpty()) {
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxWidth()
                            .padding(horizontal = 24.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                    ) {
                        Box(
                            modifier = Modifier
                                .size(56.dp)
                                .clip(RoundedCornerShape(18.dp))
                                .background(gradPrimary),
                            contentAlignment = Alignment.Center,
                        ) {
                            LightningIcon(28.dp)
                        }
                        Spacer(modifier = Modifier.height(14.dp))
                        Text(
                            "AI Operating System",
                            style = TextStyle(
                                brush = gradText,
                                fontSize = 20.sp,
                                fontWeight = FontWeight.ExtraBold,
                                textDirection = TextDirection.Ltr,
                            ),
                        )
                        Spacer(modifier = Modifier.height(6.dp))
                        Text(
                            if (isReadyForSelected)
                                "اسأل أي شيء — يجيب النموذج محليًا على هاتفك دون إنترنت أو مفاتيح."
                            else if (downloaded)
                                "النموذج منزّل على هاتفك. شغّله وابدأ المحادثة المحلية."
                            else
                                "نزّل نموذج هاتف خفيفًا مرة واحدة، ثم تحدث محليًا على جهازك دون خادم.",
                            fontSize = 12.5.sp,
                            lineHeight = 20.sp,
                            color = Muted,
                            modifier = Modifier.padding(horizontal = 8.dp),
                        )
                        Spacer(modifier = Modifier.height(16.dp))
                        when {
                            isReadyForSelected -> Text(
                                "اكتب سؤالك في الأسفل وسيظهر الرد هنا مباشرة…",
                                fontSize = 11.5.sp,
                                color = LabelColor,
                            )
                            downloaded -> GradientButton(
                                text = "تشغيل النموذج المحلي",
                                enabled = !loading,
                                onClick = { loadExisting() },
                            )
                            else -> GradientButton(
                                text = "تنزيل نموذج الهاتف وتشغيله",
                                enabled = !downloading && !loading,
                                onClick = { tab = 1 },
                            )
                        }
                        if (loading) {
                            Text(
                                "يُحمّل النموذج في الذاكرة…",
                                fontSize = 11.sp,
                                color = Indigo300,
                                modifier = Modifier.padding(top = 10.dp),
                            )
                        }
                        errorText?.let { err ->
                            Text(
                                err,
                                fontSize = 11.sp,
                                color = Color(0xFFFDA4AF),
                                modifier = Modifier.padding(top = 10.dp),
                            )
                        }
                    }
                } else {
                    LazyColumn(
                        state = listState,
                        modifier = Modifier.weight(1f).fillMaxWidth(),
                        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 12.dp, vertical = 14.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp),
                    ) {
                        itemsIndexed(messages) { index, msg ->
                            if (msg.mine) {
                                // فقاعة المستخدم بالموقع: نيلي شفاف بحد نيلي، زاوية علوية صغيرة
                                Row(modifier = Modifier.fillMaxWidth()) {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth(0.88f)
                                            .clip(RoundedCornerShape(topStart = 6.dp, topEnd = 16.dp, bottomStart = 16.dp, bottomEnd = 16.dp))
                                            .background(SecondaryIndigo.copy(alpha = 0.14f))
                                            .border(1.dp, Indigo400.copy(alpha = 0.2f), RoundedCornerShape(topStart = 6.dp, topEnd = 16.dp, bottomStart = 16.dp, bottomEnd = 16.dp))
                                            .padding(horizontal = 14.dp, vertical = 10.dp)
                                    ) {
                                        Text(
                                            msg.text,
                                            fontSize = 13.5.sp,
                                            lineHeight = 21.sp,
                                            color = Color(0xFFF1F5F9),
                                        )
                                    }
                                }
                            } else {
                                // رد المساعد بالموقع: شعار متدرج + نص بلا فقاعة
                                Row(modifier = Modifier.fillMaxWidth()) {
                                    Box(
                                        modifier = Modifier
                                            .size(28.dp)
                                            .clip(RoundedCornerShape(10.dp))
                                            .background(gradPrimary),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        LightningIcon(15.dp)
                                    }
                                    Spacer(modifier = Modifier.width(10.dp))
                                    val shown = msg.text.ifEmpty { " " } +
                                        if (busy && index == messages.lastIndex) " ▍" else ""
                                    Text(
                                        shown,
                                        modifier = Modifier.weight(1f),
                                        fontSize = 14.5.sp,
                                        lineHeight = 27.sp,
                                        color = SoftInk,
                                    )
                                }
                            }
                        }
                    }
                }

                // ── صندوق الكتابة (Composer بالموقع: (+) وإرسال دائري متدرج) ──
                Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)) {
                    if (plusOpen) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(bottom = 8.dp)
                                .clip(RoundedCornerShape(16.dp))
                                .background(GlassCard.copy(alpha = 0.72f))
                                .border(1.dp, HairBorder, RoundedCornerShape(16.dp))
                                .padding(6.dp),
                            verticalArrangement = Arrangement.spacedBy(2.dp),
                        ) {
                            listOf(
                                "محادثة جديدة" to { clearChat() },
                                "نماذج الهاتف على الجهاز" to { plusOpen = false; tab = 1 },
                            ).forEach { (label, action) ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(10.dp))
                                        .clickable { action() }
                                        .padding(horizontal = 10.dp, vertical = 10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    if (label.startsWith("محادثة")) {
                                        Text("+", fontSize = 15.sp, color = Indigo300)
                                    } else {
                                        Text("AI", fontSize = 9.sp, fontWeight = FontWeight.Bold, color = Indigo300)
                                    }
                                    Spacer(modifier = Modifier.width(9.dp))
                                    Text(label, fontSize = 12.5.sp, color = Ink)
                                }
                            }
                        }
                    }
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(24.dp))
                            .background(Color(0xFF020617).copy(alpha = 0.55f))
                            .border(1.dp, HairBorder, RoundedCornerShape(24.dp))
                            .padding(horizontal = 12.dp, vertical = 8.dp),
                    ) {
                        BasicTextField(
                            value = input,
                            onValueChange = { input = it },
                            enabled = isReadyForSelected && !busy,
                            maxLines = 4,
                            textStyle = TextStyle(
                                fontSize = 15.sp,
                                lineHeight = 22.sp,
                                color = Ink,
                            ),
                            cursorBrush = SolidColor(Indigo400),
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 2.dp, vertical = 4.dp),
                            decorationBox = { inner ->
                                Box {
                                    if (input.isEmpty()) {
                                        Text(
                                            if (isReadyForSelected)
                                                "اكتب سؤالك — يجيب نموذج هاتفك المحلي…"
                                            else
                                                "نزّل نموذجًا أولًا من «نماذج الهاتف»…",
                                            fontSize = 14.sp,
                                            color = LabelColor.copy(alpha = 0.85f),
                                        )
                                    }
                                    inner()
                                }
                            },
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(top = 2.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(36.dp)
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(if (plusOpen) Color(0xFF34D399).copy(alpha = 0.15f) else Color.Transparent)
                                    .clickable { plusOpen = !plusOpen },
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    if (plusOpen) "×" else "+",
                                    fontSize = 20.sp,
                                    color = if (plusOpen) Color(0xFF6EE7B7) else Muted,
                                )
                            }
                            Spacer(modifier = Modifier.weight(1f))
                            if (busy) {
                                // زر إيقاف وردي كما في موقعنا أثناء التوليد — يوقف البث فعليًا
                                Box(
                                    modifier = Modifier
                                        .size(40.dp)
                                        .clip(RoundedCornerShape(999.dp))
                                        .background(Color(0xFFF43F5E).copy(alpha = 0.2f))
                                        .border(1.dp, RoseDot.copy(alpha = 0.35f), RoundedCornerShape(999.dp))
                                        .clickable { stopSend() },
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text("■", fontSize = 13.sp, color = Color(0xFFFDA4AF))
                                }
                            } else {
                                val canSend = isReadyForSelected && input.isNotBlank()
                                Box(
                                    modifier = Modifier
                                        .size(40.dp)
                                        .clip(RoundedCornerShape(999.dp))
                                        .background(gradPrimary)
                                        .then(if (canSend) Modifier.clickable { send() } else Modifier),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Box(modifier = Modifier.padding(end = 2.dp)) {
                                        SendIcon(17.dp, Color.White.copy(alpha = if (canSend) 1f else 0.5f))
                                    }
                                }
                            }
                        }
                    }
                }
            } else {
                // ── نماذج الهاتف (منتقي النموذج + بطاقة النموذج بالموقع) ─────
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = 12.dp, vertical = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text(
                        "نماذج الهاتف المحلية — تعمل على جهازك",
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = LabelColor,
                    )

                    // قائمة نماذج زجاجية كقائمة اختيار النموذج بالموقع
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(18.dp))
                            .background(GlassCard.copy(alpha = 0.72f))
                            .border(1.dp, HairBorder, RoundedCornerShape(18.dp))
                            .padding(6.dp),
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        ModelCatalog.models.forEach { m ->
                            val active = m.id == selectedId
                            val isLoaded = engine.loadedModelName == m.fileName && readyBackend.isNotEmpty()
                            val isDl = store.isDownloaded(m)
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .semantics { role = Role.RadioButton }
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(if (active) SecondaryIndigo.copy(alpha = 0.15f) else Color.Transparent)
                                    .border(
                                        1.dp,
                                        if (active) Indigo400.copy(alpha = 0.25f) else Color.Transparent,
                                        RoundedCornerShape(12.dp)
                                    )
                                    .clickable { if (!downloading && !loading) selectedId = m.id }
                                    .padding(horizontal = 10.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(30.dp)
                                        .clip(RoundedCornerShape(9.dp))
                                        .then(
                                            if (active) Modifier.background(gradPrimary)
                                            else Modifier.background(Color.White.copy(alpha = 0.05f))
                                        )
                                        .border(1.dp, Color.White.copy(alpha = 0.1f), RoundedCornerShape(9.dp)),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text("AI", fontSize = 9.sp, fontWeight = FontWeight.Bold, color = Color.White)
                                }
                                Spacer(modifier = Modifier.width(10.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(m.name, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Ink, maxLines = 1)
                                    Text(
                                        m.sizeLabel + if (isLoaded) " · جاهز ($readyBackend)" else "",
                                        fontSize = 10.sp,
                                        color = LabelColor,
                                    )
                                }
                                when {
                                    isLoaded -> StatusChip("جاهز ✓", 1)
                                    isDl -> StatusChip("منزّل ✓", 1)
                                    else -> StatusChip("غير منزّل", 0)
                                }
                                if (active) {
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text("✓", fontSize = 13.sp, color = Indigo300)
                                }
                            }
                        }
                    }

                    // بطاقة النموذج المختار
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(18.dp))
                            .background(GlassCard.copy(alpha = 0.55f))
                            .border(1.dp, Color.White.copy(alpha = 0.07f), RoundedCornerShape(18.dp))
                            .padding(14.dp),
                    ) {
                        Text(selected.name, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Ink)
                        Text(
                            selected.desc,
                            fontSize = 11.5.sp,
                            lineHeight = 18.sp,
                            color = Muted,
                            modifier = Modifier.padding(top = 4.dp),
                        )
                        Text(
                            when {
                                isReadyForSelected -> "جاهز على الجهاز ✓ ($readyBackend)"
                                downloaded -> "منزّل على الجهاز — اضغط التشغيل"
                                else -> "الحجم عند التنزيل: ${selected.sizeLabel}"
                            },
                            fontSize = 11.sp,
                            color = if (isReadyForSelected) Color(0xFF6EE7B7) else Muted,
                            modifier = Modifier.padding(top = 7.dp),
                        )
                        if (downloading) {
                            Spacer(modifier = Modifier.height(8.dp))
                            BoxWithConstraints(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(6.dp)
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(Color.White.copy(alpha = 0.07f))
                            ) {
                                Box(
                                    modifier = Modifier
                                        .width(maxWidth * progress.coerceIn(0f, 1f))
                                        .fillMaxHeight()
                                        .clip(RoundedCornerShape(999.dp))
                                        .background(gradPrimary)
                                )
                            }
                            Text(
                                "يُنزّل النموذج على جهازك… ${(progress * 100).toInt()}%",
                                fontSize = 10.5.sp,
                                color = Muted,
                                modifier = Modifier.padding(top = 5.dp),
                            )
                        } else if (loading) {
                            Text(
                                "يُحمّل النموذج في الذاكرة…",
                                fontSize = 11.sp,
                                color = Indigo300,
                                modifier = Modifier.padding(top = 7.dp),
                            )
                        }
                        errorText?.let { err ->
                            Text(
                                err,
                                fontSize = 11.sp,
                                color = Color(0xFFFDA4AF),
                                modifier = Modifier.padding(top = 7.dp),
                            )
                        }
                        Row(
                            modifier = Modifier.padding(top = 12.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            GradientButton(
                                text = if (isReadyForSelected) "النموذج جاهز ✓" else if (downloaded) "تشغيل النموذج" else "تنزيل وتشغيل على الجهاز",
                                enabled = !downloading && !loading && !isReadyForSelected,
                                modifier = Modifier.weight(1f),
                                onClick = { if (downloaded) loadExisting() else startDownloadAndLoad() },
                            )
                            GhostButton(
                                text = "حذف",
                                enabled = downloaded && !downloading && !loading,
                                onClick = { deleteSelected() },
                            )
                            if (isReadyForSelected) {
                                GhostButton(
                                    text = "محادثة جديدة",
                                    enabled = !busy,
                                    onClick = { clearChat(); tab = 0 },
                                )
                            }
                        }
                    }

                    Text(
                        "بعد التنزيل الأول يعمل النموذج دون إنترنت أو مفاتيح — اختر نموذجًا واحدًا يكفيك.",
                        fontSize = 11.sp,
                        lineHeight = 17.sp,
                        color = LabelColor,
                        modifier = Modifier.padding(horizontal = 4.dp),
                    )
                }
            }
        }
    }
}
