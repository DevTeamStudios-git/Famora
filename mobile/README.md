# Famora for Android

This is a React Native application built with the community CLI and native Android Gradle project. It does not use Expo or a WebView.

From the repository root, run:

```powershell
npm run android:apk
```

The script installs the locked mobile dependencies when needed, locates Android Studio's SDK and Java runtime, generates the public server address, bundles JavaScript, builds a standalone APK, and copies it to `artifacts/Famora.apk`. The APK opens without a Metro development server. The default server is `https://famora-app-five.vercel.app`.

Android Studio, its Android SDK, the SDK licenses, and Java 17 or newer are required. Set `ANDROID_HOME` and `JAVA_HOME` if they are not installed in the usual locations. Gradle can download missing licensed SDK build tools. The first build also downloads Gradle and Maven dependencies.

To target a different server:

```powershell
$env:FAMORA_API_URL = 'https://your-famora.example'
npm run android:apk
```

For the local Android emulator, use `http://10.0.2.2:3100`. HTTP is allowed only for localhost, loopback and the Android emulator host; remote servers require HTTPS. No service role key or database credential is bundled into the application. The generated file `src/generated/config.ts` contains only the public server origin.

The APK contains arm64 and x86_64 native libraries by default. Override `FAMORA_ANDROID_ARCHS` with a comma-separated subset of `arm64-v8a,x86_64,armeabi-v7a,x86` when needed.

`npm run android:apk` builds a release APK and refuses to run without Famora's private signing key, given as environment variables: `FAMORA_RELEASE_STORE_FILE` (path to the keystore), `FAMORA_RELEASE_STORE_PASSWORD`, `FAMORA_RELEASE_KEY_ALIAS` and `FAMORA_RELEASE_KEY_PASSWORD`. Keep the keystore and its passwords outside source control and back the keystore up: updates must be signed with the same key. `npm run android:apk:debug` builds a test APK signed with the public development key; never distribute it.

The Android bridge stores authentication sessions encrypted using an AES/GCM key held by Android Keystore. File selection uses Android's document picker, downloads use DownloadManager, voice messages use MediaRecorder, and date/time selection uses Android dialogs. Google sign-in uses PKCE and the `famora://auth/callback` deep link; authorization remains enforced by the server.

For a standalone debug build suitable for instrumentation:

```powershell
npm run android:apk:debug
```

Native device tests require a running emulator or connected Android development device (on an emulator with little free storage, build only its architecture: `FAMORA_ANDROID_ARCHS=x86_64`; the signed-in tests expect portrait orientation):

```powershell
node scripts/android-apk.mjs --debug --instrumentation
npm run test:android
```

Run `npm run test:android:auth` from the repository root to provision a disposable
family, start the isolated backend on port 3100 and run the authenticated device
flow. The local `.env` must contain the development database and Supabase fixture
credentials. The runner refuses to reuse an occupied test port, creates a task
through the native editor, verifies persistence through the authenticated API,
and saves `test-results/android-workspace.png`. It then removes its test family
and users, stops its server, and clears the emulator's app data. Credentials stay
in ignored fixture files and Android's private app storage and are removed by
cleanup. The signed-in family used by the published app is never used for tests.
