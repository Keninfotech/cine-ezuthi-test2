# Cine Ezhuthu — native tablet app (iPad · Android tablets)

The same React app, packaged with **Capacitor 7** as an installed app for **iPad + Apple Pencil**
and **Android tablets + S Pen / active stylus**. It opens on a full-page, legal-pad style
notepad where you write directly with the pen.

| | Web / PWA | Tablet app |
|---|---|---|
| Handwriting recognition | Browser engine or online service | **Google ML Kit Digital Ink, on the device, offline** |
| Dictation (speech → text) & read-aloud (text → speech) | Yes | **Removed** |
| Screenplay editor, Writing Ladder, cards, characters, transliteration | Yes | Yes |
| Exports (PDF, Word, Fountain, CSV) | Browser download / print | **Saved to Files / Documents + share sheet; native print sheet for PDF** |
| Storage | IndexedDB in the browser | IndexedDB inside the app (no cloud) |

## What is in this folder

| Path | What it is |
|---|---|
| `capacitor.config.ts` | App id `com.cineezhuthu.app`, name, edge-to-edge web view settings |
| `.env.tablet` | `VITE_TABLET=1` — the tablet build leaves out dictation and read-aloud |
| `src/lib/platform.ts` | `isNativeApp()`, `speechEnabled()` |
| `src/native/mlkitInk.ts` | JavaScript side of the `MLKitDigitalInk` plugin |
| `src/lib/recognizer.ts` | Uses ML Kit first inside the app |
| `src/editor/TabletPageWriter.tsx` | Full-page pen writing: **Ink → Text** or **Keep ink** mode, pressure + tilt, scratch-out |
| `src/editor/HandwritingModels.tsx` | Settings → download each language's handwriting model |
| `android/app/src/main/java/com/cineezhuthu/app/MLKitDigitalInkPlugin.java` | Android plugin (ML Kit + print) |
| `ios/App/App/MLKitDigitalInkPlugin.swift` | iOS plugin (ML Kit + AirPrint) |
| `ios/App/App/CineBridgeViewController.swift` | Registers the iOS plugin |

## Handwriting: how offline works

1. The first time a language is used (or from **Settings → Handwriting models → Download**), the
   app downloads that language's ML Kit model, about 20 MB. **This one step needs internet.**
2. From then on, recognition runs entirely on the tablet — airplane mode is fine.
3. Languages: Malayalam `ml`, Tamil `ta`, Telugu `te`, Kannada `kn`, Hindi `hi`, Odia `or`, English `en-US`.

## Writing on the notepad

- **Pen writes, fingers scroll.** Only `pointerType === 'pen'` draws, so a resting palm or wrist
  never leaves marks.
- **Ink → Text**: pause for about a second and the handwriting becomes a formatted screenplay
  element (scene heading, character, dialogue, parenthetical, transition, action — from what you
  wrote and where on the page you wrote it). Tap a candidate above it to correct.
- **Keep ink**: handwriting stays on the page as ink, saved with the scene (drafts, storyboard
  sketches, margin notes). It moves with the scene when text above it changes.
- **Scratch-out**: zig-zag across ink to delete it, in either mode.
- **⌨️ Type** switches to keyboard writing (on-screen or Bluetooth keyboard, with
  Manglish/Tanglish transliteration).

---

## 1. One-time setup

On any computer:

- Node.js 20 or newer, then in this folder: `npm install`

For **Android** (Windows, macOS or Linux):

- Android Studio (includes the JDK 21 that Gradle needs, and the Android SDK)
- In Android Studio → SDK Manager: Android SDK Platform 35

For **iPad** (macOS only):

- Xcode 16 or newer
- CocoaPods: `sudo gem install cocoapods` (or `brew install cocoapods`)
- An Apple Developer account for installing on a real iPad / TestFlight / App Store

## 2. Build the web part and copy it into the native projects

```bash
npm run cap:sync        # = npm run build:tablet && npx cap sync
```

Run this every time you change the web code (anything under `src/`).
On a Mac, `cap sync` also runs `pod install`, which downloads Google ML Kit for iOS.

## 3. Android tablet → `.apk`

```bash
npm run cap:android     # opens the android/ folder in Android Studio
```

In Android Studio: **Build → Build App Bundle(s) / APK(s) → Build APK(s)**.
The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk` — copy it to
the tablet and install it (allow "Install unknown apps").

From the command line instead (Windows: use Android Studio's JDK):

```powershell
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
npm run android:apk
```

**Play Store release**: create a signing key once (Android Studio → Build → Generate Signed
App Bundle), then `npm run android:release` builds `android/app/build/outputs/bundle/release/app-release.aab`.
The manifest limits installs to tablets (smallest width 600 dp).

## 4. iPad → `.ipa`

```bash
npm run cap:sync
npm run cap:ios         # opens ios/App/App.xcworkspace in Xcode
```

In Xcode:

1. Select the **App** target → **Signing & Capabilities** → choose your Team.
2. Pick your iPad (connected by cable) or an iPad simulator, press **Run** (⌘R).
3. For TestFlight / App Store: **Product → Archive**, then **Distribute App**. Xcode exports the `.ipa`.

The app is iPad-only (iPadOS 15.5+, needed by ML Kit) and supports landscape first, with portrait.

## 5. Quick checks after installing

- Settings → **Handwriting models** → Download Malayalam (or your language) → ✓ Ready offline.
- Turn on airplane mode, open a script, write a word with the pen, pause → it becomes text.
- Switch the toolbar to **Keep ink**, write, close and reopen the app → the ink is still there.
- Export → PDF opens the print sheet (Save to Files / Save as PDF); Fountain and CSV appear in
  Files → On My iPad → Cine Ezhuthu (Android: Documents/Cine Ezhuthu) and the share sheet opens.

## Notes

- **Voice memos** on scenes (recording audio notes) are kept; they are not speech recognition.
  The microphone permission text says so.
- **Translation** of a whole script still needs the internet; everything else works offline.
- Web build is unchanged: `npm run build` still includes dictation and read-aloud for browsers.
