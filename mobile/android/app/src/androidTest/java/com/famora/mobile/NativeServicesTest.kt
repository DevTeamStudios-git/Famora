package com.famora.mobile

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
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
import org.json.JSONArray
import org.json.JSONObject
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.pdf.PdfDocument
import android.provider.MediaStore
import java.io.ByteArrayOutputStream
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
    device.executeShellCommand("wm size reset")
    device.executeShellCommand("settings delete secure show_ime_with_hard_keyboard")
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
    // Emulators hide the on-screen keyboard when the computer has one.
    device.executeShellCommand("settings put secure show_ime_with_hard_keyboard 1")
    device.pressHome()
    // The first launch asks about update notifications, which would cover the app.
    if (Build.VERSION.SDK_INT >= 33) {
      ParcelFileDescriptor.AutoCloseInputStream(instrumentation.uiAutomation.executeShellCommand("pm grant ${context.packageName} android.permission.POST_NOTIFICATIONS")).use { it.readBytes() }
    }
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
    assertTrue("Tasks should have its own tab", device.hasObject(By.res("tab-tasks")))
    clickFresh(device, By.res("tab-more"))
    assertTrue("Tasks should be available in the tools menu", device.wait(Until.hasObject(By.res("tool-tasks")), 10000))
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
  /** Writes an answer in the sheet its tile opens. */
  private fun answer(device: UiDevice, letter: String, text: String) {
    scrollTo("answer-$letter")
    clickFresh(device, By.res("answer-$letter"))
    assertTrue("The sheet for answer $letter should open", device.wait(Until.hasObject(By.res("answer-text")), 5000))
    device.findObject(By.res("answer-text")).text = text
    device.waitForIdle()
  }
  private fun closeSheet(device: UiDevice) {
    clickFresh(device, By.res("sheet-done"))
    assertTrue("The sheet should close", device.wait(Until.gone(By.res("sheet-done")), 5000))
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
    scrollTo("game-quizora")
    clickFresh(device, By.res("game-quizora"))
    assertTrue("Quizora should open", device.wait(Until.gone(By.res("game-quizora")), 10000))
    scrollTo("games-create")
    clickFresh(device, By.res("games-create"))

    // The overview: title, and what is left to fix.
    assertTrue("The builder should open on the quiz overview", device.wait(Until.hasObject(By.res("builder-title")), 20000))
    assertFalse("The builder should use the whole screen", device.hasObject(By.res("tab-more")))
    val title = "Android quiz ${System.currentTimeMillis()}"
    device.findObject(By.res("builder-title")).text = title
    evidence(device, "native-builder-overview.png")
    clickFresh(device, By.res("builder-settings"))
    assertTrue("The settings sheet should open", device.wait(Until.hasObject(By.text("New category")), 5000))
    evidence(device, "native-builder-settings.png")
    clickFresh(device, By.text("Close"))

    // Fix opens the first question: prompt, three of the answers, B correct, 30 seconds.
    clickFresh(device, By.res("builder-fix"))
    assertTrue("The question editor should open", device.wait(Until.hasObject(By.res("question-prompt")), 10000))
    evidence(device, "native-builder-empty-question.png")
    // A tap opens the keyboard; everything still has to be reachable above it.
    clickFresh(device, By.res("question-prompt"))
    device.findObject(By.res("question-prompt")).text = "Which planet is closest to the sun?"
    assertTrue("The strip should make room for the keyboard", device.wait(Until.gone(By.res("builder-add")), 10000))
    evidence(device, "native-builder-typing.png")
    assertTrue("The question stays visible while typing", device.hasObject(By.res("question-prompt")))
    device.pressBack() // closes the keyboard only
    assertTrue("The strip should come back", device.wait(Until.hasObject(By.res("builder-add")), 5000))
    assertTrue("The question should still be open", device.hasObject(By.res("question-prompt")))
    answer(device, "A", "Venus")
    val shown = System.currentTimeMillis() + 15000
    while (!device.executeShellCommand("dumpsys input_method").contains("mInputShown=true")) {
      assertTrue("The keyboard should open with the answer", System.currentTimeMillis() < shown)
      Thread.sleep(200)
    }
    Thread.sleep(500)
    assertTrue("Next stays above the keyboard", device.hasObject(By.res("answer-next")))
    evidence(device, "native-builder-answer.png")
    clickFresh(device, By.res("answer-next"))
    assertTrue("Next should move to answer B", device.wait(Until.hasObject(By.text("Answer B")), 5000))
    device.findObject(By.res("answer-text")).text = "Mercury"
    clickFresh(device, By.res("answer-correct"))
    closeSheet(device)
    answer(device, "C", "Mars")
    closeSheet(device)
    assertTrue("B should be ticked", device.wait(Until.hasObject(By.res("answer-B-correct").checked(true)), 5000))
    scrollTo("question-time")
    clickFresh(device, By.res("question-time"))
    clickFresh(device, By.res("question-time-30"))
    evidence(device, "native-builder-time.png")
    closeSheet(device)
    evidence(device, "native-builder-question.png")
    clickFresh(device, By.res("question-menu"))
    assertTrue("The menu should open", device.wait(Until.hasObject(By.res("builder-preview")), 5000))
    evidence(device, "native-builder-menu.png")

    // What players will see.
    clickFresh(device, By.res("builder-preview"))
    assertTrue("The participant preview should open", device.wait(Until.hasObject(By.text("Worth up to 1000 points")), 10000))
    assertTrue("The preview shows the question", device.hasObject(By.text("Which planet is closest to the sun?")))
    evidence(device, "native-builder-preview.png")
    clickFresh(device, By.text("Close"))

    // Two more questions from the strip, then reorder all three by dragging, down and up.
    for (prompt in listOf("The Sun is a star.", "Venus is a planet.")) {
      clickFresh(device, By.res("builder-add"))
      clickFresh(device, By.res("add-TRUE_FALSE"))
      assertTrue("The new question should open empty", device.wait(Until.hasObject(By.res("question-prompt").text("What would you like to ask?")), 5000))
      device.findObject(By.res("question-prompt")).text = prompt
      device.waitForIdle()
    }
    evidence(device, "native-builder-true-false.png")

    // On its side, and as large as a tablet, both screens stay usable.
    fun bothScreens(name: String) {
      Thread.sleep(2500)
      assertTrue("$name: the question editor", device.wait(Until.hasObject(By.res("question-done")), 10000))
      assertTrue("$name: the time limit", device.hasObject(By.res("question-time")))
      evidence(device, "native-builder-question-$name.png")
      clickFresh(device, By.res("question-done"))
      assertTrue("$name: the overview", device.wait(Until.hasObject(By.res("builder-save")), 10000))
      assertTrue("$name: Add question stays in reach", device.hasObject(By.res("builder-add")))
      evidence(device, "native-builder-overview-$name.png")
      scrollTo("overview-question-1")
      clickFresh(device, By.res("overview-question-1"))
    }
    device.setOrientationLeft()
    bothScreens("landscape")
    scrollTo("answer-A")
    clickFresh(device, By.res("answer-A"))
    assertTrue("landscape: the answer sheet", device.wait(Until.hasObject(By.res("answer-text")), 10000))
    Thread.sleep(1500)
    evidence(device, "native-builder-answer-landscape.png")
    closeSheet(device)
    device.setOrientationNatural()
    device.executeShellCommand("wm size 2100x3360") // 800 x 1280 dp at the emulator's density
    bothScreens("tablet")
    device.executeShellCommand("wm size reset")
    val night = if (device.executeShellCommand("cmd uimode night").contains("yes")) "yes" else "no"
    try {
      device.executeShellCommand("cmd uimode night yes")
      bothScreens("dark")
    } finally { device.executeShellCommand("cmd uimode night $night") }
    Thread.sleep(2500)

    // Back leads to the overview, where the list can be reordered.
    device.pressBack()
    assertTrue("Back should return to the overview", device.wait(Until.hasObject(By.res("builder-save")), 10000))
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
    Thread.sleep(800)
    evidence(device, "native-builder-list.png")

    // Publish. The fourth answer, optional and left blank, doesn't stand in the way.
    scrollTo("builder-publish")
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
    assertTrue("Back should return to Quizora", device.wait(Until.hasObject(By.res("games-join")), 15000))
    scrollTo("games-library")
    clickFresh(device, By.res("games-library"))
    assertTrue("The library should open", device.wait(Until.hasObject(By.res("library-create")), 15000))
    assertTrue("The new quiz should be in the library", device.wait(Until.hasObject(By.text(title)), 20000))
    evidence(device, "native-library.png")
  }

  // --- Slides ---------------------------------------------------------------

  /** Calls the app's own API as one of the test family's members. */
  private inner class Api(private val base: String, session: JSONObject) {
    private val token = session.getString("access_token")
    private fun send(path: String, type: String?, body: ByteArray?): String {
      val connection = URL("$base/api/mobile/$path").openConnection() as HttpURLConnection
      try {
        connection.connectTimeout = 15000; connection.readTimeout = 60000
        connection.setRequestProperty("Authorization", "Bearer $token")
        connection.setRequestProperty("X-Famora-Slides", "1")
        if (body != null) {
          connection.requestMethod = "POST"; connection.doOutput = true
          connection.setRequestProperty("Content-Type", type)
          connection.outputStream.use { it.write(body) }
        }
        val ok = connection.responseCode in 200..299
        val text = (if (ok) connection.inputStream else connection.errorStream).bufferedReader().readText()
        assertTrue("$path answered ${connection.responseCode}: ${text.take(300)}", ok)
        return text
      } finally { connection.disconnect() }
    }
    fun get(path: String) = JSONObject(send(path, null, null))
    fun act(action: String, id: String? = null, data: JSONObject = JSONObject(), value: String? = null) = JSONObject(
      send("action", "application/json", JSONObject().put("action", action).put("id", id).put("data", data).put("value", value).toString().toByteArray()))
    fun view(id: String) = get("games/session/$id")
    fun slide(id: String, action: String) =
      act("game-session-slide", id, JSONObject().put("slideId", view(id).getJSONObject("question").getString("sessionQuestionId")).put("action", action))
    /** What a real phone does by itself: without it a silent player counts as gone. */
    fun stayInTouch(id: String) = act("game-session-sync", id)
    /** Answers with these option texts, in this order. */
    fun answer(id: String, vararg texts: String) {
      val question = view(id).getJSONObject("question")
      val options = question.getJSONArray("options")
      val ids = texts.map { text -> (0 until options.length()).map { options.getJSONObject(it) }.first { it.getString("text") == text }.getString("id") }
      act("game-session-submit", id, JSONObject().put("sessionQuestionId", question.getString("sessionQuestionId")).put("optionIds", JSONArray(ids)))
    }
    fun uploadPicture(): String {
      val bitmap = Bitmap.createBitmap(900, 600, Bitmap.Config.ARGB_8888)
      Canvas(bitmap).apply {
        drawColor(Color.rgb(125, 180, 232))
        drawCircle(700f, 150f, 70f, Paint().apply { color = Color.rgb(242, 194, 48) })
        drawRect(0f, 420f, 900f, 600f, Paint().apply { color = Color.rgb(63, 107, 47) })
      }
      val png = ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
      val edge = "famora-test-boundary"
      val head = "--$edge\r\nContent-Disposition: form-data; name=\"file\"; filename=\"hill.png\"\r\nContent-Type: image/png\r\n\r\n"
      return JSONObject(send("games-image", "multipart/form-data; boundary=$edge", head.toByteArray() + png + "\r\n--$edge--\r\n".toByteArray())).getString("path")
    }
  }
  private fun waitFor(what: String, timeout: Long = 40000, check: () -> Boolean) {
    val deadline = System.currentTimeMillis() + timeout
    while (System.currentTimeMillis() < deadline) { if (check()) return; Thread.sleep(500) }
    fail("Timed out: $what")
  }
  private fun openPlayroom(device: UiDevice) {
    context.startActivity(Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
    assertTrue("Signed-in workspace should open", device.wait(Until.hasObject(By.text("More")), 120000))
    clickFresh(device, By.res("tab-more"))
    assertTrue("The tools list should open", device.wait(Until.hasObject(By.res("tool-tasks")), 15000))
    scrollTo("tool-games")
    clickFresh(device, By.res("tool-games"))
    assertTrue("The Playroom should open", device.wait(Until.hasObject(By.res("games-join")), 20000))
    // "Continue playing" pushes the page down when it arrives.
    Thread.sleep(3000)
  }
  private fun tap(device: UiDevice, id: String) { scrollTo(id); clickFresh(device, By.res(id)) }

  // --- Shared ---------------------------------------------------------------

  /** Shares a file the way the app does: ticket, storage, check, post. */
  private fun shareFile(api: Api, name: String, bytes: ByteArray, title: String): String {
    val ticket = api.act("shared-upload", data = JSONObject().put("fileName", name).put("size", bytes.size))
    val connection = URL(ticket.getString("signedUrl")).openConnection() as HttpURLConnection
    try {
      connection.connectTimeout = 15000; connection.readTimeout = 30000
      connection.requestMethod = "PUT"; connection.doOutput = true
      connection.setRequestProperty("Content-Type", ticket.getString("contentType"))
      connection.outputStream.use { it.write(bytes) }
      assertEquals("Storing $name", 200, connection.responseCode)
    } finally { connection.disconnect() }
    api.act("shared-check", ticket.getString("draftId"))
    return publish(api, ticket.getString("draftId"), title)
  }
  private fun shareLink(api: Api, url: String, title: String) =
    publish(api, api.act("shared-link", value = url).getString("draftId"), title)
  private fun publish(api: Api, draft: String, title: String) = api.act("shared-publish", data = JSONObject()
    .put("draftId", draft).put("title", title).put("description", "").put("category", "SCHOOL").put("tags", JSONArray(listOf("trip")))
    .put("audience", "FAMILY").put("memberIds", JSONArray()).put("allowDownload", true).put("notify", false)).getString("id")
  private fun onePagePdf(): ByteArray {
    val document = PdfDocument()
    val page = document.startPage(PdfDocument.PageInfo.Builder(300, 400, 1).create())
    page.canvas.drawText("Famora test page", 40f, 80f, Paint().apply { textSize = 20f })
    document.finishPage(page)
    return ByteArrayOutputStream().also { document.writeTo(it); document.close() }.toByteArray()
  }
  /** Whether what is inside these bounds changes within two seconds. */
  private fun pictureMoves(bounds: Rect): Boolean {
    fun pixels(): IntArray {
      val screen = instrumentation.uiAutomation.takeScreenshot()
      return IntArray(400) { index ->
        screen.getPixel(bounds.left + bounds.width() * (index % 20 * 2 + 1) / 40, bounds.top + bounds.height() * (index / 20 * 2 + 1) / 40)
      }.also { screen.recycle() }
    }
    val before = pixels()
    Thread.sleep(2000)
    val after = pixels()
    return before.indices.count { before[it] != after[it] } > 40
  }
  /** Puts a file where the system's document picker finds it. */
  private fun placeInDownloads(name: String, mime: String, bytes: ByteArray): Uri {
    val values = ContentValues().apply { put(MediaStore.Downloads.DISPLAY_NAME, name); put(MediaStore.Downloads.MIME_TYPE, mime) }
    val uri = context.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)!!
    context.contentResolver.openOutputStream(uri)!!.use { it.write(bytes) }
    return uri
  }

  @Test fun authenticatedFixtureCanShareAndReadPosts() {
    val fixture = File(context.filesDir, "native-session.json")
    assumeTrue("Authenticated test requires a disposable E2E session fixture", fixture.exists())
    val data = JSONObject(fixture.readText())
    FamoraNativeModule.writeSecure(context, data.getString("storageKey"), data.get("session").toString())
    FamoraNativeModule.writeSecure(context, "famora.apiBase", data.getString("apiBase"))
    val device = UiDevice.getInstance(instrumentation)
    val chief = Api(data.getString("apiBase"), data.getJSONObject("session"))
    val stamp = System.currentTimeMillis()
    val pdf = shareFile(chief, "permission.pdf", onePagePdf(), "Permission slip")
    val notes = shareFile(chief, "packing.md", "# Packing list\n\nFor the **school trip**:\n\n- [x] Water\n- [ ] Lunch\n\n> Meet at 8:00.\n\n| Item | Who |\n|---|---|\n| Snacks | Dad |\n".toByteArray(), "Packing list")
    val code = shareFile(chief, "page.html", ("<!doctype html>\n<title>Hello</title>\n<script>alert('no')</script>\n" + "<p>A long line that does not fit on a phone held upright, so it scrolls or wraps.</p>\n".repeat(12)).toByteArray(), "My first page")
    val link = shareLink(chief, "http://neverssl.com/", "A plain page")
    val video = shareLink(chief, "https://www.youtube.com/watch?v=aqz-KE-bpKQ", "Big Buck Bunny")
    val placed = listOf("famora-$stamp-a.txt" to "First note", "famora-$stamp-b.txt" to "Second note")
      .map { (name, text) -> placeInDownloads(name, "text/plain", text.toByteArray()) }
    try {
      context.startActivity(Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
      assertTrue("Signed-in workspace should open", device.wait(Until.hasObject(By.res("tab-more")), 120000))
      clickFresh(device, By.res("tab-more"))
      assertTrue("The tools list should open", device.wait(Until.hasObject(By.res("tool-tasks")), 15000))
      tap(device, "tool-shared")
      assertTrue("The newest post should be listed", device.wait(Until.hasObject(By.res("shared-$video")), 30000))
      Thread.sleep(3000) // pictures
      evidence(device, "native-shared-list.png")

      fun open(type: String, id: String) {
        clickFresh(device, By.res("shared-type-$type"))
        assertTrue("$id should be listed", device.wait(Until.hasObject(By.res("shared-list")), 10000))
        waitFor("post $id on screen") {
          if (device.hasObject(By.res("shared-$id"))) true
          else { device.swipe(device.displayWidth / 2, device.displayHeight * 7 / 10, device.displayWidth / 2, device.displayHeight * 4 / 10, 30); false }
        }
        clickFresh(device, By.res("shared-$id"))
      }
      fun back() {
        clickFresh(device, By.res("app-bar-back"))
        assertTrue("Back should return to the list", device.wait(Until.hasObject(By.res("shared-list")), 10000))
        device.swipe(device.displayWidth / 2, device.displayHeight * 4 / 10, device.displayWidth / 2, device.displayHeight * 9 / 10, 10)
        device.waitForIdle()
      }

      for ((type, post) in listOf("CODE" to code, "DOCUMENT" to notes)) {
        clickFresh(device, By.res("shared-type-$type"))
        assertTrue("$type cards should be listed", device.wait(Until.hasObject(By.res("shared-$post")), 15000))
        device.wait(Until.gone(By.res("shared-$video")), 10000)
        evidence(device, "native-shared-cards-${type.lowercase()}.png")
      }
      open("CODE", code)
      assertTrue("Code should show its source", device.wait(Until.hasObject(By.textContains("alert('no')")), 20000))
      evidence(device, "native-shared-code.png")
      clickFresh(device, By.res("source-wrap"))
      evidence(device, "native-shared-code-wrapped.png")
      clickFresh(device, By.res("source-copy"))
      assertTrue("Copying should say so", device.wait(Until.hasObject(By.text("Copied.")), 5000))
      back()

      open("DOCUMENT", notes)
      assertTrue("Markdown should be formatted", device.wait(Until.hasObject(By.text("Meet at 8:00.")), 20000))
      evidence(device, "native-shared-markdown.png")
      back()

      open("DOCUMENT", pdf)
      tap(device, "shared-view")
      waitFor("the PDF in another app, or a message that there is none") {
        device.currentPackageName != context.packageName || device.hasObject(By.text("No app on this phone can open this file."))
      }
      Thread.sleep(4000)
      evidence(device, "native-shared-pdf.png")
      if (device.currentPackageName == context.packageName) clickFresh(device, By.text(Pattern.compile("OK", Pattern.CASE_INSENSITIVE)))
      else waitFor("the app again") { if (device.currentPackageName == context.packageName) true else { device.pressBack(); Thread.sleep(1500); false } }
      clickFresh(device, By.res("shared-more"))
      clickFresh(device, By.res("shared-download"))
      waitFor("the download") { device.executeShellCommand("ls /sdcard/Download").contains("permission") }
      back()

      open("LINK", link)
      assertTrue("A page without HTTPS should be marked", device.wait(Until.hasObject(By.text("Not secure")), 15000))
      evidence(device, "native-shared-link.png")
      back()
      open("LINK", video)
      assertTrue("The video should be in the app", device.wait(Until.hasObject(By.res("video-web")), 20000))
      waitFor("the player to load", 60000) { !device.hasObject(By.clazz("android.widget.ProgressBar")) && !device.hasObject(By.res("video-fallback")) }
      Thread.sleep(2000)
      val player = device.findObject(By.res("video-web")).visibleBounds
      assertFalse("Nothing plays before it is asked to", pictureMoves(player))
      device.click(player.centerX(), player.centerY())
      // One change can be the picture giving way to a loading ring: a film keeps moving.
      waitFor("the film to play", 90000) { (1..4).all { pictureMoves(player) } }
      evidence(device, "native-shared-video.png")
      back()

      // Two files from the phone's own picker.
      clickFresh(device, By.res("shared-type-all"))
      clickFresh(device, By.res("shared-share"))
      clickFresh(device, By.res("share-file"))
      val first = By.textContains("famora-$stamp-a")
      waitFor("the file in the picker") {
        if (device.hasObject(first)) true
        else {
          device.findObject(By.desc("Show roots"))?.click()
          device.wait(Until.findObject(By.text("Downloads")), 3000)?.click()
          device.wait(Until.hasObject(first), 3000)
        }
      }
      device.findObject(first).longClick()
      Thread.sleep(1000)
      clickFresh(device, By.textContains("famora-$stamp-b"))
      evidence(device, "native-shared-picker.png")
      clickFresh(device, By.text(Pattern.compile("Select|Open", Pattern.CASE_INSENSITIVE)))
      assertTrue("Both files should upload", device.wait(Until.hasObject(By.res("share-title-1")), 60000))
      assertTrue(device.wait(Until.hasObject(By.res("share-title-0")), 60000))
      device.findObject(By.res("share-title-0")).text = "From my phone"
      device.waitForIdle()
      evidence(device, "native-shared-form.png")
      tap(device, "shared-notify")
      evidence(device, "native-shared-form-end.png")
      waitFor("the form to be ready") { device.findObject(By.res("form-save"))?.isEnabled == true }
      clickFresh(device, By.res("form-save"))
      assertTrue("The form should close", device.wait(Until.gone(By.res("form-save")), 40000))
      val posts = chief.get("shared?search=From%20my%20phone").getJSONArray("items")
      assertEquals("The renamed post should be stored once", 1, posts.length())
      val mine = posts.getJSONObject(0).getString("id")

      // Edit, delete and restore it.
      open("DOCUMENT", mine)
      assertTrue("The uploaded text should be readable", device.wait(Until.hasObject(By.text("First note")), 20000))
      clickFresh(device, By.res("shared-more"))
      evidence(device, "native-shared-menu.png")
      clickFresh(device, By.res("shared-edit"))
      assertTrue("The edit form should open", device.wait(Until.hasObject(By.res("shared-title")), 10000))
      device.findObject(By.res("shared-title")).text = "Renamed on Android"
      clickFresh(device, By.res("form-save"))
      assertTrue("The form should close", device.wait(Until.gone(By.res("form-save")), 30000))
      assertEquals("Renamed on Android", chief.get("shared/post/$mine").getString("title"))
      clickFresh(device, By.res("shared-more"))
      clickFresh(device, By.res("shared-delete"))
      clickFresh(device, By.text(Pattern.compile("Delete", Pattern.CASE_INSENSITIVE)).clazz("android.widget.Button"))
      assertTrue("Deleting should return to the list", device.wait(Until.hasObject(By.res("shared-list")), 20000))
      clickFresh(device, By.res("shared-deleted"))
      assertTrue("It should wait in Recently deleted", device.wait(Until.hasObject(By.res("restore-$mine")), 20000))
      evidence(device, "native-shared-deleted.png")
      clickFresh(device, By.res("restore-$mine"))
      assertTrue("It should leave the list", device.wait(Until.gone(By.res("restore-$mine")), 20000))
      assertEquals("Renamed on Android", chief.get("shared/post/$mine").getString("title"))

      // The dark theme, with large text.
      device.executeShellCommand("cmd uimode night yes")
      device.executeShellCommand("settings put system font_scale 1.5")
      context.startActivity(Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
      assertTrue(device.wait(Until.hasObject(By.res("tab-more")), 60000))
      clickFresh(device, By.res("tab-more"))
      assertTrue(device.wait(Until.hasObject(By.res("tool-tasks")), 15000))
      tap(device, "tool-shared")
      assertTrue(device.wait(Until.hasObject(By.res("shared-$mine")), 30000))
      evidence(device, "native-shared-list-dark.png")
      open("DOCUMENT", notes)
      assertTrue(device.wait(Until.hasObject(By.text("Meet at 8:00.")), 20000))
      evidence(device, "native-shared-markdown-dark.png")
    } finally {
      device.executeShellCommand("cmd uimode night no")
      device.executeShellCommand("settings put system font_scale 1.0")
      placed.forEach { context.contentResolver.delete(it, null, null) }
      device.executeShellCommand("rm -f /sdcard/Download/permission.pdf")
    }
  }

  @Test fun authenticatedFixtureCanPresentAndPlayEverySlide() {
    val fixture = File(context.filesDir, "native-session.json")
    assumeTrue("Authenticated test requires a disposable E2E session fixture", fixture.exists())
    val data = JSONObject(fixture.readText())
    FamoraNativeModule.writeSecure(context, data.getString("storageKey"), data.get("session").toString())
    FamoraNativeModule.writeSecure(context, "famora.apiBase", data.getString("apiBase"))
    val device = UiDevice.getInstance(instrumentation)
    val base = data.getString("apiBase")
    val chief = Api(base, data.getJSONObject("session"))
    val member = Api(base, data.getJSONObject("memberSession"))
    val guest = Api(base, data.getJSONObject("guestSession"))

    fun slide(type: String, prompt: String, content: JSONObject?, options: List<Pair<String, Boolean>> = emptyList(), image: String? = null) = JSONObject()
      .put("type", type).put("prompt", prompt).put("content", content).put("imagePath", image ?: JSONObject.NULL)
      .put("explanation", JSONObject.NULL).put("timeLimitSeconds", 120).put("points", 1000)
      .put("options", JSONArray(options.map { JSONObject().put("text", it.first).put("isCorrect", it.second) }))
    val title = "Slides ${System.currentTimeMillis()}"
    val slides = JSONArray(listOf(
      slide("TITLE", "Space night", JSONObject("""{"template":"lab","background":"blue","subtitle":"Round one","message":"","showHost":true,"countdownSeconds":3}""")),
      slide("SINGLE_CHOICE", "Closest to the Sun?", null, listOf("Mercury" to true, "Venus" to false)),
      slide("IMAGE", "", JSONObject("""{"fit":"contain","background":"stage","caption":"Our hill","captionHidden":true,"attribution":""}"""), image = chief.uploadPicture()),
      slide("POLL", "Where next?", null, listOf("Moon" to false, "Mars" to false)),
      slide("VIDEO", "A short film", JSONObject("""{"source":{"kind":"youtube","videoId":"M7lc1UVf-VE"},"durationSeconds":null,"autoplay":false,"hostControlled":true,"playerControls":false,"advanceOnEnd":false}""")),
      slide("PUZZLE", "Nearest first", null, listOf("Mercury" to false, "Venus" to false, "Earth" to false)),
      slide("LEADERBOARD", "", null)))
    val quizId = chief.act("game-quiz-create", data = JSONObject().put("title", title).put("category", "SCIENCE").put("language", "en").put("questions", slides), value = "publish").getString("id")

    // The builder shows them all, and offers every type.
    openPlayroom(device)
    tap(device, "game-quizora")
    tap(device, "games-library")
    tap(device, "quiz-$quizId")
    tap(device, "quiz-edit")
    assertTrue("The builder should open", device.wait(Until.hasObject(By.res("builder-title")), 20000))
    clickFresh(device, By.res("builder-add"))
    assertTrue("Every type should be offered", device.wait(Until.hasObject(By.res("add-PUZZLE")), 10000))
    evidence(device, "native-slides-add.png")
    clickFresh(device, By.res("sheet-done"))
    tap(device, "overview-question-1")
    assertTrue("The title slide should open", device.wait(Until.hasObject(By.res("question-prompt")), 10000))
    evidence(device, "native-slides-edit-title.png")
    clickFresh(device, By.res("builder-question-4"))
    Thread.sleep(800)
    clickFresh(device, By.res("builder-question-6"))
    waitFor("the puzzle editor") { scrollTo("puzzle-item-1"); device.hasObject(By.res("puzzle-item-1")) }
    evidence(device, "native-slides-edit-puzzle.png")

    // 1. The phone hosts for two players.
    openPlayroom(device)
    tap(device, "game-quizora")
    tap(device, "games-library")
    tap(device, "quiz-$quizId")
    tap(device, "quiz-host")
    var game = JSONObject()
    waitFor("the hosted game") {
      val active = chief.get("games/recent").getJSONArray("active")
      (0 until active.length()).map { active.getJSONObject(it) }.firstOrNull { it.getString("quizTitle") == title }?.also { game = it } != null
    }
    var id = game.getString("sessionId")
    for (player in listOf(member, guest)) player.act("game-session-join", data = JSONObject().put("code", game.getString("code")))
    fun state(expected: String, index: Int, api: Api = chief) = waitFor("$expected on slide $index") {
      val view = api.view(id)
      view.getString("state") == expected && view.optJSONObject("question")?.getInt("index") == index
    }
    waitFor("both players in the lobby") { scrollTo("host-start"); device.findObject(By.res("host-start"))?.isEnabled == true }
    tap(device, "host-start")
    state("PRESENTING", 0)
    assertTrue("The title slide is on screen", device.wait(Until.hasObject(By.text("Space night")), 15000))
    evidence(device, "native-host-title.png")
    tap(device, "host-countdown")
    state("QUESTION_ACTIVE", 1)
    member.stayInTouch(id); guest.stayInTouch(id)
    member.answer(id, "Mercury"); guest.answer(id, "Venus")
    state("ANSWER_REVEAL", 1)
    tap(device, "host-next"); state("LEADERBOARD", 1)
    tap(device, "host-next"); state("PRESENTING", 2)
    assertFalse("The caption waits for the host", device.wait(Until.hasObject(By.text("Our hill")), 3000))
    tap(device, "host-caption")
    waitFor("the caption") { chief.view(id).getJSONObject("slideState").optBoolean("captionShown") }
    Thread.sleep(1500)
    scrollTo("slide-image")
    evidence(device, "native-host-image.png")
    tap(device, "host-next"); state("QUESTION_ACTIVE", 3)
    member.stayInTouch(id); guest.stayInTouch(id)
    member.answer(id, "Mars"); guest.answer(id, "Mars")
    tap(device, "host-close")
    tap(device, "host-reveal"); state("ANSWER_REVEAL", 3)
    evidence(device, "native-host-poll.png")
    tap(device, "host-next"); state("PRESENTING", 4)
    tap(device, "host-video")
    waitFor("the video to be playing for everyone") { member.view(id).getJSONObject("slideState").getJSONObject("video").getString("status") == "playing" }
    Thread.sleep(25000) // the provider's player is slow to start on an emulator
    assertFalse("The video plays on the host's phone", device.hasObject(By.text("This video can't play here")))
    evidence(device, "native-host-video.png")
    tap(device, "host-next"); state("QUESTION_ACTIVE", 5)
    member.stayInTouch(id); guest.stayInTouch(id)
    member.answer(id, "Mercury", "Venus", "Earth"); guest.answer(id, "Earth", "Venus", "Mercury")
    state("ANSWER_REVEAL", 5)
    evidence(device, "native-host-puzzle.png")
    tap(device, "host-next"); state("LEADERBOARD", 6)
    assertEquals("No place is known before it is revealed", 0, member.view(id).getJSONArray("standings").length())
    tap(device, "host-podium")
    waitFor("second place") { member.view(id).getJSONArray("standings").length() == 1 }
    tap(device, "host-podium")
    waitFor("first place") { member.view(id).getJSONArray("standings").length() == 2 }
    Thread.sleep(1500)
    scrollTo("slide-podium")
    evidence(device, "native-host-podium.png")
    val scores = member.view(id).getJSONArray("standings")
    assertTrue("Two right answers beat none", scores.getJSONObject(0).getInt("score") >= 2000)
    assertEquals("A poll and a video give no points", 0, scores.getJSONObject(1).getInt("score"))
    tap(device, "host-podium")
    tap(device, "host-next")
    assertTrue("The results should open", device.wait(Until.hasObject(By.text("Final rankings")), 30000))

    // 2. The phone plays in someone else's game.
    val hosted = member.act("game-session-create", data = JSONObject().put("quizId", quizId))
    id = hosted.getString("sessionId")
    openPlayroom(device)
    tap(device, "games-join")
    assertTrue("The code field should open", device.wait(Until.hasObject(By.res("game-code")), 15000))
    // Six characters are checked straight away.
    device.findObject(By.res("game-code")).text = hosted.getString("code")
    waitFor("the character step") { scrollTo("avatar-submit"); device.hasObject(By.res("avatar-submit")) }
    clickFresh(device, By.res("avatar-submit"))
    waitFor("the phone in the lobby") { member.view(id).getInt("playerCount") == 1 }
    member.act("game-session-start", id)
    assertTrue("Players get ready", device.wait(Until.hasObject(By.text("Get ready! The host starts soon.")), 20000))
    evidence(device, "native-play-title.png")
    member.act("game-session-next", id)
    tap(device, "play-answer-A")
    assertTrue("Mercury is right", device.wait(Until.hasObject(By.text("Correct!")), 20000))
    member.act("game-session-next", id); member.act("game-session-next", id)
    state("PRESENTING", 2, member)
    member.slide(id, "CAPTION_SHOW")
    assertTrue("The caption arrives", device.wait(Until.hasObject(By.text("Our hill")), 20000))
    evidence(device, "native-play-image.png")
    member.act("game-session-next", id)
    tap(device, "play-answer-A")
    tap(device, "play-change-vote")
    tap(device, "play-answer-B")
    waitFor("the changed vote") { member.view(id).getJSONObject("liveVotes").let { votes -> votes.keys().asSequence().sumOf { votes.getInt(it) } == 1 } }
    member.act("game-session-close", id)
    assertTrue("The poll closes on the phone", device.wait(Until.hasObject(By.text("Vote sent")), 15000))
    member.act("game-session-reveal", id)
    assertTrue("The results arrive", device.wait(Until.hasObject(By.text("Your vote")), 20000))
    evidence(device, "native-play-poll.png")
    member.act("game-session-next", id)
    assertTrue("The video waits for the host", device.wait(Until.hasObject(By.text("The host starts the video.")), 40000))
    member.slide(id, "VIDEO_PLAY")
    Thread.sleep(20000)
    assertFalse("The video plays on the player's phone", device.hasObject(By.text("This video can't play here")))
    evidence(device, "native-play-video.png")
    member.slide(id, "VIDEO_PAUSE")
    assertTrue("The pause reaches the phone", device.wait(Until.hasObject(By.text("The host paused the video.")), 20000))
    member.act("game-session-next", id)
    assertTrue("The puzzle should open", device.wait(Until.hasObject(By.res("puzzle-row-1")), 20000))
    // One drag, by hand: the second piece above the first.
    fun rowText(row: Int) = device.findObject(By.res("puzzle-row-$row"))?.findObject(By.text(Pattern.compile("Mercury|Venus|Earth")))?.text
    scrollTo("puzzle-row-3")
    val moved = rowText(2)
    val from = device.findObject(By.res("puzzle-handle-2")).visibleCenter
    val to = device.findObject(By.res("puzzle-handle-1")).visibleCenter
    device.swipe(from.x, from.y, to.x, to.y, 60)
    waitFor("the dragged piece on top", 8000) { rowText(1) == moved }
    // Then the arrows, until it is right.
    for ((target, name) in listOf("Mercury", "Venus", "Earth").withIndex())
      for (attempt in 0 until 3) {
        if (rowText(target + 1) == name) break
        clickFresh(device, By.desc("Move $name up"))
        Thread.sleep(700)
      }
    evidence(device, "native-play-puzzle.png")
    tap(device, "play-submit")
    assertTrue("The right order counts", device.wait(Until.hasObject(By.text("Correct!")), 20000))
    member.act("game-session-next", id)
    assertTrue("The podium keeps its secret", device.wait(Until.hasObject(By.text("Will you be on the podium?")), 20000))
    member.slide(id, "PODIUM_ALL")
    assertTrue("The phone's player won", device.wait(Until.hasObject(By.text("You’re #1 of 1")), 20000))
    evidence(device, "native-play-podium.png")
    device.setOrientationLeft()
    Thread.sleep(2500)
    evidence(device, "native-play-podium-landscape.png")
    device.setOrientationNatural()
    member.act("game-session-next", id)
    assertTrue("The results should open", device.wait(Until.hasObject(By.text("Final rankings")), 30000))
  }
}
