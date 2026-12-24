package com.famora.mobile

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.media.ExifInterface
import android.media.MediaMetadataRetriever
import android.net.Uri
import java.io.File
import kotlin.math.max
import kotlin.math.roundToInt

/** Looks into a file before it is sent: how long, how big, what it looks like. */
object ChatFiles {
  data class Description(
    val durationMs: Long? = null,
    val width: Int? = null,
    val height: Int? = null,
    val pages: Int? = null,
    val excerpt: String? = null,
    val poster: File? = null,
  )

  /** The same limit as POSTER_MAX_SIDE in src/lib/chat/files.ts. */
  private const val POSTER_SIDE = 640
  private const val EXCERPT_BYTES = 4096
  private const val EXCERPT_LINES = 8

  fun describe(context: Context, uri: Uri, mime: String): Description = when {
    mime.startsWith("image/") -> image(context, uri)
    mime.startsWith("video/") || mime.startsWith("audio/") -> media(context, uri, mime.startsWith("video/"))
    mime == "application/pdf" -> pdf(context, uri)
    mime.startsWith("text/") -> text(context, uri)
    else -> Description()
  }

  private fun image(context: Context, uri: Uri): Description {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return Description()
    // Photos are often stored lying on their side, with a note to turn them.
    val turned = try {
      context.contentResolver.openInputStream(uri)?.use {
        ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1) in 5..8
      } ?: false
    } catch (_: Exception) { false }
    return if (turned) Description(width = bounds.outHeight, height = bounds.outWidth)
      else Description(width = bounds.outWidth, height = bounds.outHeight)
  }

  private fun media(context: Context, uri: Uri, video: Boolean): Description {
    val reader = MediaMetadataRetriever()
    try {
      reader.setDataSource(context, uri)
      fun number(key: Int) = reader.extractMetadata(key)?.toLongOrNull()?.takeIf { it > 0 }
      val duration = number(MediaMetadataRetriever.METADATA_KEY_DURATION)
      if (!video) return Description(durationMs = duration)
      val width = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toInt()
      val height = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toInt()
      val turned = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION).let { it == 90L || it == 270L }
      // The very first frame is often black.
      val frame = try { reader.getFrameAtTime(minOf(1_000_000L, (duration ?: 0) * 100)) } catch (_: Exception) { null }
      return Description(
        durationMs = duration,
        width = if (turned) height else width,
        height = if (turned) width else height,
        poster = frame?.let { save(context, it) },
      )
    } finally {
      reader.release()
    }
  }

  private fun pdf(context: Context, uri: Uri): Description {
    val descriptor = context.contentResolver.openFileDescriptor(uri, "r") ?: return Description()
    // Closing the renderer closes the file too. It refuses a locked or broken PDF.
    val renderer = try { PdfRenderer(descriptor) } catch (error: Exception) { descriptor.close(); throw error }
    renderer.use {
      if (it.pageCount == 0) return Description()
      val poster = try {
        it.openPage(0).use { page ->
          val scale = POSTER_SIDE.toFloat() / max(page.width, page.height)
          val picture = Bitmap.createBitmap(
            max(1, (page.width * scale).roundToInt()), max(1, (page.height * scale).roundToInt()), Bitmap.Config.ARGB_8888)
          picture.eraseColor(Color.WHITE)
          page.render(picture, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
          save(context, picture)
        }
      } catch (_: Exception) { null }
      return Description(pages = it.pageCount, poster = poster)
    }
  }

  private fun text(context: Context, uri: Uri): Description {
    val buffer = ByteArray(EXCERPT_BYTES)
    var filled = 0
    context.contentResolver.openInputStream(uri)?.use {
      while (filled < buffer.size) {
        val count = it.read(buffer, filled, buffer.size - filled)
        if (count < 0) break
        filled += count
      }
    }
    // The read can stop inside a letter: go back to the end of a line.
    val end = if (filled < buffer.size) filled else (filled - 1 downTo 1).firstOrNull { buffer[it] == '\n'.code.toByte() } ?: filled
    return Description(excerpt = SharedFiles.decodeText(buffer.copyOf(end)).lineSequence().take(EXCERPT_LINES).joinToString("\n").trimEnd())
  }

  private fun save(context: Context, picture: Bitmap): File {
    val scale = POSTER_SIDE.toFloat() / max(picture.width, picture.height)
    val small = if (scale >= 1) picture else Bitmap.createScaledBitmap(
      picture, max(1, (picture.width * scale).roundToInt()), max(1, (picture.height * scale).roundToInt()), true)
    return SharedFiles.newFile(context, "poster.jpg").also { file ->
      file.outputStream().use { small.compress(Bitmap.CompressFormat.JPEG, 82, it) }
    }
  }
}
