package com.aios.phoneai

import android.os.StatFs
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
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.random.Random

// ═══════════════════════ لوحة القيادة ═══════════════════════

@Composable
fun DashboardSection(
    store: PrefsStore,
    onGo: (Int) -> Unit,
    onNewChat: () -> Unit,
    modelStatus: String,
    readyBackend: String,
) {
    val context = LocalContext.current
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            now = System.currentTimeMillis()
            delay(1000)
        }
    }
    val timeStr = remember(now) { SimpleDateFormat("HH:mm:ss", Locale.US).format(Date(now)) }

    var note by remember { mutableStateOf(store.str("quick_note")) }
    var noteSaved by remember { mutableStateOf(false) }
    var newTask by remember { mutableStateOf("") }
    var tasks by remember {
        mutableStateOf(store.list("dash_tasks").map { val p = dec(it); (p.getOrElse(0) { "" }) to (p.getOrElse(1) { "0" } == "1") })
    }
    var newHabit by remember { mutableStateOf("") }
    var habits by remember {
        mutableStateOf(store.list("dash_habits").map { val p = dec(it); (p.getOrElse(0) { "" }) to (p.getOrElse(1) { "0" }.toIntOrNull() ?: 0) })
    }

    fun saveTasks() = store.saveList("dash_tasks", tasks.map { enc(it.first, if (it.second) "1" else "0") })
    fun saveHabits() = store.saveList("dash_habits", habits.map { enc(it.first, it.second.toString()) })

    val modelStore = remember { ModelStore(context.applicationContext) }
    val downloadedModels = remember { ModelCatalog.models.filter { modelStore.isDownloaded(it) } }
    val modelsMb = remember { downloadedModels.sumOf { modelStore.fileFor(it).length() } / 1048576.0 }
    val freeGb = remember {
        val path = context.getExternalFilesDir(null)?.path ?: context.filesDir.path
        StatFs(path).availableBytes / 1_000_000_000.0
    }
    val quotes = listOf(
        "العلم في الصدر لا في السطور، فاصنع فهمًا لا حفظًا.",
        "كل خطوة صغيرة اليوم هي بذرة إنجاز الغد.",
        "اسأل سؤالًا واحدًا جيدًا كل يوم، وستتغير حياتك.",
        "التركيز العميق نصف ساعة خير من يوم مشتت.",
        "من علّم غيره، رسّخ علمه في نفسه.",
        "لا تخف من الخطأ؛ فهو معلّم لا خصم.",
        "رتّب يومك، يرتّب يومك عقلك."
    )
    val quote = quotes[kotlin.math.abs(SimpleDateFormat("yyyyMMdd", Locale.US).format(Date(now)).hashCode()) % quotes.size]

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        SectionTitle("لوحة القيادة", "نظرة حية على منصتك على الهاتف — كل شيء هنا يعمل محليًا.")

        // الساعة والتاريخ
        GlassCardBox {
            Text(
                timeStr,
                style = TextStyle(fontSize = 30.sp, fontWeight = FontWeight.ExtraBold, color = Color.White, textDirection = TextDirection.Ltr),
            )
            Text(fmtDay(now), fontSize = 12.sp, color = Muted, modifier = Modifier.padding(top = 3.dp))
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 9.dp)) {
                Box(Modifier.size(7.dp).clip(RoundedCornerShape(999.dp)).background(if (readyBackend.isNotEmpty()) EmeraldDot else AmberDot))
                Spacer(Modifier.width(6.dp))
                Text(modelStatus, fontSize = 11.sp, color = if (readyBackend.isNotEmpty()) Color(0xFF6EE7B7) else Muted)
            }
        }

        // إحصاءان سريعان حقيقيان من الجهاز
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            GlassCardBox(modifier = Modifier.weight(1f)) {
                Text("نماذج الهاتف المنزلة", fontSize = 10.sp, color = LabelColor)
                Text("${downloadedModels.size} · ${String.format(Locale.US, "%.0f", modelsMb)}MB", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Color.White, modifier = Modifier.padding(top = 4.dp))
                Text(if (downloadedModels.isEmpty()) "لا شيء بعد" else "محفوظة على جهازك", fontSize = 10.5.sp, color = Muted, modifier = Modifier.padding(top = 2.dp))
            }
            GlassCardBox(modifier = Modifier.weight(1f)) {
                Text("مساحة حرة", fontSize = 10.sp, color = LabelColor)
                Text("${String.format(Locale.US, "%.1f", freeGb)} GB", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Color.White, modifier = Modifier.padding(top = 4.dp))
                Text("متاحة لتنزيل النماذج", fontSize = 10.5.sp, color = Muted, modifier = Modifier.padding(top = 2.dp))
            }
        }

        // إجراءات سريعة
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            GhostButton("المحادثة الذكية", true, Modifier.weight(1f)) { onNewChat() }
            GhostButton("التعليم", true, Modifier.weight(1f)) { onGo(3) }
            GhostButton("الأدوات", true, Modifier.weight(1f)) { onGo(8) }
        }

        // ملاحظة سريعة
        GlassCardBox {
            SectionLabel("ملاحظة سريعة")
            FieldBox(note, { note = it; noteSaved = false }, "اكتب ملاحظة لتبقى هنا…", minLines = 2)
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 8.dp)) {
                GradientButton("حفظ الملاحظة", true) { store.putStr("quick_note", note); noteSaved = true }
                if (noteSaved) {
                    Spacer(Modifier.width(9.dp))
                    Text("حُفظت على الجهاز ✓", fontSize = 11.sp, color = Color(0xFF6EE7B7))
                }
            }
        }

        // المهام
        GlassCardBox {
            SectionLabel("مهامي اليوم")
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FieldBox(newTask, { newTask = it }, "مهمة جديدة…", Modifier.weight(1f), singleLine = true)
                GradientButton("إضافة", newTask.isNotBlank()) {
                    tasks = tasks + (newTask.trim() to false); newTask = ""; saveTasks()
                }
            }
            if (tasks.isEmpty()) {
                Text("لا مهام بعد — أضف مهمتك الأولى بالأعلى.", fontSize = 11.5.sp, color = Muted, modifier = Modifier.padding(top = 9.dp))
            } else {
                tasks.forEachIndexed { idx, (title, done) ->
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 9.dp)) {
                        Box(
                            modifier = Modifier
                                .size(22.dp)
                                .clip(RoundedCornerShape(7.dp))
                                .background(if (done) SecondaryIndigo.copy(alpha = 0.25f) else Color.Transparent)
                                .border(1.dp, if (done) Indigo400.copy(alpha = 0.5f) else Color.White.copy(alpha = 0.18f), RoundedCornerShape(7.dp))
                                .clickable {
                                    tasks = tasks.toMutableList().also { it[idx] = title to !done }; saveTasks()
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            if (done) Text("✓", fontSize = 12.sp, color = Indigo300)
                        }
                        Spacer(Modifier.width(9.dp))
                        Text(
                            title,
                            fontSize = 13.sp,
                            color = if (done) Muted else Ink,
                            style = TextStyle(textDecoration = if (done) TextDecoration.LineThrough else TextDecoration.None),
                            modifier = Modifier.weight(1f),
                        )
                        Text(
                            "×",
                            fontSize = 17.sp,
                            color = LabelColor,
                            modifier = Modifier.clickable {
                                tasks = tasks.toMutableList().also { it.removeAt(idx) }; saveTasks()
                            }.padding(horizontal = 6.dp),
                        )
                    }
                }
            }
        }

        // العادات
        GlassCardBox {
            SectionLabel("عدّادات العادات")
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FieldBox(newHabit, { newHabit = it }, "عادة جديدة (قراءة، رياضة…)…", Modifier.weight(1f), singleLine = true)
                GradientButton("إضافة", newHabit.isNotBlank()) {
                    habits = habits + (newHabit.trim() to 0); newHabit = ""; saveHabits()
                }
            }
            habits.forEachIndexed { idx, (name, count) ->
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 10.dp)) {
                    Text(name, fontSize = 13.sp, color = Ink, modifier = Modifier.weight(1f))
                    StatusChip("$count", 2)
                    Spacer(Modifier.width(8.dp))
                    Box(
                        Modifier.size(30.dp).clip(RoundedCornerShape(999.dp)).background(Color.White.copy(alpha = 0.05f))
                            .border(1.dp, HairBorder, RoundedCornerShape(999.dp))
                            .clickable { habits = habits.toMutableList().also { it[idx] = name to (count - 1).coerceAtLeast(0) }; saveHabits() },
                        contentAlignment = Alignment.Center,
                    ) { Text("−", fontSize = 16.sp, color = Muted) }
                    Spacer(Modifier.width(6.dp))
                    Box(
                        Modifier.size(30.dp).clip(RoundedCornerShape(999.dp)).background(gradPrimary)
                            .clickable { habits = habits.toMutableList().also { it[idx] = name to (count + 1) }; saveHabits() },
                        contentAlignment = Alignment.Center,
                    ) { Text("+", fontSize = 16.sp, color = Color.White) }
                }
            }
            if (habits.isEmpty()) {
                Text("لا عدّادات بعد — ابدأ بعادة واحدة صغيرة.", fontSize = 11.5.sp, color = Muted, modifier = Modifier.padding(top = 9.dp))
            }
        }

        GlassCardBox {
            SectionLabel("اقتباس اليوم")
            Text("«$quote»", fontSize = 13.sp, lineHeight = 21.sp, color = SoftInk)
        }
    }
}

// ═══════════════════════ قسم التعليم ═══════════════════════

private data class EduCard(val q: String, val a: String, val reps: Int = 0, val known: Boolean = false)
private data class QuizQ(val stem: String, val correct: String, val wrong: List<String>)

@Composable
fun EducationSection(store: PrefsStore, log: (String) -> Unit) {
    var cards by remember {
        mutableStateOf(store.list("edu_cards").mapNotNull {
            val p = dec(it); if (p.size < 2) null else EduCard(p[0], p[1], p.getOrElse(2) { "0" }.toIntOrNull() ?: 0, p.getOrElse(3) { "0" } == "1")
        })
    }
    var revealed by remember { mutableStateOf<Set<Int>>(emptySet()) }
    var cardQ by remember { mutableStateOf("") }
    var cardA by remember { mutableStateOf("") }

    var questions by remember {
        mutableStateOf(store.list("edu_quiz").mapNotNull {
            val p = dec(it); if (p.size < 5) null else QuizQ(p[0], p[1], listOf(p[2], p[3], p[4]))
        })
    }
    var qStem by remember { mutableStateOf("") }
    var qCorrect by remember { mutableStateOf("") }
    var qWrong by remember { mutableStateOf("") }
    var quizIndex by remember { mutableIntStateOf(-1) }
    var quizRun by remember { mutableIntStateOf(0) }
    var quizScore by remember { mutableIntStateOf(0) }
    var picked by remember { mutableStateOf<String?>(null) }

    var pomoMinutes by remember { mutableIntStateOf(25) }
    var pomoLeft by remember { mutableIntStateOf(25 * 60) }
    var pomoRunning by remember { mutableStateOf(false) }
    var pomoEndAt by remember { mutableLongStateOf(0L) }
    var pomoSessions by remember { mutableIntStateOf(store.int("edu_pomo_sessions")) }

    var mathQ by remember { mutableStateOf("") }
    var mathAns by remember { mutableStateOf(0) }
    var mathInput by remember { mutableStateOf("") }
    var mathMsg by remember { mutableStateOf<String?>(null) }
    var mathOk by remember { mutableIntStateOf(0) }
    var mathTried by remember { mutableIntStateOf(0) }

    fun saveCards() = store.saveList("edu_cards", cards.map { enc(it.q, it.a, it.reps.toString(), if (it.known) "1" else "0") })
    fun saveQuestions() = store.saveList("edu_quiz", questions.map { enc(it.stem, it.correct, it.wrong[0], it.wrong[1], it.wrong[2]) })

    fun newMath() {
        val op = listOf("+", "−", "×").random()
        val (a, b, ans) = when (op) {
            "+" -> { val x = Random.nextInt(9, 99); val y = Random.nextInt(9, 99); Triple(x, y, x + y) }
            "−" -> { val x = Random.nextInt(30, 120); val y = Random.nextInt(9, x); Triple(x, y, x - y) }
            else -> { val x = Random.nextInt(3, 15); val y = Random.nextInt(3, 15); Triple(x, y, x * y) }
        }
        mathQ = "$a $op $b = ؟"; mathAns = ans; mathInput = ""; mathMsg = null
    }
    LaunchedEffect(Unit) { if (mathQ.isEmpty()) newMath() }

    LaunchedEffect(pomoRunning) {
        if (pomoRunning) {
            while (pomoRunning) {
                val left = ((pomoEndAt - System.currentTimeMillis() + 999) / 1000).toInt()
                if (left <= 0) {
                    pomoLeft = 0; pomoRunning = false
                    pomoSessions += 1; store.putInt("edu_pomo_sessions", pomoSessions)
                    log("أنهى جلسة تركيز $pomoMinutes دقيقة")
                    break
                }
                pomoLeft = left
                delay(200)
            }
        }
    }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        SectionTitle("قسم التعليم والاختبارات", "بطاقات مذاكرة واختبارات ومؤقّت تركيز وتدريب حساب — كلها محلية على هاتفك.")

        // البطاقات التعليمية
        GlassCardBox {
            SectionLabel("بطاقات تعليمية (اضغط البطاقة لقلبها)")
            FieldBox(cardQ, { cardQ = it }, "السؤال أو المصطلح…", singleLine = true)
            Spacer(Modifier.height(8.dp))
            FieldBox(cardA, { cardA = it }, "الجواب…", singleLine = true)
            Spacer(Modifier.height(8.dp))
            GradientButton("إضافة بطاقة", cardQ.isNotBlank() && cardA.isNotBlank()) {
                cards = cards + EduCard(cardQ.trim(), cardA.trim()); cardQ = ""; cardA = ""; saveCards()
            }
            cards.forEachIndexed { idx, c ->
                Column(
                    modifier = Modifier.fillMaxWidth().padding(top = 10.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(Color.White.copy(alpha = 0.03f))
                        .border(1.dp, HairBorder, RoundedCornerShape(14.dp))
                        .clickable { revealed = if (idx in revealed) revealed - idx else revealed + idx }
                        .padding(12.dp),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(if (idx in revealed) c.a else c.q, fontSize = 13.5.sp, lineHeight = 20.sp, color = Ink, modifier = Modifier.weight(1f))
                        Spacer(Modifier.width(8.dp))
                        StatusChip("مراجعة ${c.reps}", if (c.known) 1 else 0)
                    }
                    Row(modifier = Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        GhostButton("تذكرتها ✓", true) {
                            cards = cards.toMutableList().also { it[idx] = c.copy(reps = c.reps + 1, known = true) }; saveCards()
                        }
                        GhostButton("أعدها لاحقًا", true) {
                            cards = cards.toMutableList().also { it[idx] = c.copy(reps = c.reps + 1, known = false) }; saveCards()
                        }
                        GhostButton("حذف", true) {
                            cards = cards.toMutableList().also { it.removeAt(idx) }; revealed = revealed - idx; saveCards()
                        }
                    }
                }
            }
            if (cards.isEmpty()) Text("لا بطاقات بعد — أضف أول بطاقة بالأعلى وابدأ المراجعة.", fontSize = 11.5.sp, color = Muted, modifier = Modifier.padding(top = 9.dp))
        }

        // الاختبارات
        GlassCardBox {
            SectionLabel("اختبارات من صنعك")
            if (quizIndex < 0) {
                FieldBox(qStem, { qStem = it }, "نص السؤال…", singleLine = true)
                Spacer(Modifier.height(8.dp))
                FieldBox(qCorrect, { qCorrect = it }, "الجواب الصحيح…", singleLine = true)
                Spacer(Modifier.height(8.dp))
                FieldBox(qWrong, { qWrong = it }, "أجوبة خاطئة مفصولة بفاصلة (3)…", singleLine = true)
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    GradientButton("إضافة سؤال", qStem.isNotBlank() && qCorrect.isNotBlank() && qWrong.split(",").filter { it.isNotBlank() }.size == 3) {
                        val w = qWrong.split(",").map { it.trim() }
                        questions = questions + QuizQ(qStem.trim(), qCorrect.trim(), w); qStem = ""; qCorrect = ""; qWrong = ""; saveQuestions()
                    }
                    if (questions.isNotEmpty()) {
                        GradientButton("بدء الاختبار (${questions.size})", true) {
                            quizRun += 1; quizIndex = 0; quizScore = 0; picked = null
                        }
                    }
                }
                if (questions.isNotEmpty()) {
                    Text("أسئلة محفوظة: ${questions.size} — «بدء الاختبار» يخلط الخيارات كل مرة.", fontSize = 11.sp, color = Muted, modifier = Modifier.padding(top = 8.dp))
                }
            } else if (quizIndex < questions.size) {
                val item = questions[quizIndex]
                val options = remember(quizIndex, quizRun) { (listOf(item.correct) + item.wrong).shuffled(Random(quizRun * 1000L + quizIndex)) }
                Text("سؤال ${quizIndex + 1} من ${questions.size}", fontSize = 11.sp, color = LabelColor)
                Text(item.stem, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = Color.White, modifier = Modifier.padding(top = 5.dp))
                options.forEach { opt ->
                    val isPicked = picked == opt
                    val isRight = opt == item.correct
                    val bg = when {
                        picked == null -> Color.White.copy(alpha = 0.04f)
                        isRight -> Color(0xFF34D399).copy(alpha = 0.16f)
                        isPicked -> Color(0xFFF43F5E).copy(alpha = 0.16f)
                        else -> Color.White.copy(alpha = 0.04f)
                    }
                    Box(
                        modifier = Modifier.fillMaxWidth().padding(top = 8.dp)
                            .clip(RoundedCornerShape(12.dp)).background(bg)
                            .border(1.dp, HairBorder, RoundedCornerShape(12.dp))
                            .then(if (picked == null) Modifier.clickable {
                                picked = opt
                                if (isRight) quizScore += 1
                            } else Modifier)
                            .padding(12.dp),
                    ) {
                        Text(opt, fontSize = 13.5.sp, color = Ink)
                    }
                }
                if (picked != null) {
                    Spacer(Modifier.height(10.dp))
                    GradientButton(if (quizIndex + 1 < questions.size) "السؤال التالي" else "إنهاء وعرض النتيجة", true) {
                        if (quizIndex + 1 < questions.size) { quizIndex += 1; picked = null }
                        else { log("أنهى اختبار تعليم بنتيجة $quizScore/${questions.size}"); quizIndex = questions.size }
                    }
                }
            } else {
                Text("نتيجتك: $quizScore من ${questions.size}", fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
                Text(if (quizScore == questions.size) "علامة كاملة — أحسنت!" else "راجع البطاقات الخاطئة ثم أعد المحاولة.", fontSize = 12.sp, color = Muted, modifier = Modifier.padding(top = 5.dp))
                Spacer(Modifier.height(10.dp))
                GradientButton("اختبار جديد", true) { quizIndex = -1; quizRun += 1 }
            }
        }

        // مؤقت التركيز
        GlassCardBox {
            SectionLabel("مؤقّت تركيز (بومودورو)")
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 4.dp)) {
                listOf(15, 25, 50).forEach { m ->
                    val sel = pomoMinutes == m
                    Box(
                        Modifier.clip(RoundedCornerShape(10.dp))
                            .background(if (sel) SecondaryIndigo.copy(alpha = 0.18f) else Color.White.copy(alpha = 0.04f))
                            .border(1.dp, if (sel) Indigo400.copy(alpha = 0.4f) else HairBorder, RoundedCornerShape(10.dp))
                            .clickable { if (!pomoRunning) { pomoMinutes = m; pomoLeft = m * 60 } }
                            .padding(horizontal = 14.dp, vertical = 8.dp),
                    ) { Text("$m د", fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = if (sel) Color.White else Muted) }
                }
                Spacer(Modifier.weight(1f))
                StatusChip("جلسات منجزة: $pomoSessions", 1)
            }
            Text(
                "%02d:%02d".format(pomoLeft / 60, pomoLeft % 60),
                style = TextStyle(fontSize = 34.sp, fontWeight = FontWeight.ExtraBold, color = Color.White, textDirection = TextDirection.Ltr),
                modifier = Modifier.padding(top = 10.dp),
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
                GradientButton(if (pomoRunning) "إيقاف مؤقت" else "تشغيل", true) {
                    if (pomoRunning) pomoRunning = false
                    else {
                        if (pomoLeft <= 0) pomoLeft = pomoMinutes * 60
                        pomoEndAt = System.currentTimeMillis() + pomoLeft * 1000L
                        pomoRunning = true
                    }
                }
                GhostButton("إعادة ضبط", true) { pomoRunning = false; pomoLeft = pomoMinutes * 60 }
            }
        }

        // تمرين حساب
        GlassCardBox {
            SectionLabel("تمرين حساب سريع")
            Text(mathQ, style = TextStyle(fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, color = Color.White, textDirection = TextDirection.Ltr), modifier = Modifier.padding(top = 4.dp))
            Spacer(Modifier.height(8.dp))
            FieldBox(mathInput, { mathInput = it }, "جوابك…", singleLine = true)
            mathMsg?.let { Text(it, fontSize = 12.sp, color = if (it.startsWith("صح")) Color(0xFF6EE7B7) else Color(0xFFFDA4AF), modifier = Modifier.padding(top = 7.dp)) }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 9.dp)) {
                GradientButton("تحقق", mathInput.isNotBlank()) {
                    mathTried += 1
                    if (mathInput.trim().toIntOrNull() == mathAns) { mathOk += 1; mathMsg = "صح! أحسنت — جرّب التالي" }
                    else mathMsg = "ليس صحيحًا — الجواب هو $mathAns"
                }
                GhostButton("سؤال جديد", true) { newMath() }
                Spacer(Modifier.weight(1f))
                StatusChip("$mathOk/$mathTried صح", 2)
            }
        }
    }
}

// ═══════════════════════ المكتبة والمعرفة ═══════════════════════

@Composable
fun LibrarySection(store: PrefsStore, log: (String) -> Unit) {
    var notes by remember {
        mutableStateOf(store.list("lib_notes").mapNotNull {
            val p = dec(it); if (p.size < 3) null else Triple(p[0], p[1], p[2])
        })
    }
    var query by remember { mutableStateOf("") }
    var title by remember { mutableStateOf("") }
    var body by remember { mutableStateOf("") }

    fun save() = store.saveList("lib_notes", notes.map { enc(it.first, it.second, it.third) })

    val filtered = if (query.isBlank()) notes else notes.filter { it.first.contains(query, true) || it.second.contains(query, true) }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        SectionTitle("المكتبة والمعرفة", "ملاحظاتك ومعارفك محفوظة على الهاتف — ابحث فيها في أي وقت.")
        FieldBox(query, { query = it }, "ابحث في المكتبة…", singleLine = true)
        GlassCardBox {
            SectionLabel("ملاحظة جديدة")
            FieldBox(title, { title = it }, "العنوان…", singleLine = true)
            Spacer(Modifier.height(8.dp))
            FieldBox(body, { body = it }, "اكتب المعرفة أو الملاحظة…", minLines = 3)
            Spacer(Modifier.height(9.dp))
            GradientButton("حفظ في المكتبة", title.isNotBlank() || body.isNotBlank()) {
                notes = listOf(Triple(title.trim().ifBlank { "ملاحظة" }, body.trim(), System.currentTimeMillis().toString())) + notes
                title = ""; body = ""; save(); log("أضاف ملاحظة إلى المكتبة")
            }
        }
        if (filtered.isEmpty()) {
            Text(if (notes.isEmpty()) "المكتبة فارغة بعد — أضف أول ملاحظة بالأعلى." else "لا نتائج مطابقة لبحثك.", fontSize = 12.sp, color = Muted)
        } else {
            filtered.forEach { n ->
                val idx = notes.indexOf(n)
                GlassCardBox {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(n.first, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Color.White, modifier = Modifier.weight(1f))
                        Text(
                            "×", fontSize = 18.sp, color = LabelColor,
                            modifier = Modifier.clickable { notes = notes.toMutableList().also { it.removeAt(idx) }; save() }.padding(horizontal = 6.dp),
                        )
                    }
                    if (n.second.isNotEmpty()) {
                        Text(n.second, fontSize = 12.5.sp, lineHeight = 20.sp, color = SoftInk, modifier = Modifier.padding(top = 5.dp))
                    }
                    Text(fmtTime(n.third.toLongOrNull() ?: 0L), fontSize = 10.sp, color = LabelColor, modifier = Modifier.padding(top = 7.dp))
                }
            }
        }
    }
}

// ═══════════════════════ صندوق الأدوات ═══════════════════════

@Composable
fun ToolkitSection(store: PrefsStore) {
    val tools = listOf("آلة حاسبة", "محول عملات", "مولد كلمات مرور", "عدّاد كلمات", "محول أحرف", "ساعة إيقاف", "قرعة عشوائية", "محول وحدات")
    var sel by remember { mutableIntStateOf(0) }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        SectionTitle("صندوق أدوات المنصة", "أدوات محلية خفيفة تعمل على الهاتف فورًا دون إنترنت.")
        Row(
            modifier = Modifier.horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            tools.forEachIndexed { i, name ->
                val active = sel == i
                Box(
                    Modifier.clip(RoundedCornerShape(999.dp))
                        .background(if (active) SecondaryIndigo.copy(alpha = 0.18f) else Color.White.copy(alpha = 0.04f))
                        .border(1.dp, if (active) Indigo400.copy(alpha = 0.4f) else HairBorder, RoundedCornerShape(999.dp))
                        .clickable { sel = i }
                        .padding(horizontal = 13.dp, vertical = 8.dp),
                ) {
                    Text(name, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = if (active) Color.White else Muted)
                }
            }
        }
        when (sel) {
            0 -> CalculatorTool()
            1 -> CurrencyTool(store)
            2 -> PasswordTool()
            3 -> WordCountTool()
            4 -> CaseTool()
            5 -> StopwatchTool()
            6 -> RandomTool()
            else -> UnitTool()
        }
    }
}

private fun calcApply(a: Double, b: Double, op: Char): Double = when (op) {
    '+' -> a + b
    '−' -> a - b
    '×' -> a * b
    '÷' -> if (b == 0.0) Double.NaN else a / b
    else -> b
}

private fun calcFmt(v: Double): String = when {
    v.isNaN() -> "خطأ"
    v == v.toLong().toDouble() && kotlin.math.abs(v) < 1e15 -> v.toLong().toString()
    else -> String.format(Locale.US, "%.6f", v).trimEnd('0').trimEnd('.')
}

@Composable
private fun CalculatorTool() {
    var display by remember { mutableStateOf("0") }
    var acc by remember { mutableStateOf<Double?>(null) }
    var op by remember { mutableStateOf<Char?>(null) }
    var fresh by remember { mutableStateOf(true) }

    fun digit(d: String) {
        display = if (fresh || display == "0") d else display + d
        fresh = false
    }
    fun pressOp(o: Char) {
        val v = display.toDoubleOrNull() ?: 0.0
        acc = if (acc != null && op != null && !fresh) calcApply(acc!!, v, op!!) else v
        op = o; fresh = true; display = calcFmt(acc!!)
    }

    GlassCardBox {
        Text(display, style = TextStyle(fontSize = 32.sp, fontWeight = FontWeight.ExtraBold, color = Color.White, textDirection = TextDirection.Ltr), modifier = Modifier.align(Alignment.End))
        val rows = listOf(
            listOf("7", "8", "9", "÷"),
            listOf("4", "5", "6", "×"),
            listOf("1", "2", "3", "−"),
            listOf("0", ".", "=", "+"),
        )
        rows.forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
                row.forEach { btn ->
                    val isOp = btn in listOf("÷", "×", "−", "+", "=")
                    Box(
                        Modifier.weight(1f).height(52.dp).clip(RoundedCornerShape(14.dp))
                            .then(if (btn == "=") Modifier.background(gradPrimary) else Modifier.background(Color.White.copy(alpha = 0.05f)))
                            .border(1.dp, HairBorder, RoundedCornerShape(14.dp))
                            .clickable {
                                when (btn) {
                                    "=" -> {
                                        val v = display.toDoubleOrNull() ?: 0.0
                                        if (acc != null && op != null) {
                                            display = calcFmt(calcApply(acc!!, v, op!!)); acc = null; op = null; fresh = true
                                        }
                                    }
                                    "÷" -> pressOp('÷')
                                    "×" -> pressOp('×')
                                    "−" -> pressOp('−')
                                    "+" -> pressOp('+')
                                    "." -> { if (!display.contains(".")) { display += "."; fresh = false } }
                                    else -> digit(btn)
                                }
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(btn, fontSize = 18.sp, fontWeight = FontWeight.Bold, color = if (isOp) Color.White else Ink)
                    }
                }
            }
        }
        Spacer(Modifier.height(8.dp))
        GhostButton("مسح الكل (C)", true, Modifier.fillMaxWidth()) {
            display = "0"; acc = null; op = null; fresh = true
        }
    }
}

@Composable
private fun CurrencyTool(store: PrefsStore) {
    var amount by remember { mutableStateOf("100") }
    var from by remember { mutableStateOf("USD") }
    var to by remember { mutableStateOf("ILS") }
    var usdRate by remember { mutableStateOf(store.str("cur_usd", "3.70")) }
    var eurRate by remember { mutableStateOf(store.str("cur_eur", "3.95")) }
    var saved by remember { mutableStateOf(false) }

    fun rateOf(c: String): Double = when (c) {
        "USD" -> usdRate.toDoubleOrNull() ?: 0.0
        "EUR" -> eurRate.toDoubleOrNull() ?: 0.0
        else -> 1.0
    }
    val amt = amount.toDoubleOrNull() ?: 0.0
    val result = if (rateOf(to) > 0) amt * rateOf(from) / rateOf(to) else 0.0

    GlassCardBox {
        SectionLabel("محول عملات (الأسعار يدوية من عندك)")
        FieldBox(amount, { amount = it }, "المبلغ…", singleLine = true)
        Spacer(Modifier.height(9.dp))
        Text("من", fontSize = 11.sp, color = LabelColor)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 5.dp)) {
            listOf("USD", "EUR", "ILS").forEach { c ->
                val sel = from == c
                Box(
                    Modifier.clip(RoundedCornerShape(10.dp))
                        .background(if (sel) SecondaryIndigo.copy(alpha = 0.18f) else Color.White.copy(alpha = 0.04f))
                        .border(1.dp, if (sel) Indigo400.copy(alpha = 0.4f) else HairBorder, RoundedCornerShape(10.dp))
                        .clickable { from = c }
                        .padding(horizontal = 14.dp, vertical = 8.dp),
                ) { Text(c, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = if (sel) Color.White else Muted) }
            }
        }
        Spacer(Modifier.height(9.dp))
        Text("إلى", fontSize = 11.sp, color = LabelColor)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 5.dp)) {
            listOf("ILS", "USD", "EUR").forEach { c ->
                val sel = to == c
                Box(
                    Modifier.clip(RoundedCornerShape(10.dp))
                        .background(if (sel) SecondaryIndigo.copy(alpha = 0.18f) else Color.White.copy(alpha = 0.04f))
                        .border(1.dp, if (sel) Indigo400.copy(alpha = 0.4f) else HairBorder, RoundedCornerShape(10.dp))
                        .clickable { to = c }
                        .padding(horizontal = 14.dp, vertical = 8.dp),
                ) { Text(c, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = if (sel) Color.White else Muted) }
            }
        }
        Spacer(Modifier.height(12.dp))
        Text(
            "${String.format(Locale.US, "%.2f", result)} $to",
            style = TextStyle(fontSize = 24.sp, fontWeight = FontWeight.ExtraBold, color = Color.White, textDirection = TextDirection.Ltr),
        )
        Text("نحوّل عبر الشيكل: ${amount.ifBlank { "0" }} $from = ${String.format(Locale.US, "%.2f", amt * rateOf(from))} ILS", fontSize = 11.sp, color = Muted, modifier = Modifier.padding(top = 4.dp))
        Spacer(Modifier.height(12.dp))
        Text("أسعارك (وحدة العملة بالشيكل)", fontSize = 11.sp, color = LabelColor)
        Spacer(Modifier.height(6.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FieldBox(usdRate, { usdRate = it; saved = false }, "USD", Modifier.weight(1f), singleLine = true)
            FieldBox(eurRate, { eurRate = it; saved = false }, "EUR", Modifier.weight(1f), singleLine = true)
        }
        Spacer(Modifier.height(8.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            GradientButton("حفظ الأسعار", true) {
                store.putStr("cur_usd", usdRate); store.putStr("cur_eur", eurRate); saved = true
            }
            if (saved) {
                Spacer(Modifier.width(9.dp))
                Text("حُفظت ✓", fontSize = 11.sp, color = Color(0xFF6EE7B7))
            }
        }
    }
}

@Composable
private fun ToggleChip(label: String, on: Boolean, set: (Boolean) -> Unit) {
    Box(
        Modifier.clip(RoundedCornerShape(999.dp))
            .background(if (on) SecondaryIndigo.copy(alpha = 0.18f) else Color.White.copy(alpha = 0.04f))
            .border(1.dp, if (on) Indigo400.copy(alpha = 0.4f) else HairBorder, RoundedCornerShape(999.dp))
            .clickable { set(!on) }
            .padding(horizontal = 12.dp, vertical = 7.dp),
    ) { Text(label, fontSize = 12.sp, color = if (on) Color.White else Muted) }
}

@Composable
private fun PasswordTool() {
    val clipboard = LocalClipboardManager.current
    var length by remember { mutableIntStateOf(16) }
    var useLetters by remember { mutableStateOf(true) }
    var useDigits by remember { mutableStateOf(true) }
    var useSymbols by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf("") }
    var copied by remember { mutableStateOf(false) }
    val random = remember { SecureRandom() }

    GlassCardBox {
        SectionLabel("مولد كلمات مرور قوية")
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 4.dp)) {
            listOf(12, 16, 24, 32).forEach { len ->
                val sel = length == len
                Box(
                    Modifier.clip(RoundedCornerShape(10.dp))
                        .background(if (sel) SecondaryIndigo.copy(alpha = 0.18f) else Color.White.copy(alpha = 0.04f))
                        .border(1.dp, if (sel) Indigo400.copy(alpha = 0.4f) else HairBorder, RoundedCornerShape(10.dp))
                        .clickable { length = len }
                        .padding(horizontal = 13.dp, vertical = 8.dp),
                ) { Text("$len حرف", fontSize = 12.5.sp, color = if (sel) Color.White else Muted) }
            }
        }
        Spacer(Modifier.height(9.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ToggleChip("أحرف", useLetters) { useLetters = it }
            ToggleChip("أرقام", useDigits) { useDigits = it }
            ToggleChip("رموز", useSymbols) { useSymbols = it }
        }
        Spacer(Modifier.height(11.dp))
        GradientButton("توليد كلمة مرور", true) {
            var pool = ""
            if (useLetters) pool += "abcdefghABCDEFGHJKLMNPQRSTUVWXYZ23456789"
            if (useDigits) pool += "0123456789"
            if (useSymbols) pool += "!@#$%^&*_-+="
            if (pool.isEmpty()) pool = "abcdefghABCDEFGHJKLMNPQRSTUVWXYZ23456789"
            result = buildString(length) { repeat(length) { append(pool[random.nextInt(pool.length)]) } }
            copied = false
        }
        if (result.isNotEmpty()) {
            Text(result, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Color.White, modifier = Modifier.padding(top = 12.dp))
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                GhostButton(if (copied) "نُسخت ✓" else "نسخ كلمة المرور", true) {
                    clipboard.setText(AnnotatedString(result)); copied = true
                }
            }
        }
    }
}

@Composable
private fun WordCountTool() {
    var text by remember { mutableStateOf("") }
    val words = text.split(Regex("\\s+")).count { it.isNotBlank() }
    val lines = if (text.isEmpty()) 0 else text.count { it == '\n' } + 1
    GlassCardBox {
        SectionLabel("عدّاد كلمات وحروف")
        FieldBox(text, { text = it }, "الصق أو اكتب نصك هنا…", minLines = 5)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 10.dp)) {
            StatusChip("كلمات: $words", 2)
            StatusChip("حروف: ${text.length}", 2)
            StatusChip("أسطر: $lines", 2)
        }
    }
}

@Composable
private fun CaseTool() {
    var text by remember { mutableStateOf("") }
    var out by remember { mutableStateOf("") }
    GlassCardBox {
        SectionLabel("محول أحرف لاتينية")
        FieldBox(text, { text = it }, "اكتب نصًا إنجليزيًا…", singleLine = true)
        Spacer(Modifier.height(9.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            GhostButton("كبير UPPER", true, Modifier.weight(1f)) { out = text.uppercase() }
            GhostButton("صغير lower", true, Modifier.weight(1f)) { out = text.lowercase() }
        }
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            GhostButton("عكس النص", true, Modifier.weight(1f)) { out = text.reversed() }
            GhostButton("بداية كل كلمة كبيرة", true, Modifier.weight(1f)) {
                out = text.split(" ").joinToString(" ") { w -> w.replaceFirstChar { it.titlecase() } }
            }
        }
        if (out.isNotEmpty()) {
            Text(out, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Color.White, modifier = Modifier.padding(top = 12.dp))
        }
    }
}

@Composable
private fun StopwatchTool() {
    var running by remember { mutableStateOf(false) }
    var elapsed by remember { mutableLongStateOf(0L) }
    LaunchedEffect(running) {
        if (running) {
            var last = System.currentTimeMillis()
            while (running) {
                val nowMs = System.currentTimeMillis()
                elapsed += (nowMs - last)
                last = nowMs
                delay(47)
            }
        }
    }
    val mins = elapsed / 60000
    val secs = (elapsed % 60000) / 1000
    val tenths = (elapsed % 1000) / 100
    GlassCardBox {
        SectionLabel("ساعة إيقاف")
        Text(
            "%02d:%02d.%d".format(mins, secs, tenths),
            style = TextStyle(fontSize = 36.sp, fontWeight = FontWeight.ExtraBold, color = Color.White, textDirection = TextDirection.Ltr),
            modifier = Modifier.padding(top = 6.dp),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 10.dp)) {
            GradientButton(if (running) "إيقاف" else "تشغيل", true) { running = !running }
            GhostButton("تصفير", true) { running = false; elapsed = 0L }
        }
    }
}

@Composable
private fun RandomTool() {
    var min by remember { mutableStateOf("1") }
    var max by remember { mutableStateOf("100") }
    var result by remember { mutableStateOf("—") }
    GlassCardBox {
        SectionLabel("قرعة عشوائية")
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FieldBox(min, { min = it }, "من", Modifier.weight(1f), singleLine = true)
            FieldBox(max, { max = it }, "إلى", Modifier.weight(1f), singleLine = true)
        }
        Text(result, fontSize = 30.sp, fontWeight = FontWeight.ExtraBold, color = Color.White, modifier = Modifier.padding(top = 12.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
            GradientButton("رقم عشوائي", true) {
                val lo = min.toIntOrNull() ?: 1
                val hi = max.toIntOrNull() ?: 100
                result = if (hi >= lo) Random.nextInt(lo, hi + 1).toString() else "النطاق غير صحيح"
            }
            GhostButton("عملة", true) { result = if (Random.nextBoolean()) "رأس" else "كتابة" }
            GhostButton("نرد", true) { result = "🎲 ${Random.nextInt(1, 7)}" }
        }
    }
}

@Composable
private fun UnitChipsRow(units: Map<String, Double>, current: String, set: (String) -> Unit) {
    Row(
        modifier = Modifier.horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        units.keys.forEach { u ->
            val sel = current == u
            Box(
                Modifier.clip(RoundedCornerShape(999.dp))
                    .background(if (sel) SecondaryIndigo.copy(alpha = 0.18f) else Color.White.copy(alpha = 0.04f))
                    .border(1.dp, if (sel) Indigo400.copy(alpha = 0.4f) else HairBorder, RoundedCornerShape(999.dp))
                    .clickable { set(u) }
                    .padding(horizontal = 12.dp, vertical = 7.dp),
            ) { Text(u, fontSize = 12.sp, color = if (sel) Color.White else Muted) }
        }
    }
}

@Composable
private fun UnitTool() {
    val units = linkedMapOf("مليمتر" to 0.001, "سنتيمتر" to 0.01, "متر" to 1.0, "كيلومتر" to 1000.0)
    var value by remember { mutableStateOf("1") }
    var from by remember { mutableStateOf("كيلومتر") }
    var to by remember { mutableStateOf("متر") }
    val v = value.toDoubleOrNull() ?: 0.0
    val res = v * (units[from] ?: 1.0) / (units[to] ?: 1.0)

    GlassCardBox {
        SectionLabel("محول وحدات طول")
        FieldBox(value, { value = it }, "القيمة…", singleLine = true)
        Spacer(Modifier.height(9.dp))
        Text("من", fontSize = 11.sp, color = LabelColor)
        Spacer(Modifier.height(5.dp))
        UnitChipsRow(units, from) { from = it }
        Spacer(Modifier.height(9.dp))
        Text("إلى", fontSize = 11.sp, color = LabelColor)
        Spacer(Modifier.height(5.dp))
        UnitChipsRow(units, to) { to = it }
        Text(
            "${String.format(Locale.US, "%.4f", res).trimEnd('0').trimEnd('.')} $to",
            fontSize = 22.sp, fontWeight = FontWeight.ExtraBold, color = Color.White,
            modifier = Modifier.padding(top = 12.dp),
        )
    }
}
