# GMS MCD ERP — Android Trusted Web Activity (TWA)

Installable Android wrapper for the deployed **GMS MCD ERP** PWA (`https://gms-mcd.vercel.app/`).

- **App Name:** `GMS MCD ERP`
- **Short Label:** `MCD ERP`
- **Package ID (`applicationId`):** `com.gms.mcderp`
- **Origin:** `https://gms-mcd.vercel.app`
- **Display Mode:** Standalone (fullscreen TWA after Digital Asset Links verification)
- **Technology:** Official Google `androidbrowserhelper:2.5.0` Trusted Web Activity (Bubblewrap-compatible)
- **Local PC Requirements:** **None** — built in the cloud using GitHub Actions (`.github/workflows/build-android-apk.yml`)

---

## 1. One-Time Release Signing Key Setup (Do Once — Never Lose It!)

To allow **future APK updates** on Android phones without uninstalling, every release APK must be signed with the **same** release keystore.

On any machine with JDK `keytool` (or using a temporary GitHub Codespace / trusted admin PC — **never commit the keystore!**):

```bash
keytool -genkeypair -v \
  -keystore gms-mcd-erp-release.keystore \
  -alias gms-mcd-erp \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000
```

Save the `.keystore` file and both passwords in your organization's secure password manager / vault (NOT in Git!).

Convert the keystore to a single-line Base64 string:

```bash
# Linux / macOS
base64 -w 0 gms-mcd-erp-release.keystore > keystore.b64

# Windows PowerShell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("gms-mcd-erp-release.keystore")) | Set-Content keystore.b64 -NoNewline
```

Delete `keystore.b64` after copying it into GitHub Secrets.

---

## 2. Configure GitHub Actions Secrets

In your GitHub repository: **Settings -> Secrets and variables -> Actions -> New repository secret**

| Secret Name | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | Single-line Base64 contents of `gms-mcd-erp-release.keystore` |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | `gms-mcd-erp` (or your chosen alias) |
| `ANDROID_KEY_PASSWORD` | Key password (same as keystore password if PKCS12) |

---

## 3. Build & Download the APK via GitHub Actions

1. Push the repository changes (after owner approval).
2. Open **GitHub -> Actions -> Build GMS MCD ERP Android APK**.
3. Click **Run workflow**:
   - `build_type`: `release` (requires the 4 secrets above) or `debug` (testing only, not for production distribution)
   - `version_name`: `1.0.0`
   - `version_code`: `1` (must strictly increase for every future update: `2`, `3`, ...)
4. When the workflow completes, open the run summary and download the artifact:
   - Release: `gms-mcd-erp-android-release-v1.0.0-c1` -> contains **`GMS-MCD-ERP-android.apk`** and **`assetlinks.json`**
   - Debug: `gms-mcd-erp-android-debug-v1.0.0-c1` -> contains **`GMS-MCD-ERP-android-debug.apk`** and **`assetlinks-debug.json`**

---

## 4. Enable Fullscreen Standalone Mode (Digital Asset Links)

1. From the GitHub Actions run summary (or downloaded `assetlinks.json`), copy the **actual release certificate SHA-256 fingerprint** (`AA:BB:CC:...`, 32 colon-separated hex bytes).
2. In **Vercel -> Project Settings -> Environment Variables**, add:
   - Name: `ANDROID_TWA_SHA256_FINGERPRINT`
   - Value: `<YOUR_ACTUAL_RELEASE_SHA256_FINGERPRINT>`
   - Environment: Production (and Preview if testing preview)
   *(For future key rotation, supply comma-separated fingerprints.)*
3. Redeploy the Vercel app so `https://gms-mcd.vercel.app/.well-known/assetlinks.json` serves HTTP `200 application/json` containing `com.gms.mcderp` and your real fingerprint.
4. Confirm in any browser that opening `https://gms-mcd.vercel.app/.well-known/assetlinks.json` does **not** redirect to `/login`.

> Until the real fingerprint is deployed, the route safely returns `[]` (no fake placeholders). The APK still works in Custom Tabs fallback mode until Digital Asset Links verifies.

---

## 5. Direct Android Installation (No Google Play Required)

1. Download **`GMS-MCD-ERP-android.apk`** onto the Android device.
2. Tap the APK file in **Files** or **Downloads**.
3. If prompted, allow **Install unknown apps** for that app.
4. Tap **Install**, then open **GMS MCD ERP** (`MCD ERP` on the home screen).

---

## 6. Future Updates

- **Website / ERP UI / business logic / PWA updates:** Deployed normally to Vercel — Android users receive them automatically with **zero** new APK needed.
- **Native wrapper updates (icon, URL, splash, SDK target):** Run the GitHub Actions workflow with the **same** keystore secrets and `com.gms.mcderp`, increasing `version_code` (e.g. `2`, `3`, ...) and `version_name` (e.g. `1.0.1`, `1.1.0`). Installing the new APK updates in place without wiping Chrome/TWA IndexedDB data.
