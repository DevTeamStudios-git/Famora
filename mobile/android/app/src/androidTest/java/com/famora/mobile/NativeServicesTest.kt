package com.famora.mobile

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.ParcelFileDescriptor
import org.junit.Before
import org.junit.After
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import androidx.test.uiautomator.BySelector
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.UiScrollable
import androidx.test.uiautomator.UiSelector
import org.junit.Assert.*
import org.junit.Test
import org.junit.Assume.assumeTrue
import org.junit.runner.RunWith
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject
import android.util.Base64
import java.security.MessageDigest
import java.util.regex.Pattern

@RunWith(AndroidJUnit4::class)
class NativeServicesTest {
  private val instrumentation = InstrumentationRegistry.getInstrumentation()
  private val context = instrumentation.targetContext
  @After fun captureDeviceEvidence() {
    val device = UiDevice.getInstance(instrumentation)
    device.takeScreenshot(File(context.getExternalFilesDir(null), "native-last.png"))
    device.dumpWindowHierarchy(File(context.getExternalFilesDir(null), "native-hierarchy.xml"))
    device.unfreezeRotation()
  }
  private fun clickFresh(device: UiDevice, selector: BySelector) {
    val deadline = System.currentTimeMillis() + 15000
    while (System.currentTimeMillis() < deadline) {
      device.waitForIdle()
      try {
        val target = device.wait(Until.findObject(selector), 1000)
        if (target != null) { target.click(); return }
      } catch (_: StaleObjectException) {
        // React may replace accessibility nodes while its initial data resolves.
      }
    }
    fail("Native control did not become available: $selector")
  }

  @Before fun prepareTestDevice() {
    val device = UiDevice.getInstance(instrumentation)
    device.wakeUp()
    // The tests expect a phone held upright, whatever the emulator remembers.
    device.setOrientationNatural()
    device.pressHome()
    // Only the debuggable test APK declares LAN access, for its isolated backend.
    if (Build.VERSION.SDK_INT >= 37) {
      ParcelFileDescriptor.AutoCloseInputStream(instrumentation.uiAutomation.executeShellCommand("pm grant ${context.packageName} android.permission.ACCESS_LOCAL_NETWORK")).use { it.readBytes() }
    }
  }

  @Test fun pkceUsesRandomVerifierAndSha256Challenge() {
    try {
      val (verifier, challenge) = FamoraNativeModule.createPKCEPair(context)
      assertEquals(43, verifier.length)
      assertEquals(43, challenge.length)
      val expected = Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII)), Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
      assertEquals(expected, challenge)
      assertEquals(verifier, FamoraNativeModule.readSecure(context, "famora.pkce"))
      assertNotEquals("Sign-in attempts must not reuse their verifier", verifier, FamoraNativeModule.createPKCEPair(context).first)
    } finally { context.getSharedPreferences("famora.encrypted", Context.MODE_PRIVATE).edit().remove("famora.pkce").commit() }
  }

  @Test fun credentialsAreEncryptedWithFreshNonces() {
    val preferences = context.getSharedPreferences("famora.encrypted", Context.MODE_PRIVATE)
    val key = "instrumentation.secure-roundtrip"
    val plaintext = "test-token-${System.nanoTime()}"
    try {
      FamoraNativeModule.writeSecure(context, key, plaintext)
      val firstCiphertext = preferences.getString(key, null)
      assertEquals(plaintext, FamoraNativeModule.readSecure(context, key))
      assertFalse(firstCiphertext!!.contains(plaintext))
      FamoraNativeModule.writeSecure(context, key, plaintext)
      val secondCiphertext = preferences.getString(key, null)
      assertNotEquals("Each write must use a fresh GCM nonce", firstCiphertext, secondCiphertext)
      assertEquals(plaintext, FamoraNativeModule.readSecure(context, key))
      assertNull(FamoraNativeModule.readSecure(context, "$key-missing"))
    } finally { preferences.edit().remove(key).commit() }
  }

  @Test fun launchesStandaloneWithoutMetro() {
    val device = UiDevice.getInstance(instrumentation)
    context.startActivity(Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
    assertTrue("Famora should render its native sign-in screen", device.wait(Until.hasObject(By.textContains("Famora")), 45000))
    assertTrue("Connection startup must finish with a usable sign-in control", device.wait(Until.hasObject(By.text("Continue with Google")), 25000))
    val output = File(context.getExternalFilesDir(null), "native-launch.png")
    device.takeScreenshot(output)
    assertFalse("The standalone build must not show a Metro connection error", device.hasObject(By.textContains("Unable to load script")))
  }

  /** Fixture provisioned by the E2E runner; never compiled into the production app. */
  @Test fun authenticatedFixtureCanNavigateNativeWorkspace() {
    val fixture = File(context.filesDir, "native-session.json")
    assumeTrue("Authenticated test requires a disposable E2E session fixture", fixture.exists())
    val data = JSONObject(fixture.readText())
    FamoraNativeModule.writeSecure(context, data.getString("storageKey"), data.get("session").toString())
    FamoraNativeModule.writeSecure(context, "famora.apiBase", data.getString("apiBase"))
    val device = UiDevice.getInstance(instrumentation)
    context.startActivity(Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
    assertTrue("Signed-in workspace should open", device.wait(Until.hasObject(By.text("More")), 120000))
    clickFresh(device, By.res("tab-more"))
    assertTrue("Tasks should be available in the tools menu", device.wait(Until.hasObject(By.text("Tasks")), 10000))
    clickFresh(device, By.res("tool-tasks"))
    assertTrue("Task workspace should show its create control", device.wait(Until.hasObject(By.res("workspace-add")), 20000))
    clickFresh(device, By.res("workspace-add"))
    assertTrue("Native editor should open immediately", device.wait(Until.hasObject(By.res("field-title")), 5000))
    val title = "Android E2E task ${System.currentTimeMillis()}"
    device.findObject(By.res("field-title")).text = title
    clickFresh(device, By.res("form-save"))
    assertTrue("Saved task should appear in the native list", device.wait(Until.hasObject(By.text(title)), 30000))
    val session = JSONObject(data.get("session").toString())
    val accessToken = session.getString("access_token")
    var persistedId: String? = null
    val deadline = System.currentTimeMillis() + 30000
    while (persistedId == null && System.currentTimeMillis() < deadline) {
      val connection = URL(data.getString("apiBase") + "/api/mobile/workspace/tasks").openConnection() as HttpURLConnection
      try {
        connection.connectTimeout = 10000; connection.readTimeout = 10000
        connection.setRequestProperty("Authorization", "Bearer $accessToken")
        val payload = JSONObject(connection.inputStream.bufferedReader().readText()).getJSONArray("items")
        for (index in 0 until payload.length()) {
          val item = payload.getJSONObject(index)
          if (item.getString("title") == title) { persistedId = item.getString("id"); break }
        }
      } finally { connection.disconnect() }
      if (persistedId == null) Thread.sleep(400)
    }
    assertNotNull("Task created through the native UI must persist through the authenticated API", persistedId)
    val output = File(context.getExternalFilesDir(null), "native-workspace.png")
    device.takeScreenshot(output)
  }

  /** Brings a control inside the page's vertical scroll view on screen. */
  private fun scrollTo(id: String) {
    try {
      UiScrollable(UiSelector().className("android.widget.ScrollView")).scrollIntoView(UiSelector().resourceId(id))
    } catch (_: Exception) {
      // Already visible, or nothing to scroll.
    }
    // A tap during the scroll's glide only stops it: let it settle first.
    UiDevice.getInstance(instrumentation).waitForIdle()
    Thread.sleep(800)
  }
  /** Drags a reorder row by its handle (at the row's left edge) onto another row. */
  private fun dragRow(device: UiDevice, from: Int, to: Int) {
    val start = device.findObject(By.res("reorder-row-$from")).visibleBounds
    val end = device.findObject(By.res("reorder-row-$to")).visibleBounds
    val x = start.left + (28 * context.resources.displayMetrics.density).toInt()
    device.swipe(x, start.centerY(), x, end.centerY(), 60)
    device.waitForIdle()
  }
  private fun evidence(device: UiDevice, name: String) {
    device.waitForIdle()
    Thread.sleep(500) // let React draw the latest input first
    device.takeScreenshot(File(context.getExternalFilesDir(null), name))
  }

  @Test fun authenticatedFixtureCanBuildAndPublishAQuiz() {
    val fixture = File(context.filesDir, "native-session.json")
    assumeTrue("Authenticated test requires a disposable E2E session fixture", fixture.exists())
    val data = JSONObject(fixture.readText())
    FamoraNativeModule.writeSecure(context, data.getString("storageKey"), data.get("session").toString())
    FamoraNativeModule.writeSecure(context, "famora.apiBase", data.getString("apiBase"))
    val device = UiDevice.getInstance(instrumentation)
    context.startActivity(Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
    assertTrue("Signed-in workspace should open", device.wait(Until.hasObject(By.text("More")), 120000))
    clickFresh(device, By.res("tab-more"))
    assertTrue("The tools list should open", device.wait(Until.hasObject(By.res("tool-tasks")), 15000))
    scrollTo("tool-games")
    clickFresh(device, By.res("tool-games"))
    // Android only reports controls that are on screen: wait for the page, then scroll.
    assertTrue("The Playroom should open", device.wait(Until.hasObject(By.res("games-join")), 20000))
    scrollTo("games-create")
    clickFresh(device, By.res("games-create"))

    // Details.
    assertTrue("The builder should open on the quiz details", device.wait(Until.hasObject(By.res("builder-title")), 20000))
    val title = "Android quiz ${System.currentTimeMillis()}"
    device.findObject(By.res("builder-title")).text = title
    evidence(device, "native-builder-details.png")

    // First question: prompt, four answers, B correct, 30 seconds.
    clickFresh(device, By.res("builder-question-1"))
    assertTrue("The question editor should open", device.wait(Until.hasObject(By.res("question-prompt")), 10000))
    device.findObject(By.res("question-prompt")).text = "Which planet is closest to the sun?"
    for ((letter, answer) in listOf("A" to "Venus", "B" to "Mercury", "C" to "Mars", "D" to "Earth")) {
      scrollTo("answer-$letter")
      device.wait(Until.findObject(By.res("answer-$letter")), 5000).text = answer
    }
    scrollTo("answer-B-correct")
    clickFresh(device, By.res("answer-B-correct"))
    scrollTo("question-time-30")
    clickFresh(device, By.res("question-time-30"))
    scrollTo("answer-A")
    evidence(device, "native-builder-question.png")

    // What players will see.
    scrollTo("builder-preview")
    clickFresh(device, By.res("builder-preview"))
    assertTrue("The participant preview should open", device.wait(Until.hasObject(By.res("builder-preview").desc("Back to editing")), 10000))
    assertTrue("The preview shows the question", device.wait(Until.hasObject(By.text("Which planet is closest to the sun?")), 5000))
    evidence(device, "native-builder-preview.png")
    scrollTo("builder-preview")
    clickFresh(device, By.res("builder-preview"))

    // Two more questions, then reorder all three by dragging, down and up.
    for (prompt in listOf("The Sun is a star.", "Venus is a planet.")) {
      scrollTo("builder-add")
      clickFresh(device, By.res("builder-add"))
      scrollTo("question-type-TRUE_FALSE")
      clickFresh(device, By.res("question-type-TRUE_FALSE"))
      scrollTo("question-prompt")
      device.wait(Until.findObject(By.res("question-prompt")), 5000).text = prompt
      device.waitForIdle()
    }
    scrollTo("builder-reorder")
    clickFresh(device, By.res("builder-reorder"))
    assertTrue("The reorder sheet should open", device.wait(Until.hasObject(By.res("reorder-row-3")), 10000))
    device.waitForIdle(); Thread.sleep(800)
    dragRow(device, 1, 3)
    assertTrue("Dragging down should move the first question last", device.wait(Until.hasObject(By.res("reorder-row-3").desc(Pattern.compile(".*closest to the sun.*"))), 5000))
    dragRow(device, 3, 2)
    assertTrue("Dragging up should move it to the middle", device.wait(Until.hasObject(By.res("reorder-row-2").desc(Pattern.compile(".*closest to the sun.*"))), 5000))
    evidence(device, "native-builder-reorder.png")
    clickFresh(device, By.res("reorder-done"))

    // Publish.
    clickFresh(device, By.res("builder-publish"))
    assertTrue("Publishing should confirm", device.wait(Until.hasObject(By.text("Published")), 30000))
    evidence(device, "native-builder-published.png")
    device.wait(Until.findObject(By.text("OK")), 5000)?.click()
    assertTrue("The confirmation should close", device.wait(Until.gone(By.text("Your family can find it in the library and host it.")), 10000))

    // The server has it, published, with the right answer.
    val token = JSONObject(data.get("session").toString()).getString("access_token")
    var published = false
    val deadline = System.currentTimeMillis() + 30000
    while (!published && System.currentTimeMillis() < deadline) {
      val connection = URL(data.getString("apiBase") + "/api/mobile/games/library").openConnection() as HttpURLConnection
      try {
        connection.connectTimeout = 10000; connection.readTimeout = 10000
        connection.setRequestProperty("Authorization", "Bearer $token")
        val items = JSONObject(connection.inputStream.bufferedReader().readText()).getJSONArray("items")
        for (index in 0 until items.length()) {
          val item = items.getJSONObject(index)
          if (item.getString("title") == title && item.getString("status") == "PUBLISHED" && item.getInt("questionCount") == 3) published = true
        }
      } finally { connection.disconnect() }
      if (!published) Thread.sleep(400)
    }
    assertTrue("The quiz built on Android must be published through the API", published)

    // It shows in the library.
    device.pressBack()
    assertTrue("Back should return to the Playroom", device.wait(Until.hasObject(By.res("games-join")), 15000))
    scrollTo("games-library")
    clickFresh(device, By.res("games-library"))
    assertTrue("The new quiz should be in the library", device.wait(Until.hasObject(By.text(title)), 20000))
    evidence(device, "native-library.png")
  }
}
