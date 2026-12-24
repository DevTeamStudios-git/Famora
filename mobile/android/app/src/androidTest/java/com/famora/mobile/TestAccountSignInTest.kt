package com.famora.mobile

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/**
 * Not a test: signs a development device in as a testing account
 * (scripts/test-accounts.mts) and leaves it signed in, to try things by hand.
 * Does nothing unless files/native-session.json was put there first.
 */
@RunWith(AndroidJUnit4::class)
class TestAccountSignInTest {
  @Test fun signIn() {
    val context = InstrumentationRegistry.getInstrumentation().targetContext
    val fixture = File(context.filesDir, "native-session.json")
    assumeTrue("No testing account session on this device", fixture.exists())
    val data = JSONObject(fixture.readText())
    FamoraNativeModule.writeSecure(context, data.getString("storageKey"), data.get("session").toString())
    FamoraNativeModule.writeSecure(context, "famora.apiBase", data.getString("apiBase"))
    fixture.delete()
  }
}
