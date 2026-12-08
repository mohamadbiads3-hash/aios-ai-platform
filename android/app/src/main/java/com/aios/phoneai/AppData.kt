package com.aios.phoneai

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * تخزين محلي بسيط (SharedPreferences) لكل أقسام التطبيق — ملاحظات، بطاقات،
 * مشاريع، سجل نشاط، إعدادات... بنفس روح تخزين الموقع في localStorage.
 */
class PrefsStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("aios_phone", Context.MODE_PRIVATE)

    fun str(key: String, def: String = ""): String = prefs.getString(key, def) ?: def
    fun putStr(key: String, value: String) { prefs.edit().putString(key, value).apply() }

    fun bool(key: String, def: Boolean = false): Boolean = prefs.getBoolean(key, def)
    fun putBool(key: String, value: Boolean) { prefs.edit().putBoolean(key, value).apply() }

    fun int(key: String, def: Int = 0): Int = prefs.getInt(key, def)
    fun putInt(key: String, value: Int) { prefs.edit().putInt(key, value).apply() }

    fun list(key: String): MutableList<String> {
        val raw = prefs.getString(key, null) ?: return mutableListOf()
        return try {
            val arr = JSONArray(raw)
            MutableList(arr.length()) { arr.optString(it) }
        } catch (_: Exception) {
            mutableListOf()
        }
    }

    fun saveList(key: String, items: List<String>) {
        prefs.edit().putString(key, JSONArray(items).toString()).apply()
    }

    fun clearAll() { prefs.edit().clear().apply() }
}

/** ترميز سجل واحد بحقول مفصولة بمحرف تحكم لا يظهر في نصوص المستخدم عادة. */
fun enc(vararg fields: String): String = fields.joinToString("\u0001")
fun dec(s: String): List<String> = s.split("\u0001")

fun fmtTime(ts: Long): String =
    SimpleDateFormat("dd/MM HH:mm", Locale.forLanguageTag("ar-EG-u-nu-latn")).format(Date(ts))

fun fmtDay(ts: Long): String =
    SimpleDateFormat("EEEE d MMMM yyyy", Locale.forLanguageTag("ar-EG-u-nu-latn")).format(Date(ts))

/** ألوان التمييز الخمسة كالموقع تمامًا (data-accent في index.css). */
val ACCENTS: LinkedHashMap<String, Triple<String, Long, Long>> = linkedMapOf(
    "blue" to Triple("أزرق", 0xFF3B82F6, 0xFF6366F1),
    "violet" to Triple("بنفسجي", 0xFF8B5CF6, 0xFFD946EF),
    "emerald" to Triple("زمردي", 0xFF10B981, 0xFF2DD4BF),
    "amber" to Triple("عنبري", 0xFFF59E0B, 0xFFFB7185),
    "rose" to Triple("وردي", 0xFFF43F5E, 0xFFA855F7),
)

fun accentBrush(accentId: String): Brush {
    val p = ACCENTS[accentId] ?: ACCENTS["blue"]!!
    return Brush.horizontalGradient(listOf(Color(p.second), Color(p.third)))
}

/** بطاقة زجاجية كـ .glass / .card في الموقع. */
@Composable
fun GlassCardBox(
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(GlassCard.copy(alpha = 0.55f))
            .border(1.dp, Color.White.copy(alpha = 0.07f), RoundedCornerShape(18.dp))
            .padding(14.dp),
        content = content,
    )
}

/** حقل إدخال كـ .field في الموقع. */
@Composable
fun FieldBox(
    value: String,
    onChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    singleLine: Boolean = false,
    minLines: Int = 1,
) {
    BasicTextField(
        value = value,
        onValueChange = onChange,
        enabled = enabled,
        singleLine = singleLine,
        minLines = minLines,
        maxLines = if (singleLine) 1 else 6,
        textStyle = TextStyle(fontSize = 14.sp, lineHeight = 20.sp, color = Ink),
        cursorBrush = SolidColor(Indigo400),
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(Color(0xFF020617).copy(alpha = 0.55f))
            .border(1.dp, HairBorder, RoundedCornerShape(12.dp))
            .padding(horizontal = 12.dp, vertical = 10.dp),
        decorationBox = { inner ->
            androidx.compose.foundation.layout.Box {
                if (value.isEmpty()) {
                    Text(placeholder, fontSize = 13.sp, color = LabelColor.copy(alpha = 0.85f))
                }
                inner()
            }
        },
    )
}

/** عنوان قسم صغير كـ .section-label في الموقع. */
@Composable
fun SectionLabel(text: String) {
    Text(
        text,
        fontSize = 10.sp,
        fontWeight = FontWeight.SemiBold,
        color = LabelColor,
        modifier = Modifier.padding(bottom = 2.dp),
    )
}

@Composable
fun SectionTitle(title: String, sub: String = "") {
    Column {
        Text(title, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
        if (sub.isNotEmpty()) {
            Spacer(modifier = Modifier.height(3.dp))
            Text(sub, fontSize = 11.5.sp, lineHeight = 18.sp, color = Muted)
        }
    }
}
