package com.aios.phoneai

import android.content.Context
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.SamplerConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/**
 * غلاف LiteRT-LM: يحاول GPU أولًا ثم CPU، ويبث الردود عبر Flow.
 * واجهة المحادثة الرسمية: engine.createConversation(...).sendMessageAsync(text)
 */
class LiteEngine(private val context: Context) {
    private var engine: Engine? = null
    private var conversation: Conversation? = null
    var backendUsed: String = ""
        private set
    var loadedModelName: String? = null
        private set

    fun isLoaded(): Boolean = engine != null

    private fun newConversationConfig(): ConversationConfig = ConversationConfig(
        systemInstruction = Contents.of(
            "أنت مساعد عربي موجز ودقيق يعمل على الهاتف. أجب بالعربية الفصحى المبسطة إلا إذا طلب المستخدم غير ذلك. " +
                "كن صريحًا عند عدم المعرفة ولا تخترع أرقامًا أو مصادر."
        ),
        samplerConfig = SamplerConfig(topK = 40, topP = 0.95, temperature = 0.7),
    )

    suspend fun load(modelFile: File): String = withContext(Dispatchers.IO) {
        close()
        val attempts: List<Pair<String, Backend>> = listOf(
            "GPU" to Backend.GPU(),
            "CPU" to Backend.CPU(),
        )
        var lastError: Throwable? = null
        for ((label, backend) in attempts) {
            try {
                val config = EngineConfig(
                    modelPath = modelFile.absolutePath,
                    backend = backend,
                    cacheDir = context.cacheDir.absolutePath,
                )
                val eng = Engine(config)
                eng.initialize()
                engine = eng
                conversation = eng.createConversation(newConversationConfig())
                backendUsed = label
                loadedModelName = modelFile.name
                return@withContext label
            } catch (e: Throwable) {
                lastError = e
                try { engine?.close() } catch (_: Throwable) { }
                engine = null
                conversation = null
            }
        }
        throw lastError ?: IllegalStateException("فشل تحميل النموذج على الجهاز")
    }

    suspend fun send(text: String, onDelta: (String) -> Unit): String = withContext(Dispatchers.IO) {
        val conv = conversation ?: throw IllegalStateException("النموذج غير محمّل بعد")
        val sb = StringBuilder()
        conv.sendMessageAsync(text).collect { message ->
            // LiteRT-LM Message لا تملك خاصية text؛ نص الرسالة هو toString() (= contents)
            val piece = message.toString()
            val current = sb.toString()
            if (piece.startsWith(current)) {
                sb.setLength(0)
                sb.append(piece)
            } else {
                sb.append(piece)
            }
            onDelta(sb.toString())
        }
        sb.toString()
    }

    fun newConversation() {
        val eng = engine ?: return
        try { conversation?.close() } catch (_: Throwable) { }
        conversation = eng.createConversation(newConversationConfig())
    }

    fun close() {
        try { conversation?.close() } catch (_: Throwable) { }
        try { engine?.close() } catch (_: Throwable) { }
        conversation = null
        engine = null
        loadedModelName = null
        backendUsed = ""
    }
}
