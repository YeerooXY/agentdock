package com.yeeroo.agentdock.mobile

import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private var media: DockMedia? = null
    private var dictation: DockDictation? = null
    private var notificationPermission: MethodChannel.Result? = null
    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        if (requestCode == 7411) {
            notificationPermission?.success(grantResults.isNotEmpty() && grantResults[0] == android.content.pm.PackageManager.PERMISSION_GRANTED)
            notificationPermission = null
        } else if (media?.permissionResult(requestCode) != true) super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    }
    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        if (savedInstanceState == null) BackgroundConnection.remember(intent)
        super.onCreate(savedInstanceState)
    }
    override fun onNewIntent(intent: android.content.Intent) { super.onNewIntent(intent); BackgroundConnection.remember(intent) }
    override fun onStart() { super.onStart(); media?.start() }
    override fun onStop() { media?.stop(); super.onStop() }
    override fun onDestroy() { dictation?.cancel(); super.onDestroy() }
    @Deprecated("Android activity result compatibility")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: android.content.Intent?) {
        if (media?.result(requestCode, resultCode, data) != true && dictation?.result(requestCode, resultCode, data) != true) super.onActivityResult(requestCode, resultCode, data)
    }
    override fun provideFlutterEngine(context: android.content.Context): FlutterEngine =
        (application as DockApplication).dockEngine
    override fun shouldDestroyEngineWithHost(): Boolean = false
    override fun configureFlutterEngine(engine: FlutterEngine) {
        super.configureFlutterEngine(engine)
        media = DockMedia(this, MethodChannel(engine.dartExecutor.binaryMessenger, "agentdock/media")).also { it.listen() }
        dictation = DockDictation(this, MethodChannel(engine.dartExecutor.binaryMessenger, "agentdock/dictation"))
        MethodChannel(engine.dartExecutor.binaryMessenger, "agentdock/permissions").setMethodCallHandler { call, result ->
            if (call.method != "notifications") result.notImplemented()
            else if (android.os.Build.VERSION.SDK_INT < 33 || checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED) result.success(true)
            else if (notificationPermission != null) result.error("pending", "Finish the notification permission request.", null)
            else {
                notificationPermission = result
                requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 7411)
            }
        }
        val updates = DockUpdates(this)
        MethodChannel(engine.dartExecutor.binaryMessenger, "agentdock/updates").setMethodCallHandler(updates::handle)
        val documents = DockDocuments(this)
        MethodChannel(engine.dartExecutor.binaryMessenger, "agentdock/documents").setMethodCallHandler(documents::handle)
    }
}
