package com.yeeroo.agentdock.mobile

import android.Manifest
import android.app.Activity
import android.content.ContentUris
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.util.Size
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.os.Build
import android.provider.MediaStore
import io.flutter.plugin.common.MethodChannel
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream

class DockMedia(private val activity: MainActivity, private val channel: MethodChannel) {
    companion object { const val MAX_IMAGES = 10 }
    private var pending: MethodChannel.Result? = null
    private var permission: MethodChannel.Result? = null
    private val readPermissions = when {
        Build.VERSION.SDK_INT >= 34 -> arrayOf(Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)
        Build.VERSION.SDK_INT >= 33 -> arrayOf(Manifest.permission.READ_MEDIA_IMAGES)
        else -> arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
    }
    // Full or user-selected photo access both allow reading accessible images.
    private fun canRead() = readPermissions.any { activity.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }
    private var captureCallback: Activity.ScreenCaptureCallback? = null
    fun listen() {
        channel.setMethodCallHandler { call, result ->
            when (call.method) {
                "pickMany" -> {
                    if (pending != null) { result.error("busy", "Finish choosing the current image.", null); return@setMethodCallHandler }
                    pending = result
                    val many = call.argument<Boolean>("one") != true
                    try {
                        val intent = if (Build.VERSION.SDK_INT >= 33) Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*")
                            .apply { if (many) putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, minOf(MAX_IMAGES, MediaStore.getPickImagesMaxLimit())) }
                            else Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, many)
                        activity.startActivityForResult(intent, 7411)
                    } catch (_: Exception) { pending = null; result.error("picker", "No image picker is available.", null) }
                }
                "imageUri" -> {
                    // Only URIs returned by this activity's picker carry a read grant.
                    val uri = call.argument<String>("uri")?.let(Uri::parse)
                    if (uri == null || uri.scheme != "content") { result.error("image", "The image is no longer available.", null); return@setMethodCallHandler }
                    deliver(uri, result)
                }
                "cropImage" -> {
                    val uri = call.argument<String>("uri")?.let(Uri::parse)
                    if (uri == null || uri.scheme != "content") { result.error("image", "The image is no longer available.", null); return@setMethodCallHandler }
                    crop(uri, call.argument<Int>("width") ?: 0, call.argument<Int>("height") ?: 0, (call.argument<Double>("x") ?: .5).coerceIn(.0, 1.0),
                        (call.argument<Double>("y") ?: .5).coerceIn(.0, 1.0), call.argument<Boolean>("picture") == true, result)
                }
                "latest" -> {
                    if (!canRead()) { result.success(mapOf("permission" to false)); return@setMethodCallHandler }
                    Thread {
                        val found = try { latestImage() } catch (_: Exception) { null }
                        activity.runOnUiThread { result.success(found ?: mapOf("permission" to true)) }
                    }.start()
                }
                "recentImage" -> {
                    val id = call.argument<Number>("id")?.toLong()
                    if (id == null || !canRead()) { result.error("image", "The image is no longer available.", null); return@setMethodCallHandler }
                    deliver(ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id), result)
                }
                "allowRecent" -> {
                    if (canRead()) { result.success(true); return@setMethodCallHandler }
                    if (permission != null) { result.error("pending", "Finish the photo permission request.", null); return@setMethodCallHandler }
                    permission = result
                    activity.requestPermissions(readPermissions, 7412)
                }
                else -> result.notImplemented()
            }
        }
    }
    fun start() {
        if (Build.VERSION.SDK_INT >= 34 && captureCallback == null) {
            captureCallback = Activity.ScreenCaptureCallback { channel.invokeMethod("screenshot", null) }
            activity.registerScreenCaptureCallback(activity.mainExecutor, captureCallback!!)
        }
    }
    fun stop() {
        if (Build.VERSION.SDK_INT >= 34) captureCallback?.let { activity.unregisterScreenCaptureCallback(it) }
        captureCallback = null
    }
    fun result(request: Int, code: Int, data: Intent?): Boolean {
        if (request != 7411) return false
        val reply = pending ?: return true
        pending = null
        val clip = data?.clipData
        val uris = if (clip != null) (0 until clip.itemCount).map { clip.getItemAt(it).uri } else listOfNotNull(data?.data)
        reply.success(if (code == Activity.RESULT_OK) uris.take(MAX_IMAGES).map { it.toString() } else emptyList<String>())
        return true
    }
    fun permissionResult(request: Int): Boolean {
        if (request != 7412) return false
        permission?.success(canRead())
        permission = null
        return true
    }
    // Newest accessible phone image, regardless of folder or age.
    private fun latestImage(): Map<String, Any>? {
        val columns = arrayOf(MediaStore.Images.Media._ID, MediaStore.Images.Media.DATE_ADDED)
        activity.contentResolver.query(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI, columns, null, null,
            "${MediaStore.Images.Media.DATE_ADDED} DESC, ${MediaStore.Images.Media._ID} DESC",
        )?.use { cursor ->
            if (cursor.moveToFirst()) {
                val id = cursor.getLong(0)
                val found = mutableMapOf<String, Any>("permission" to true, "id" to id, "at" to cursor.getLong(1) * 1000)
                if (Build.VERSION.SDK_INT >= 29) try {
                    val thumb = activity.contentResolver.loadThumbnail(ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id), Size(160, 160), null)
                    val output = ByteArrayOutputStream()
                    try { thumb.compress(Bitmap.CompressFormat.PNG, 100, output) } finally { thumb.recycle() }
                    found["thumbnail"] = output.toByteArray()
                } catch (_: Exception) { /* Use the image icon without a preview. */ }
                return found
            }
        }
        return null
    }
    private fun decode(uri: Uri, longest: Int): Bitmap {
        val bytes = activity.contentResolver.openInputStream(uri)!!.use { input ->
            val buffer = ByteArrayOutputStream()
            val chunk = ByteArray(8192)
            while (true) {
                val count = input.read(chunk)
                if (count < 0) break
                if (buffer.size() + count > 16 * 1024 * 1024) error("large")
                buffer.write(chunk, 0, count)
            }
            buffer.toByteArray()
        }
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0 || bounds.outWidth.toLong() * bounds.outHeight > 100_000_000) error("image")
        var sample = 1
        while (bounds.outWidth / sample > longest || bounds.outHeight / sample > longest) sample *= 2
        val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample }) ?: error("image")
        // Cameras save an upright photo on its side with a note to turn it.
        val turn = try {
            when (ExifInterface(ByteArrayInputStream(bytes)).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                ExifInterface.ORIENTATION_ROTATE_90 -> 90f
                ExifInterface.ORIENTATION_ROTATE_180 -> 180f
                ExifInterface.ORIENTATION_ROTATE_270 -> 270f
                else -> 0f
            }
        } catch (_: Exception) { 0f }
        if (turn == 0f) return bitmap
        val turned = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, Matrix().apply { postRotate(turn) }, true)
        bitmap.recycle()
        return turned
    }
    private fun deliver(uri: Uri, reply: MethodChannel.Result) = answer(reply, "Choose a smaller image (up to 4 MB after resizing).") {
        val bitmap = decode(uri, 2560)
        // Re-encode the user-selected image: no EXIF/location metadata,
        // executable formats or unbounded full-resolution allocation.
        val output = ByteArrayOutputStream()
        try { bitmap.compress(Bitmap.CompressFormat.PNG, 100, output) } finally { bitmap.recycle() }
        if (output.size() > 4 * 1024 * 1024) error("large")
        output.toByteArray()
    }
    // The part of an image at x and y (0 to 1), cut to the given size. Without a size, a small copy to choose the part from.
    private fun crop(uri: Uri, width: Int, height: Int, x: Double, y: Double, picture: Boolean, reply: MethodChannel.Result) = answer(reply, "This image could not be opened. Choose another one.") {
        val source = decode(uri, 2560)
        val output = ByteArrayOutputStream()
        try {
            val whole = width <= 0 || height <= 0
            val scale = if (whole) minOf(1.0, 1080.0 / maxOf(source.width, source.height)) else maxOf(width.toDouble() / source.width, height.toDouble() / source.height)
            val w = if (whole) source.width else (width / scale).toInt().coerceIn(1, source.width)
            val h = if (whole) source.height else (height / scale).toInt().coerceIn(1, source.height)
            val part = Bitmap.createBitmap(source, ((source.width - w) * x).toInt(), ((source.height - h) * y).toInt(), w, h)
            val sized = Bitmap.createScaledBitmap(part, if (whole) maxOf(1, (w * scale).toInt()) else width, if (whole) maxOf(1, (h * scale).toInt()) else height, true)
            // A picture may be a logo with a clear ground, which JPEG cannot keep.
            if (picture) sized.compress(Bitmap.CompressFormat.PNG, 100, output)
            else {
                var quality = 85
                do { output.reset(); sized.compress(Bitmap.CompressFormat.JPEG, quality, output); quality -= 10 } while (!whole && output.size() > 42_000 && quality > 10)
            }
            if (sized !== part) sized.recycle()
            if (part !== source) part.recycle()
        } finally { source.recycle() }
        output.toByteArray()
    }
    private fun answer(reply: MethodChannel.Result, problem: String, work: () -> ByteArray) {
        Thread {
            try {
                val bytes = work()
                activity.runOnUiThread { reply.success(bytes) }
            } catch (_: Exception) {
                activity.runOnUiThread { reply.error("image", problem, null) }
            }
        }.start()
    }
}
