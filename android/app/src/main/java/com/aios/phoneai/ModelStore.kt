package com.aios.phoneai

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/** نماذج هاتف خفيفة فقط (LiteRT .litertlm) — تُنزّل على الجهاز وتعمل محليًا دون مفاتيح. */
data class PhoneModelOption(
    val id: String,
    val name: String,
    val fileName: String,
    val sizeLabel: String,
    val downloadUrl: String,
    val desc: String,
)

object ModelCatalog {
    val models: List<PhoneModelOption> = listOf(
        PhoneModelOption(
            id = "smollm2-135m",
            name = "SmolLM2 135M — الأسرع",
            fileName = "SmolLM2_135M_Instruct.litertlm",
            sizeLabel = "136MB",
            downloadUrl = "https://huggingface.co/litert-community/SmolLM2-135M-Instruct/resolve/main/SmolLM2_135M_Instruct.litertlm",
            desc = "أخف نموذج ممكن: تنزيل سريع وردود فورية على أي هاتف، جودة أساسية للأسئلة القصيرة.",
        ),
        PhoneModelOption(
            id = "smollm2-360m",
            name = "SmolLM2 360M — متوازن",
            fileName = "SmolLM2_360M_instruct.litertlm",
            sizeLabel = "356MB",
            downloadUrl = "https://huggingface.co/litert-community/SmolLM2-360M-Instruct/resolve/main/SmolLM2_360M_instruct.litertlm",
            desc = "توازن ممتاز بين الحجم والجودة للهواتف المتوسطة (رام 3GB فأعلى).",
        ),
        PhoneModelOption(
            id = "gemma3-1b",
            name = "Gemma 3 1B — الأجود",
            fileName = "gemma3-1b-it-int4.litertlm",
            sizeLabel = "557MB",
            downloadUrl = "https://huggingface.co/litert-community/Gemma3-1B-IT/resolve/main/gemma3-1b-it-int4.litertlm",
            desc = "أفضل جودة وعربية في الفئة، يحتاج رام ~3GB ومساحة أكبر.",
        ),
    )
}

class ModelStore(context: Context) {
    private val dir: File = File(context.getExternalFilesDir(null) ?: context.filesDir, "models").apply { mkdirs() }

    fun fileFor(model: PhoneModelOption): File = File(dir, model.fileName)

    fun isDownloaded(model: PhoneModelOption): Boolean =
        fileFor(model).exists() && fileFor(model).length() > 1_000_000

    suspend fun download(model: PhoneModelOption, onProgress: (Float) -> Unit): File = withContext(Dispatchers.IO) {
        val dest = fileFor(model)
        if (dest.exists() && dest.length() > 1_000_000) return@withContext dest
        val tmp = File(dir, model.fileName + ".part")
        if (tmp.exists()) tmp.delete()
        val conn = (URL(model.downloadUrl).openConnection() as HttpURLConnection).apply {
            connectTimeout = 30_000
            readTimeout = 60_000
            instanceFollowRedirects = true
            setRequestProperty("User-Agent", "AIOS-PhoneAI/1.0")
        }
        try {
            val total = conn.contentLengthLong.coerceAtLeast(1L)
            conn.inputStream.use { input ->
                tmp.outputStream().use { out ->
                    val buf = ByteArray(128 * 1024)
                    var read = 0L
                    var lastPct = -1
                    while (true) {
                        val n = input.read(buf)
                        if (n == -1) break
                        out.write(buf, 0, n)
                        read += n
                        val pct = ((read * 100) / total).toInt()
                        if (pct != lastPct) {
                            lastPct = pct
                            withContext(Dispatchers.Main) { onProgress(pct / 100f) }
                        }
                    }
                }
            }
            if (tmp.length() < 1_000_000) throw IllegalStateException("اكتمل التنزيل ناقصًا — أعد المحاولة على شبكة أسرع")
            if (dest.exists()) dest.delete()
            if (!tmp.renameTo(dest)) throw IllegalStateException("تعذّر حفظ ملف النموذج على الجهاز")
        } finally {
            conn.disconnect()
        }
        dest
    }

    fun delete(model: PhoneModelOption) {
        fileFor(model).delete()
        File(dir, model.fileName + ".part").delete()
    }
}
