# Third-Party Licenses, Privacy & Commercial Readiness

## 1. Dependency & Font Licensing

All dependencies added or bundled in Cine Ezhuthu (Scenoraa) are permissively licensed for commercial distribution:

| Component | License | Commercial Use | Purpose |
| :--- | :--- | :---: | :--- |
| **Capacitor (`@capacitor/core`, `android`, `ios`, `filesystem`, `share`)** | MIT | ✅ Allowed | Native iPadOS & Android container |
| **Google ML Kit Digital Ink Recognition** | Google APIs Terms of Service / Apache 2.0 (SDK wrappers) | ✅ Allowed | On-device handwriting recognition |
| **Noto Sans (Malayalam, Tamil, Telugu, Kannada, Devanagari, Oriya)** | SIL Open Font License (OFL 1.1) | ✅ Allowed | Offline Indic script rendering & PDF export |
| **Courier Prime & Inter** | SIL Open Font License (OFL 1.1) | ✅ Allowed | Screenplay & UI typography |
| **React, Vite, TypeScript, idb** | MIT / Apache-2.0 / ISC | ✅ Allowed | Frontend framework & IndexedDB storage |

---

## 2. Google ML Kit Digital Ink Privacy & Telemetry Notes

- **Zero Content Upload:** All Digital Ink stroke recognition (`recognize()`) executes **100% locally on the device** once the language model (~19–22 MB per language) is downloaded. Handwritten screenplay strokes, character names, and dialogue are **never** uploaded to Google servers during recognition.
- **Model Downloads:** Only initial model downloads (`RemoteModelManager.download()` / `ModelManager.download()`) require an internet connection to fetch official ML Kit model binaries from Google's CDN.
- **ML Kit SDK Diagnostic Telemetry:** Google ML Kit libraries include standard Firebase/ML Kit diagnostic logging (e.g., model download success/failure, inference latency metrics) governed by Google's ML Kit Terms & Privacy documentation. No user-authored handwriting strokes or screenplay text are included in SDK diagnostics.
- **Offline Privacy Default:** In both the native tablet app and the web/PWA build, `pickRecognizer(lang, allowOnline)` defaults `allowOnline = false` so strokes never leave the device silently without explicit user opt-in.

---

## 3. Build & Deployment Commands

### Prerequisites
- **Node.js 20+** and **npm**
- **Android (Windows / macOS / Linux):** Android Studio with Android SDK Platform 35 and JDK 17+
- **iOS / iPadOS (macOS only):** Xcode 15+, CocoaPods (`gem install cocoapods`), and an Apple Developer account for device/App Store signing

### Common Commands
```bash
# 1. Install dependencies
npm install

# 2. Run development server (browser)
npm run dev

# 3. Run unit & integration tests
npm test

# 4. Build tablet web bundle & sync Android + iOS Capacitor projects
npm run cap:sync
```

### Android Tablet (Windows / macOS)
```bash
# Open in Android Studio
npm run cap:android

# Build debug APK from CLI
npm run android:apk

# Build release Android App Bundle (.aab) for Play Store
npm run android:release
```

### Apple iPad (macOS + Xcode)
```bash
# Install CocoaPods dependencies (first time or after Podfile updates)
cd ios/App && pod install && cd ../..

# Open in Xcode
npm run cap:ios
```
In Xcode:
1. Select the **App** target → **Signing & Capabilities** → select your Development Team.
2. Connect a physical iPad via USB (or select an iPad Simulator) and press **Run (`⌘R`)**.
3. For App Store submission: **Product → Archive** → **Distribute App → App Store Connect**.
