# HEALIX Android & Firebase Setup Guide

## Architecture Summary
- **Web & Render Backend:** Next.js `16.4.6` (`npm run build` / `npm run start`) + Express `5.3.0` (`server/index.ts`) + MongoDB Atlas.
- **Android Mobile Wrapper:** Capacitor `9.x` (`capacitor.config.ts`) with `appId: com.healix.health`, `appName: HEALIX`, and `webDir: out` built via `npm run cap:sync`.
- **Authentication:** Email/Password JWT + Firebase Authentication (Google Sign-In & `+91` Indian SMS OTP) verified server-side via `firebase-admin` (`POST /api/auth/firebase`, `POST /api/auth/firebase/link`).

---

## 1. Firebase Configuration (Required for Google Sign-In & Real `+91` SMS OTP)
1. Create a Firebase project in the [Firebase Console](https://console.firebase.google.com/).
2. Enable **Authentication -> Sign-in method**:
   - **Google** (add your support email and download OAuth config).
   - **Phone** (real SMS OTP delivery; for testing numbers without SMS charges, add test numbers under Phone Auth settings).
3. **Web App Keys:** Register a Web App in Firebase and copy the config values into `.env` (or Render Environment Variables):
   - `NEXT_PUBLIC_FIREBASE_API_KEY`
   - `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
   - `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
   - `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
   - `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
   - `NEXT_PUBLIC_FIREBASE_APP_ID`
4. **Android App (`com.healix.health`):**
   - Register an Android App in Firebase with package name `com.healix.health`.
   - Add your **SHA-1** and **SHA-256** signing fingerprints (from `~/.android/debug.keystore` for debug, and your release keystore / Play App Signing key for Play Store) — required for Google Sign-In and Android Phone SMS verification.
   - Download `google-services.json` and place it at:
     `android/app/google-services.json`
5. **Backend Service Account (`firebase-admin`):**
   - Go to **Project Settings -> Service Accounts -> Generate new private key**.
   - Set `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` (or `FIREBASE_SERVICE_ACCOUNT_JSON`) in `.env` and Render Environment Variables. **Never commit service account keys or expose them in `NEXT_PUBLIC_*` vars.**

---

## 2. Building & Running on Android Studio

### Prerequisites (Install on your local computer)
1. **Java JDK 21** (required by Capacitor 9 / Android Gradle).
2. **Android Studio** + **Android SDK** (SDK Platform 35+ & Android Build Tools).

### Sync Web Code to Android
1. Point mobile builds at your live backend API URL before building `out/`:
   - For Android Emulator testing against local `npm run start`: `NEXT_PUBLIC_API_BASE_URL=http://10.0.2.2:4000`
   - For physical phone / production APK: `NEXT_PUBLIC_API_BASE_URL=https://your-render-service.onrender.com`
2. Build static export and sync native plugins:
   ```bash
   npm run cap:sync
   ```
3. Open Android Studio:
   ```bash
   npx cap open android
   ```

### Generate Development APK & Play Store App Bundle (AAB)
- **Debug APK (for direct phone testing):**
  In Android Studio: **Build -> Build Bundle(s) / APK(s) -> Build APK(s)**, or from `android/`:
  ```bash
  ./gradlew assembleDebug
  ```
  Output: `android/app/build/outputs/apk/debug/app-debug.apk`
- **Release Android App Bundle (`.aab` for Google Play Store):**
  1. Set `allowMixedContent: false` in `capacitor.config.ts` and point `NEXT_PUBLIC_API_BASE_URL` to your HTTPS production API URL before `npm run cap:sync`.
  2. In Android Studio: **Build -> Generate Signed Bundle / APK -> Android App Bundle** using your upload keystore, or configure `signingConfigs.release` in `android/app/build.gradle` and run:
     ```bash
     ./gradlew bundleRelease
     ```
  Output: `android/app/build/outputs/bundle/release/app-release.aab`
