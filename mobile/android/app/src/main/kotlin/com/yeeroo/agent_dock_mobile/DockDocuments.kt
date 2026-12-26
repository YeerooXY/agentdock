package com.yeeroo.agentdock.mobile

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import androidx.core.content.FileProvider
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.io.File

/** Documentation PDFs: Dart writes one into [folder]; this opens it in the phone's PDF app
 *  or offers it to the apps the person can share with. */
class DockDocuments(private val activity: Activity) {
    private val folder: File get() = File(activity.cacheDir, "documents").apply { mkdirs() }

    fun handle(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "folder" -> result.success(folder.absolutePath)
            "open", "share" -> {
                val file = File(call.argument<String>("path") ?: "").canonicalFile
                // Only PDFs this app wrote into its own documents folder.
                if (file.parentFile != folder.canonicalFile || !file.name.endsWith(".pdf") || !file.isFile) {
                    result.error("invalid", "The PDF is missing. Try again.", null)
                    return
                }
                val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.updates", file)
                val intent = if (call.method == "open") Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/pdf")
                    else Intent.createChooser(Intent(Intent.ACTION_SEND).setType("application/pdf").putExtra(Intent.EXTRA_STREAM, uri)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), null)
                try {
                    activity.startActivity(intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
                    result.success(true)
                } catch (_: ActivityNotFoundException) {
                    result.error("viewer", "No app on this phone opens PDF files. Share a copy with one that does, or read the parts here.", null)
                }
            }
            else -> result.notImplemented()
        }
    }
}
