package com.aios.phoneai

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.border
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

private data class ChatMsg(val mine: Boolean, val text: String)

private val Bg = Color(0xFF0B0F16)
private val SurfaceCard = Color(0xFF0D1220)
private val Emerald = Color(0xFF10B981)
private val Ink = Color(0xFFE2E8F0)
private val Muted = Color(0xFF94A3B8)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(
                colorScheme = darkColorScheme(
                    primary = Emerald,
                    background = Bg,
                    surface = SurfaceCard,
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

@Composable
private fun PhoneAiScreen() {
    val context = LocalContext.current
    val store = remember { ModelStore(context.applicationContext) }
    val engine = remember { LiteEngine(context.applicationContext) }
    val scope = rememberCoroutineScope()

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

    DisposableEffect(Unit) {
        onDispose { engine.close() }
    }

    val isReadyForSelected = engine.loadedModelName == selected.fileName && readyBackend.isNotEmpty()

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
    }

    fun send() {
        val q = input.trim()
        if (q.isEmpty() || busy || !isReadyForSelected) return
        input = ""
        val withQuestion = messages + ChatMsg(mine = true, text = q) + ChatMsg(mine = false, text = "")
        messages = withQuestion
        val answerIndex = withQuestion.lastIndex
        busy = true
        scope.launch {
            try {
                engine.send(q) { accumulated ->
                    messages = messages.mapIndexed { idx, m ->
                        if (idx == answerIndex) m.copy(text = accumulated) else m
                    }
                }
            } catch (e: Throwable) {
                messages = messages.mapIndexed { idx, m ->
                    if (idx == answerIndex) m.copy(text = "حدث خطأ أثناء التوليد: ${e.message ?: "غير معروف"}") else m
                }
            } finally {
                busy = false
            }
        }
    }

    Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
        Text("ذكاء الهاتف AIOS", fontSize = 22.sp, fontWeight = FontWeight.ExtraBold, color = Ink)
        Text(
            "نماذج محلية خفيفة تعمل على هاتفك دون إنترنت أو مفاتيح — اختر نموذجًا واحدًا يكفيك.",
            fontSize = 12.sp,
            color = Muted,
            modifier = Modifier.padding(top = 2.dp, bottom = 12.dp),
        )

        Row(
            modifier = Modifier.horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            ModelCatalog.models.forEach { m ->
                val active = m.id == selectedId
                Box(
                    modifier = Modifier
                        .semantics { role = Role.RadioButton }
                        .background(
                            if (active) Color(0xFF10B981).copy(alpha = 0.16f) else SurfaceCard,
                            RoundedCornerShape(14.dp)
                        )
                        .border(1.dp, if (active) Emerald.copy(alpha = 0.55f) else Color.White.copy(alpha = 0.08f), RoundedCornerShape(14.dp))
                        .clickable { if (!downloading && !loading) selectedId = m.id }
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                ) {
                    Column {
                        Text(m.name, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Ink)
                        Text("${m.sizeLabel} · ${if (store.isDownloaded(m)) "منزّل على الجهاز ✓" else "غير منزّل"}", fontSize = 10.sp, color = Muted)
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(10.dp))
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(SurfaceCard, RoundedCornerShape(16.dp))
                .padding(14.dp)
        ) {
            Text(selected.name, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Ink)
            Text(selected.desc, fontSize = 11.5.sp, color = Muted, modifier = Modifier.padding(top = 3.dp))
            Text(
                when {
                    isReadyForSelected -> "جاهز على الجهاز ✓ ($readyBackend)"
                    downloaded -> "منزّل على الجهاز — اضغط التشغيل"
                    else -> "الحجم عند التنزيل: ${selected.sizeLabel}"
                },
                fontSize = 11.sp,
                color = if (isReadyForSelected) Emerald else Muted,
                modifier = Modifier.padding(top = 6.dp),
            )
            if (downloading) {
                LinearProgressIndicator(
                    progress = { progress },
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                    color = Emerald,
                )
                Text("يُنزّل النموذج على جهازك… ${(progress * 100).toInt()}%", fontSize = 10.5.sp, color = Muted, modifier = Modifier.padding(top = 4.dp))
            } else if (loading) {
                Text("يُحمّل النموذج في الذاكرة…", fontSize = 11.sp, color = Emerald, modifier = Modifier.padding(top = 6.dp))
            }
            errorText?.let { err ->
                Text(err, fontSize = 11.sp, color = Color(0xFFF87171), modifier = Modifier.padding(top = 6.dp))
            }
            Row(modifier = Modifier.padding(top = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = { if (downloaded) loadExisting() else startDownloadAndLoad() },
                    enabled = !downloading && !loading && !isReadyForSelected,
                    colors = ButtonDefaults.buttonColors(containerColor = Emerald, contentColor = Color(0xFF052E22)),
                ) {
                    Text(if (isReadyForSelected) "النموذج جاهز ✓" else if (downloaded) "تشغيل النموذج" else "تنزيل وتشغيل على الجهاز")
                }
                OutlinedButton(onClick = { deleteSelected() }, enabled = downloaded && !downloading && !loading) {
                    Text("حذف من الجهاز", color = Ink)
                }
                if (isReadyForSelected) {
                    OutlinedButton(onClick = { clearChat() }) { Text("محادثة جديدة", color = Ink) }
                }
            }
        }

        Spacer(modifier = Modifier.height(12.dp))

        LazyColumn(
            modifier = Modifier.weight(1f).fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            itemsIndexed(messages) { _, msg ->
                Box(modifier = Modifier.fillMaxWidth()) {
                    Column(
                        modifier = Modifier
                            .background(
                                if (msg.mine) Emerald.copy(alpha = 0.18f) else SurfaceCard,
                                RoundedCornerShape(16.dp)
                            )
                            .padding(horizontal = 12.dp, vertical = 9.dp)
                            .align(if (msg.mine) Alignment.CenterEnd else Alignment.CenterStart)
                    ) {
                        Text(
                            if (msg.mine) "أنت" else "النموذج المحلي",
                            fontSize = 9.5.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (msg.mine) Emerald else Muted,
                        )
                        Text(
                            msg.text.ifEmpty { if (busy && !msg.mine) "…" else "" },
                            fontSize = 14.sp,
                            color = Ink,
                            modifier = Modifier.padding(top = 2.dp),
                        )
                    }
                }
            }
            if (messages.isEmpty()) {
                item {
                    Text(
                        if (isReadyForSelected) "النموذج جاهز — اكتب سؤالك بالأسفل وسيجيب محليًا على جهازك."
                        else "نزّل نموذجًا واحدًا أولًا ثم ستظهر المحادثة هنا وتعمل دون إنترنت.",
                        fontSize = 12.sp,
                        color = Muted,
                        modifier = Modifier.fillMaxWidth().padding(vertical = 18.dp),
                    )
                }
            }
        }

        Row(modifier = Modifier.fillMaxWidth().padding(top = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = input,
                onValueChange = { input = it },
                placeholder = { Text("اسأل نموذج هاتفك المحلي…") },
                modifier = Modifier.weight(1f),
                enabled = isReadyForSelected && !busy,
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = Emerald.copy(alpha = 0.55f),
                    unfocusedBorderColor = Color.White.copy(alpha = 0.12f),
                    focusedContainerColor = SurfaceCard,
                    unfocusedContainerColor = SurfaceCard,
                    disabledContainerColor = SurfaceCard,
                ),
                shape = RoundedCornerShape(16.dp),
                maxLines = 4,
            )
            Button(
                onClick = { send() },
                enabled = isReadyForSelected && !busy && input.isNotBlank(),
                modifier = Modifier.padding(start = 8.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Emerald, contentColor = Color(0xFF052E22)),
            ) {
                Text(if (busy) "…" else "إرسال")
            }
        }
    }
}
