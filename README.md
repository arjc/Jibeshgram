# Love Gallery for Android

This is a standalone Capacitor Android app in a sibling folder to the original React project. It contains its own copy of the React UI; working here does not require changing the original project.

## Media and privacy

- Add photos or videos only through the Android system photo picker. Avatar selection accepts images.
- The app does not enumerate the device gallery or copy original media into app storage. It stores generated video thumbnails in app-private storage; full media is not stored in IndexedDB, localStorage, SQLite, or a cloud service. The Android manifest also does not request broad media or Internet permissions.
- SQLite stores collection/app metadata, the selected media's `content://` URI, MIME type, display name, caption, profile, ordering timestamp, and the thumbnail's private URI.
- Android's URI read grant is persisted when the selected provider supports it. If access is missing, revoked, or the source item is moved/deleted, the reference is shown as unavailable; select the media again to restore access.
- Removing an item removes its Love Gallery reference and generated thumbnail (and releases its URI grant when no other item uses it). It never deletes the original.
- Uninstalling this app removes its private thumbnails. Deleting the original media or revoking Android's grant can make a saved reference unavailable. References and grants are device-local.

## Requirements

- Windows, macOS, or Linux
- Node.js 20.19+ or 22.12+
- Android Studio with Android SDK Platform 37 and Android SDK Build-Tools installed
- A Java 17+ JDK supported by the installed Android Gradle Plugin
- Android Gradle Plugin and Gradle wrapper versions are managed by the generated Android project

Set `ANDROID_HOME` (or `ANDROID_SDK_ROOT`) to the SDK location if Android Studio has not already configured it. On Windows, make sure the SDK `platform-tools` directory is on `PATH` to use `adb`.

## Build and install a debug APK

From this directory:

```powershell
npm ci
npm run android:debug
```

The script builds the React app, synchronizes it into the Capacitor project, compiles the APK, and copies it to:

```text
build-output/LoveGallery-debug.apk
```

Connect an Android phone with USB debugging enabled, then install from PowerShell:

```powershell
adb install -r .\build-output\LoveGallery-debug.apk
```

Alternatively, copy the APK to the phone and open it. Android may ask you to allow installation from that file source.

## Signed release APK

Create a private signing key and keep the keystore and passwords out of source control:

```powershell
keytool -genkeypair -v -keystore love-gallery-release.jks -alias love-gallery -keyalg RSA -keysize 2048 -validity 10000
$env:ANDROID_KEYSTORE_PATH = (Resolve-Path .\love-gallery-release.jks).Path
$env:ANDROID_KEYSTORE_PASSWORD = "<your-keystore-password>"
$env:ANDROID_KEY_ALIAS = "love-gallery"
$env:ANDROID_KEY_PASSWORD = "<your-key-password>"
npm run android:release
```

The signed APK is copied to `build-output/LoveGallery-release.apk`. Back up the keystore securely; future updates must be signed with the same key. Do not commit the keystore or passwords.

## Android behavior and limitations

- Android Photo Picker is used on supported Android versions. The document picker is the fallback on older versions.
- The app stores persistent URI permissions where Android and the chosen media provider allow it. Some providers may grant only temporary access.
- Thumbnails, previews, full-screen images, and video playback use the original URI directly in the WebView; media bytes are not converted to Base64 or blob URLs.
- Android's system Back action navigates the WebView history so open views/overlays can close before the app exits.
- Selecting an item never grants access to the rest of the device gallery.
# Jibeshgram
