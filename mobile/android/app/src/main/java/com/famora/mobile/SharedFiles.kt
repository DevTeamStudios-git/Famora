package com.famora.mobile

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import androidx.core.content.FileProvider
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.Charset
import java.util.UUID

/** Files of the Shared section and of messages. Everything it keeps is in the app's private cache, for a day at most. */
object SharedFiles {
  class TooLarge : Exception()
  data class Picked(val name: String, val size: Long, val file: File?)

  private const val DAY = 24 * 60 * 60 * 1000L
  private fun folder(context: Context) = File(context.cacheDir, "shared")

  /** A name that is safe as the last part of a path, in any alphabet. */
  fun safeName(name: String): String =
    name.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_").trimStart('.').takeLast(120).ifBlank { "file" }

  internal fun newFile(context: Context, name: String): File =
    File(folder(context), UUID.randomUUID().toString()).apply { mkdirs() }.let { File(it, safeName(name)) }

  fun removeOld(context: Context, now: Long = System.currentTimeMillis()) {
    folder(context).listFiles()?.filter { now - it.lastModified() > DAY }?.forEach { it.deleteRecursively() }
  }

  private fun copy(input: InputStream, output: OutputStream, limit: Long) {
    val buffer = ByteArray(16 * 1024)
    var total = 0L
    while (true) {
      val count = input.read(buffer)
      if (count < 0) break
      total += count
      if (total > limit) throw TooLarge()
      output.write(buffer, 0, count)
    }
  }

  /** Copies a chosen document: the right to read it can end with the picker. No file when it is over the limit. */
  fun keep(context: Context, uri: Uri, limit: Long): Picked {
    var name = "file"
    var size = 0L
    context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
      if (cursor.moveToFirst()) {
        cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 }?.let { name = cursor.getString(it) ?: name }
        cursor.getColumnIndex(OpenableColumns.SIZE).takeIf { it >= 0 && !cursor.isNull(it) }?.let { size = cursor.getLong(it) }
      }
    }
    if (size > limit) return Picked(name, size, null)
    val target = newFile(context, name)
    try {
      val input = context.contentResolver.openInputStream(uri) ?: throw IllegalStateException("Could not open that file.")
      input.use { source -> target.outputStream().use { copy(source, it, limit) } }
    } catch (error: Exception) {
      target.parentFile?.deleteRecursively()
      if (error is TooLarge) return Picked(name, limit + 1, null)
      throw error
    }
    return Picked(name, target.length(), target)
  }

  private fun fetch(url: String, limit: Long, output: OutputStream) {
    require(Uri.parse(url).scheme == "https") { "Files require a secure HTTPS address." }
    val connection = URL(url).openConnection() as HttpURLConnection
    try {
      connection.connectTimeout = 15_000
      connection.readTimeout = 30_000
      connection.instanceFollowRedirects = false
      check(connection.responseCode == 200) { "Status ${connection.responseCode}" }
      connection.inputStream.use { copy(it, output, limit) }
    } finally {
      connection.disconnect()
    }
  }

  fun download(context: Context, url: String, name: String, limit: Long): File {
    val target = newFile(context, name)
    try {
      target.outputStream().use { fetch(url, limit, it) }
    } catch (error: Exception) {
      target.parentFile?.deleteRecursively()
      throw error
    }
    return target
  }

  fun readText(url: String, limit: Long): String =
    decodeText(ByteArrayOutputStream().also { fetch(url, limit, it) }.toByteArray())

  /** The same rules as the web's decodeSharedText. */
  fun decodeText(bytes: ByteArray): String {
    fun starts(vararg mark: Int) = bytes.size >= mark.size && mark.indices.all { bytes[it] == mark[it].toByte() }
    if (starts(0xFF, 0xFE)) return String(bytes, 2, bytes.size - 2, Charsets.UTF_16LE)
    if (starts(0xFE, 0xFF)) return String(bytes, 2, bytes.size - 2, Charsets.UTF_16BE)
    val from = if (starts(0xEF, 0xBB, 0xBF)) 3 else 0
    return try {
      // A new decoder refuses bad bytes instead of replacing them.
      Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes, from, bytes.size - from)).toString()
    } catch (_: CharacterCodingException) {
      String(bytes, Charset.forName("windows-1252"))
    }
  }

  /** Lets one other app read one file, for as long as it shows it. */
  fun viewIntent(context: Context, file: File, mime: String): Intent =
    Intent(Intent.ACTION_VIEW)
      .setDataAndType(FileProvider.getUriForFile(context, "${context.packageName}.sharedfiles", file), mime)
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
}
