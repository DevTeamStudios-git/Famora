package com.famora.mobile

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.pdf.PdfDocument
import android.net.Uri
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ChatFilesTest {
  private val context = InstrumentationRegistry.getInstrumentation().targetContext
  private fun describe(name: String, mime: String, write: (File) -> Unit): ChatFiles.Description {
    val file = File(context.cacheDir, name).also(write)
    try { return ChatFiles.describe(context, Uri.fromFile(file), mime) } finally { file.delete() }
  }

  @Test fun aPdfShowsItsPagesAndFirstPage() {
    val found = describe("letter.pdf", "application/pdf") { file ->
      val document = PdfDocument()
      repeat(3) { document.finishPage(document.startPage(PdfDocument.PageInfo.Builder(595, 842, it + 1).create())) }
      file.outputStream().use(document::writeTo)
      document.close()
    }
    assertEquals(3, found.pages)
    val poster = BitmapFactory.decodeFile(found.poster!!.path)
    assertEquals(640, poster.height)
    assertTrue(poster.width in 450..455)
  }

  @Test fun aPictureTellsItsSize() {
    val found = describe("photo.png", "image/png") { file ->
      file.outputStream().use { Bitmap.createBitmap(30, 20, Bitmap.Config.ARGB_8888).compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
    assertEquals(30, found.width)
    assertEquals(20, found.height)
    assertNull(found.poster)
  }

  @Test fun aSoundTellsItsLength() {
    val found = describe("sound.wav", "audio/wav") { file ->
      val samples = 8000 * 2 // two seconds
      val header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
        .put("RIFF".toByteArray()).putInt(36 + samples).put("WAVEfmt ".toByteArray()).putInt(16)
        .putShort(1).putShort(1).putInt(8000).putInt(8000).putShort(1).putShort(8)
        .put("data".toByteArray()).putInt(samples)
      file.writeBytes(header.array() + ByteArray(samples) { 127 })
    }
    assertEquals(2000.0, found.durationMs!!.toDouble(), 50.0)
  }

  @Test fun aTextShowsItsFirstLines() {
    val lines = (1..5000).map { "Ligne $it é" }
    val found = describe("list.md", "text/markdown") { it.writeText(lines.joinToString("\n")) }
    assertEquals(lines.take(8).joinToString("\n"), found.excerpt)
  }

  @Test fun aBrokenFileIsRefused() {
    assertThrows(Exception::class.java) { describe("broken.pdf", "application/pdf") { it.writeText("not a pdf") } }
    assertThrows(Exception::class.java) { describe("broken.mp4", "video/mp4") { it.writeText("not a video") } }
  }
}
