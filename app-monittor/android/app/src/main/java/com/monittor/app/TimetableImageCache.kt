package com.monittor.app

import android.content.Context
import android.util.Base64
import java.io.File

data class CachedTimetableImage(
    val mimeType: String,
    val dataBase64: String
)

object TimetableImageCache {
    private const val DIR_NAME = "timetable_images"
    private val lock = Any()

    internal fun sanitizeKey(raw: String): String =
        raw.replace(Regex("[^a-zA-Z0-9-]"), "").take(80)

    internal fun extForMime(mimeType: String): String = when (mimeType.lowercase()) {
        "image/webp" -> "webp"
        "image/jpeg" -> "jpg"
        "image/png" -> "png"
        else -> "webp"
    }

    internal fun mimeForFileName(name: String): String = when (name.substringAfterLast('.', "").lowercase()) {
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        else -> "image/webp"
    }

    internal fun fileNameFor(semesterId: String, version: String, mimeType: String): String? {
        val safeSem = sanitizeKey(semesterId)
        val safeVersion = sanitizeKey(version)
        if (safeSem.isEmpty() || safeVersion.isEmpty()) return null
        return "${safeSem}_${safeVersion}.${extForMime(mimeType)}"
    }

    private fun cacheDir(context: Context): File =
        File(context.applicationContext.filesDir, DIR_NAME)

    fun get(context: Context, semesterId: String, version: String): CachedTimetableImage? {
        val safeSem = sanitizeKey(semesterId)
        val safeVersion = sanitizeKey(version)
        if (safeSem.isEmpty() || safeVersion.isEmpty()) return null
        val prefix = "${safeSem}_${safeVersion}."
        synchronized(lock) {
            val dir = cacheDir(context)
            if (!dir.exists()) return null
            val match = dir.listFiles()?.firstOrNull { it.isFile && it.name.startsWith(prefix) }
                ?: return null
            return runCatching {
                val bytes = match.readBytes()
                if (bytes.isEmpty()) return null
                CachedTimetableImage(
                    mimeType = mimeForFileName(match.name),
                    dataBase64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
                )
            }.getOrNull()
        }
    }

    fun save(
        context: Context,
        semesterId: String,
        version: String,
        mimeType: String,
        dataBase64: String
    ): Boolean {
        val safeSem = sanitizeKey(semesterId)
        val fileName = fileNameFor(semesterId, version, mimeType) ?: return false
        val bytes = runCatching { Base64.decode(dataBase64, Base64.DEFAULT) }.getOrNull()
            ?: return false
        if (bytes.isEmpty()) return false

        synchronized(lock) {
            val dir = cacheDir(context)
            if (!dir.exists() && !dir.mkdirs()) return false
            val target = File(dir, fileName)
            val tmp = File(dir, "$fileName.tmp")
            return runCatching {
                tmp.writeBytes(bytes)
                if (target.exists()) target.delete()
                if (!tmp.renameTo(target)) {
                    target.writeBytes(bytes)
                    tmp.delete()
                }
                // Evict older cached versions for the same semester.
                val prefix = "${safeSem}_"
                dir.listFiles()?.forEach { file ->
                    if (file.isFile && file.name.startsWith(prefix) && file.name != fileName) {
                        file.delete()
                    }
                }
                true
            }.getOrElse {
                tmp.delete()
                false
            }
        }
    }

    fun delete(context: Context, semesterId: String) {
        val safeSem = sanitizeKey(semesterId)
        if (safeSem.isEmpty()) return
        val prefix = "${safeSem}_"
        synchronized(lock) {
            val dir = cacheDir(context)
            if (!dir.exists()) return
            dir.listFiles()?.forEach { file ->
                if (file.isFile && file.name.startsWith(prefix)) {
                    file.delete()
                }
            }
        }
    }

    fun clearAll(context: Context) {
        synchronized(lock) {
            val dir = cacheDir(context)
            if (!dir.exists()) return
            dir.listFiles()?.forEach { it.delete() }
        }
    }
}
