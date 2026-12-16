package com.monittor.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class ProbeAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val slotKey = intent.getStringExtra(EXTRA_SLOT_KEY) ?: return
        val mode = if (intent.action == ACTION_FINALIZE) {
            ClassProbeWorker.MODE_FINALIZE
        } else {
            ClassProbeWorker.MODE_PROBE
        }
        ClassProbeWorker.enqueue(context, mode, slotKey)
    }

    companion object {
        const val ACTION_PROBE = "com.monittor.app.ACTION_CLASS_PROBE"
        const val ACTION_FINALIZE = "com.monittor.app.ACTION_CLASS_FINALIZE"
        const val EXTRA_SLOT_KEY = "slot_key"
    }
}
