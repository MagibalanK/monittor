package com.monittor.app

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

object NotificationHelper {
    private const val CHANNEL_ID = "monittor_auto_attendance"
    private const val CHANNEL_NAME = "Auto Attendance"

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            CHANNEL_NAME,
            NotificationManager.IMPORTANCE_DEFAULT
        ).apply {
            description = "Updates when Monittor marks attendance automatically by location."
        }
        manager.createNotificationChannel(channel)
    }

    private fun canNotify(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.POST_NOTIFICATIONS
                ) != PackageManager.PERMISSION_GRANTED
            ) {
                return false
            }
        }
        return NotificationManagerCompat.from(context).areNotificationsEnabled()
    }

    private fun buildBaseNotification(
        context: Context,
        notifId: Int,
        title: String,
        body: String,
        courseIcon: String? = null,
        courseColor: String? = null
    ): NotificationCompat.Builder {
        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(MainActivity.EXTRA_NAV_TAB, MainActivity.NAV_TAB_TIMETABLE)
        }
        val openPending = PendingIntent.getActivity(
            context,
            notifId,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_monittor)
            .setColor(ContextCompat.getColor(context, R.color.colorPrimary))
            .setLargeIcon(CourseIconRenderer.renderCourseBadge(context, courseIcon, courseColor))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(openPending)
            .setAutoCancel(true)
    }

    private fun statusActionPendingIntent(
        context: Context,
        action: String,
        notifId: Int,
        requestCode: Int,
        scheduleId: String,
        date: String
    ): PendingIntent {
        val intent = Intent(context, NotificationActionReceiver::class.java).apply {
            this.action = action
            putExtra(NotificationActionReceiver.EXTRA_NOTIFICATION_ID, notifId)
            putExtra(NotificationActionReceiver.EXTRA_SCHEDULE_ID, scheduleId)
            putExtra(NotificationActionReceiver.EXTRA_DATE, date)
        }
        return PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    fun showAutoMarkedNotification(
        context: Context,
        scheduleId: String,
        date: String,
        courseName: String,
        status: String,
        zoneName: String?,
        activityJson: String,
        courseIcon: String? = null,
        courseColor: String? = null
    ) {
        if (!canNotify(context)) return
        ensureChannel(context)

        val notifId = ("$scheduleId|$date").hashCode()
        val isPresent = status == "ATTENDED"
        val title = if (isPresent) {
            "Marked $courseName Present"
        } else {
            "Marked $courseName Absent"
        }
        val body = if (isPresent) {
            if (!zoneName.isNullOrBlank()) "Detected inside $zoneName." else "Detected inside class location."
        } else {
            "Not detected inside class location during session."
        }

        val builder = buildBaseNotification(
            context = context,
            notifId = notifId,
            title = title,
            body = body,
            courseIcon = courseIcon,
            courseColor = courseColor
        )

        if (activityJson.isNotBlank()) {
            val undoIntent = Intent(context, NotificationActionReceiver::class.java).apply {
                action = NotificationActionReceiver.ACTION_UNDO
                putExtra(NotificationActionReceiver.EXTRA_NOTIFICATION_ID, notifId)
                putExtra(NotificationActionReceiver.EXTRA_ACTIVITY_JSON, activityJson)
                putExtra(NotificationActionReceiver.EXTRA_SCHEDULE_ID, scheduleId)
                putExtra(NotificationActionReceiver.EXTRA_DATE, date)
            }
            val undoPending = PendingIntent.getBroadcast(
                context,
                notifId * 31 + 1,
                undoIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            builder.addAction(0, "Undo", undoPending)
        }

        if (isPresent) {
            builder.addAction(
                0,
                "Mark Absent",
                statusActionPendingIntent(
                    context = context,
                    action = NotificationActionReceiver.ACTION_MARK_ABSENT,
                    notifId = notifId,
                    requestCode = notifId * 31 + 2,
                    scheduleId = scheduleId,
                    date = date
                )
            )
        } else {
            builder.addAction(
                0,
                "Mark Present",
                statusActionPendingIntent(
                    context = context,
                    action = NotificationActionReceiver.ACTION_MARK_PRESENT,
                    notifId = notifId,
                    requestCode = notifId * 31 + 2,
                    scheduleId = scheduleId,
                    date = date
                )
            )
        }

        NotificationManagerCompat.from(context).notify(notifId, builder.build())
    }

    fun showUnverifiedNotification(
        context: Context,
        scheduleId: String,
        date: String,
        courseName: String,
        courseIcon: String? = null,
        courseColor: String? = null
    ) {
        if (!canNotify(context)) return
        ensureChannel(context)

        val notifId = ("unverified|$scheduleId|$date").hashCode()
        val builder = buildBaseNotification(
            context = context,
            notifId = notifId,
            title = "Could not verify location for $courseName",
            body = "No reliable GPS/network fix was available during class. Tap to mark manually.",
            courseIcon = courseIcon,
            courseColor = courseColor
        )
            .addAction(
                0,
                "Mark Present",
                statusActionPendingIntent(
                    context = context,
                    action = NotificationActionReceiver.ACTION_MARK_PRESENT,
                    notifId = notifId,
                    requestCode = notifId * 31 + 1,
                    scheduleId = scheduleId,
                    date = date
                )
            )
            .addAction(
                0,
                "Mark Absent",
                statusActionPendingIntent(
                    context = context,
                    action = NotificationActionReceiver.ACTION_MARK_ABSENT,
                    notifId = notifId,
                    requestCode = notifId * 31 + 2,
                    scheduleId = scheduleId,
                    date = date
                )
            )

        NotificationManagerCompat.from(context).notify(notifId, builder.build())
    }
}
