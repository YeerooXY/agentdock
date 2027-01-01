package com.yeeroo.agentdock.mobile

import android.Manifest
import android.app.*
import android.content.*
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.provider.Settings
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

/** Keeps the same Dart connection alive; never opens a second authenticated
 * socket or copies pairing credentials into native preferences. */
class DockConnectionService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == "stop") {
            stopSelf()
            return START_NOT_STICKY
        }
        val notification = BackgroundConnection.ongoing(this)
        if (Build.VERSION.SDK_INT >= 29)
            startForeground(7100, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
        else startForeground(7100, notification)
        BackgroundConnection.running = true
        return START_NOT_STICKY
    }
    override fun onDestroy() {
        BackgroundConnection.running = false
        BackgroundConnection.channel?.invokeMethod("stopped", null)
        super.onDestroy()
    }
}

object BackgroundConnection {
    var running = false
    var label = "Dock connection"
    var channel: MethodChannel? = null
    // The console whose notification was tapped, until the app asks for it. An empty one stands for all of them.
    private var opened: Map<String, String>? = null
    fun remember(intent: Intent?) {
        // Android hands over the same intent again when Paddock is opened from the recent apps.
        if (intent == null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        opened = mapOf("pc" to (intent.getStringExtra("pc") ?: return), "session" to (intent.getStringExtra("session") ?: return))
    }
    fun configure(context: Context, engine: FlutterEngine) {
        channel = MethodChannel(engine.dartExecutor.binaryMessenger, "agentdock/background").also { bridge ->
            bridge.setMethodCallHandler { call, result ->
                try {
                    when (call.method) {
                        "start" -> {
                            val manager = context.getSystemService(NotificationManager::class.java)
                            if (!manager.areNotificationsEnabled() ||
                                Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                                result.error("permission", "Allow Paddock notifications in Android settings, then try again.", null)
                            } else {
                                label = (call.argument<String>("name") ?: "Dock connection").take(100)
                                val intent = Intent(context, DockConnectionService::class.java)
                                if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
                                result.success(true)
                            }
                        }
                        "stop" -> { context.stopService(Intent(context, DockConnectionService::class.java)); result.success(null) }
                        "status" -> {
                            // Re-posting an unchanged ongoing notification brings it back after the user hides it.
                            val next = (call.argument<String>("name") ?: "Dock connection").take(100)
                            if (next != label) {
                                label = next
                                if (running) context.getSystemService(NotificationManager::class.java).notify(7100, ongoing(context))
                            }
                            result.success(null)
                        }
                        "clear" -> {
                            val manager = context.getSystemService(NotificationManager::class.java)
                            val only = call.argument<String>("key")?.hashCode()
                            val (gone, left) = manager.activeNotifications.filter { it.tag == "dock-ready" }.partition { only == null || it.id == only }
                            for (active in gone) manager.cancel(active.tag, active.id)
                            if (left.isEmpty()) manager.cancel("dock-ready-all", 0)
                            result.success(null)
                        }
                        "opened" -> { result.success(opened); opened = null }
                        "notify" -> {
                            if (running) {
                                val key = call.argument<String>("key") ?: ""
                                val title = (call.argument<String>("title") ?: "Paddock").take(140)
                                // What the agent reported; the generic line only when it said nothing.
                                val text = (call.argument<String>("text") ?: "").take(200).ifBlank { "Open Paddock to review." }
                                val manager = context.getSystemService(NotificationManager::class.java)
                                manager.notify("dock-ready", key.hashCode(), alert(context, launch(context, call.argument("pc"), call.argument("session")))
                                    .setContentTitle(title).setContentText(text).setStyle(Notification.BigTextStyle().bigText(text)).build())
                                // Android shows this entry in place of two or more alerts. Without it, Android makes one of its own that only opens the app.
                                manager.notify("dock-ready-all", 0, alert(context, launch(context, "", ""))
                                    .setContentTitle("Paddock").setContentText("Your consoles have news.").setGroupSummary(true).build())
                            }
                            result.success(null)
                        }
                        "settings" -> {
                            context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                android.net.Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                            result.success(null)
                        }
                        else -> result.notImplemented()
                    }
                } catch (_: Exception) {
                    result.error("background", "Android could not start the connection. Check notification and battery settings.", null)
                }
            }
        }
    }
    private fun alert(context: Context, open: PendingIntent): Notification.Builder {
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, "agent_dock_ready").setGroupAlertBehavior(Notification.GROUP_ALERT_CHILDREN) else Notification.Builder(context)
        return builder.setSmallIcon(R.drawable.ic_notification).setContentIntent(open).setAutoCancel(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setGroup("dock-ready")
    }
    /** Opens the app, and the console [session] of [pc] when the notification is about one. Both empty: the list of consoles. */
    private fun launch(context: Context, pc: String? = null, session: String? = null): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
        // Android tells two of these apart by their action, never by their extras.
        if (pc != null && session != null) intent.setAction("console $pc $session").putExtra("pc", pc).putExtra("session", session)
        return PendingIntent.getActivity(context, 7101, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
    fun ongoing(context: Context): Notification {
        val manager = context.getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26)
            manager.createNotificationChannel(NotificationChannel("dock_connection", "PC connection", NotificationManager.IMPORTANCE_LOW))
        val stop = PendingIntent.getService(context, 7102,
            Intent(context, DockConnectionService::class.java).setAction("stop"),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, "dock_connection") else Notification.Builder(context)
        return builder.setSmallIcon(R.drawable.ic_notification).setContentTitle("Paddock")
            .setContentText(label).setOngoing(true).setContentIntent(launch(context))
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .addAction(Notification.Action.Builder(null, "Stop alerts", stop).build()).build()
    }
}
