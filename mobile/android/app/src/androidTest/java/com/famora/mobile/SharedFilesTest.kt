package com.famora.mobile

import android.net.Uri
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class SharedFilesTest {
  private val context = InstrumentationRegistry.getInstrumentation().targetContext
  private fun bytes(vararg values: Int) = ByteArray(values.size) { values[it].toByte() }

  @Test fun textIsReadInEveryAcceptedEncoding() {
    assertEquals("Été ✓", SharedFiles.decodeText("Été ✓".toByteArray()))
    assertEquals("a", SharedFiles.decodeText(bytes(0xEF, 0xBB, 0xBF, 0x61)))
    assertEquals("é", SharedFiles.decodeText(bytes(0xFF, 0xFE, 0xE9, 0x00)))
    assertEquals("é", SharedFiles.decodeText(bytes(0xFE, 0xFF, 0x00, 0xE9)))
    // Not valid UTF-8, so it is read as an old Windows file.
    assertEquals("caf\u00e9 \u20ac", SharedFiles.decodeText(bytes(0x63, 0x61, 0x66, 0xE9, 0x20, 0x80)))
    assertEquals("", SharedFiles.decodeText(ByteArray(0)))
  }

  @Test fun namesCannotLeaveTheirFolder() {
    for (name in listOf("../../databases/x", "..", "a/b\\c", "", "\u0000")) {
      val safe = SharedFiles.safeName(name)
      assertTrue(safe, safe.isNotBlank() && !safe.contains('/') && !safe.contains('\\') && !safe.startsWith("."))
    }
    assertEquals("Été 2026.pdf", SharedFiles.safeName("Été 2026.pdf"))
  }

  @Test fun chosenFilesAreCopiedUpToTheLimit() {
    val source = File(context.cacheDir, "source.txt").apply { writeText("0123456789") }
    val kept = SharedFiles.keep(context, Uri.fromFile(source), 10)
    assertEquals("0123456789", kept.file!!.readText())
    assertNull(SharedFiles.keep(context, Uri.fromFile(source), 9).file)
    source.delete()
  }

  @Test fun anotherAppGetsOneReadableFileAndNothingElse() {
    val file = File(context.cacheDir, "shared/test/notes.pdf").apply { parentFile!!.mkdirs(); writeText("%PDF") }
    val intent = SharedFiles.viewIntent(context, file, "application/pdf")
    assertEquals("content", intent.data!!.scheme)
    assertEquals("%PDF", context.contentResolver.openInputStream(intent.data!!)!!.use { String(it.readBytes()) })
    val outside = File(context.cacheDir, "private.txt").apply { writeText("x") }
    assertThrows(IllegalArgumentException::class.java) { SharedFiles.viewIntent(context, outside, "text/plain") }
    outside.delete()
  }

  @Test fun oldFilesAreRemoved() {
    val file = File(context.cacheDir, "shared/old/a.txt").apply { parentFile!!.mkdirs(); writeText("x") }
    SharedFiles.removeOld(context)
    assertTrue(file.exists())
    SharedFiles.removeOld(context, System.currentTimeMillis() + 25 * 60 * 60 * 1000L)
    assertFalse(file.exists())
  }

  @Test fun onlySecureAddressesAreRead() {
    assertThrows(IllegalArgumentException::class.java) { SharedFiles.readText("http://example.com/a.txt", 10) }
    assertThrows(IllegalArgumentException::class.java) { SharedFiles.readText("file:///etc/hosts", 10) }
  }
}
