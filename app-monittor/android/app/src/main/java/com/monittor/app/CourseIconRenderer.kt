package com.monittor.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import androidx.core.content.ContextCompat
import androidx.core.graphics.drawable.DrawableCompat
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.roundToInt

object CourseIconRenderer {
    @Volatile
    private var cachedAppLargeIcon: Bitmap? = null
    private val courseIconCache = ConcurrentHashMap<String, Bitmap>()

    fun resolveCourseIconRes(iconKey: String?): Int = when (iconKey) {
        "cpu" -> R.drawable.ic_course_cpu
        "code-2" -> R.drawable.ic_course_code_2
        "flask-conical" -> R.drawable.ic_course_flask_conical
        "calculator" -> R.drawable.ic_course_calculator
        "atom" -> R.drawable.ic_course_atom
        "database" -> R.drawable.ic_course_database
        "circuit-board" -> R.drawable.ic_course_circuit_board
        "globe" -> R.drawable.ic_course_globe
        "pen-tool" -> R.drawable.ic_course_pen_tool
        "layers" -> R.drawable.ic_course_layers
        "terminal" -> R.drawable.ic_course_terminal
        else -> R.drawable.ic_course_book_open
    }

    fun loadAppLargeIcon(context: Context): Bitmap? {
        cachedAppLargeIcon?.let { if (!it.isRecycled) return it }
        val drawable = ContextCompat.getDrawable(context, R.mipmap.ic_launcher) ?: return null
        val size = context.resources
            .getDimensionPixelSize(android.R.dimen.notification_large_icon_width)
            .coerceAtLeast(96)
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val clip = Path().apply {
            addCircle(size / 2f, size / 2f, size / 2f, Path.Direction.CW)
        }
        canvas.clipPath(clip)
        drawable.setBounds(0, 0, size, size)
        drawable.draw(canvas)
        cachedAppLargeIcon = bitmap
        return bitmap
    }

    fun renderCourseBadge(
        context: Context,
        courseIcon: String?,
        courseColor: String?,
        sizePx: Int? = null
    ): Bitmap? {
        if (courseIcon.isNullOrBlank() && courseColor.isNullOrBlank()) {
            return loadAppLargeIcon(context)
        }
        val iconRes = resolveCourseIconRes(courseIcon)
        val fallbackBg = ContextCompat.getColor(context, R.color.colorPrimary)
        val bgColor = courseColor
            ?.trim()
            ?.takeIf { it.isNotEmpty() }
            ?.let { runCatching { Color.parseColor(it) }.getOrNull() }
            ?: fallbackBg
        val size = (sizePx
            ?: context.resources
                .getDimensionPixelSize(android.R.dimen.notification_large_icon_width))
            .coerceAtLeast(72)
        val cacheKey = "$iconRes|$bgColor|$size"
        courseIconCache[cacheKey]?.let { if (!it.isRecycled) return it }

        val drawable = ContextCompat.getDrawable(context, iconRes)?.mutate()
            ?: return loadAppLargeIcon(context)
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)

        val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = bgColor }
        val radius = size / 2f
        canvas.drawCircle(radius, radius, radius, bgPaint)

        val luminance = (0.299 * Color.red(bgColor) +
            0.587 * Color.green(bgColor) +
            0.114 * Color.blue(bgColor)) / 255.0
        val fgColor = if (luminance > 0.55) 0xFF111827.toInt() else Color.WHITE
        DrawableCompat.setTint(drawable, fgColor)

        val iconSize = (size * 0.54f).roundToInt()
        val inset = (size - iconSize) / 2
        drawable.setBounds(inset, inset, inset + iconSize, inset + iconSize)
        drawable.draw(canvas)

        courseIconCache[cacheKey] = bitmap
        return bitmap
    }
}
