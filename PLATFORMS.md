# Running Cine Ezhuthu on PC, Android and iPhone/iPad

Cine Ezhuthu is an installable web app (PWA). One build runs on every platform.

| Platform | Install | Phonetic typing | Dictation (speech → text) | Read aloud (text → speech) | Translate |
|---|---|---|---|---|---|
| Windows / macOS / Linux — Chrome or Edge | ⊕ icon in the address bar → *Install* | ✅ | ✅ all listed languages | ✅ (voices depend on the OS) | ✅ online |
| Android — Chrome | ⋮ → *Add to Home screen* / *Install app* | ✅ Gboard, SwiftKey, Samsung | ✅ | ✅ (Settings → Text-to-speech to add voices) | ✅ online |
| iPhone / iPad — Safari | Share → *Add to Home Screen* | ✅ | ✅ via Siri dictation (turn on Settings → General → Keyboard → Enable Dictation) | ✅ (Settings → Accessibility → Spoken Content → Voices) | ✅ online |
| Firefox (any) | — | ✅ | ❌ (Firefox has no speech recognition — the mic is shown disabled) | ✅ | ✅ online |

**HTTPS is required** on phones for the microphone and offline install. Host the `dist/` folder on any HTTPS
static host (GitHub Pages, Netlify, Vercel, Cloudflare Pages, your own server). `localhost` counts as secure on a PC.

## Build

```bash
npm install
npm run build        # → dist/
npm run preview:lan  # serve on your network (http — fine for PC; phones need HTTPS for the mic)
```

## Voice and translation notes

* **Speech-to-text** uses the browser's Web Speech API. Chrome/Edge send audio to Google/Microsoft for
  recognition; Safari uses Apple's dictation. Nothing is recorded or stored by the app.
* **Text-to-speech** uses voices installed on the device. If a language has no voice, the app tells you and
  the browser falls back to its default voice. Long passages are split into sentences so Chrome does not cut
  off after ~15 seconds; pause/resume is emulated on Android where the browser ignores `pause()`.
* **Translation** is optional (the script always stays in its own language unless you insert a translation)
  and uses Google Translate when online. Offline, it falls back to script conversion between Indian scripts and
  says so.

## Native app stores (optional, Capacitor)

`capacitor.config.ts` is included. To wrap the PWA as a native app:

```bash
npm i @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios
npm run build
npx cap add android && npx cap add ios   # iOS needs a Mac with Xcode
npx cap sync && npx cap open android      # or: npx cap open ios
```

Native WebViews do **not** include the Web Speech recognition API (Android WebView and WKWebView), so for
store builds add `@capacitor-community/speech-recognition` and `@capacitor-community/text-to-speech`.
Until then, the PWA install above is the recommended way to get dictation on phones.
