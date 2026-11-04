# Cine Ezhuthu — iPad & Apple Pencil Guide

## 1. Overview & Objectives

Cine Ezhuthu is an offline-first, pen-first screenplay editor tailored for Malayalam, Tamil, Telugu, and Kannada screenwriters and filmmakers.

This document details the architectural adaptations, UX enhancements, touch interactions, and native integration pathways implemented to make Cine Ezhuthu a top-tier writing experience on Apple iPad (iPadOS 17+, Safari, Home Screen PWA, and Capacitor iOS builds) using Apple Pencil and finger touch.

---

## 2. Summary of Changes

### 2.1 Responsive Layout & Viewport Adaptations
- **100dvh & Dynamic Viewport Height (`--vv-height`)**: Replaced fragile viewport units with dynamic visual viewport tracking. On iPadOS, when the onscreen keyboard slides up, `--vv-height` and `--vv-offset-top` adapt automatically to prevent the active input, candidate bar, and handwriting pad from being covered.
- **Safe Area Insets**: Integrated `env(safe-area-inset-top)`, `env(safe-area-inset-bottom)`, `env(safe-area-inset-left)`, and `env(safe-area-inset-right)` across the top navigation bar, floating toolbars, slide-over drawers, and bottom status bar to account for the Home Indicator bar, dynamic island/notch, and rounded display corners.
- **Adaptive Breakpoints**:
  - **$\ge 1024\text{px}$ (Landscape — iPad Pro 11", iPad Pro 13", iPad Air)**: Docked side-by-side three-pane layout (Scene Navigator $\leftrightarrow$ Screenplay Page $\leftrightarrow$ Scene Notes / Cards).
  - **$744\text{px} - 1023\text{px}$ (Portrait — iPad 10th Gen, iPad mini)**: The Scene Navigator and Scene Panel transform into slide-over touch drawers with backdrop blur and touch dismiss overlays, preserving a readable screenplay column ($\ge 600\text{px}$) with optical auto-scaling (`clamp(0.85, 92vw / 760px, 1)`).
  - **$\le 560\text{px}$ (iPad Split View 1/3, Slide Over $\sim 320\text{px}$)**: Ultra-compact single-column mode where side panels tuck behind slide-over toggles, action buttons wrap cleanly, and essential operations remain accessible within 1–2 taps without horizontal scrolling.
- **Topbar "More (•••)" Menu**: Consolidated secondary actions (Characters, Check, Versions, HWR Lab) into a clean modal menu on compact viewports while keeping primary writing actions (Undo/Redo, Element toggles, Pen pad, Export) instantly accessible.

### 2.2 Touch Targets & Touch Reordering
- **44×44pt Minimum Touch Targets**: Under `@media (pointer: coarse)`, every interactive element (navigation grips, scene selectors, candidate pills, toolbar buttons, audio controls) meets Apple Human Interface Guidelines ($\ge 44\times 44\text{pt}$) with comfortable finger spacing.
- **16px Input Font Size**: Ensured all text inputs, textareas, and contenteditable elements specify `font-size: 16px` or larger to prevent Safari's intrusive auto-zoom behavior on focus.
- **Fast Touch Interaction**: Added `touch-action: manipulation` across buttons to eliminate the 300ms double-tap-to-zoom latency in WebKit.
- **Pointer Capture Reordering**:
  - Drag grips on scene items and cards now use `setPointerCapture` and `releasePointerCapture` with `touch-action: none` so scrolling gestures never hijack card or scene dragging.
  - Added non-drag tap alternatives: dedicated Move Up ($\blacktriangle$) and Move Down ($\blacktriangledown$) buttons for accessible, single-tap reordering without requiring drag gestures.
  - Implemented viewport edge auto-scrolling during card drag operations.

### 2.3 Apple Pencil & Handwriting Engine
- **Stroke Capture & Palm Rejection**:
  - `InkCanvas.tsx` inspects `e.pointerType === 'pen'`. Once pen input is detected, accidental finger touches are ignored (configurable in Settings via "Pen only mode").
  - Pressure-sensitive ink rendering using `e.pressure` and high-frequency `getCoalescedEvents()`.
  - Pencil hover states on iPad Pro (M2 / M4) are handled without accidental stroke generation or click triggering.
- **On-Screen Eraser & Undo-Stroke**:
  - Added visible, dedicated on-screen Undo Stroke and Clear Pad buttons directly beside the canvas, providing a fast physical alternative to double-tap gestures.
- **Pad Layout Ergonomics**:
  - Adjustable pad height toggle (cycling between 180px, 260px, and 340px) to suit personal handwriting sizes.
  - Left-hand / Right-hand mode in Settings, flipping candidate bar and tool positioning to keep hand occlusion minimal.
- **Offline Resilient Queueing**:
  - Safari does not support the Chromium-only W3C Handwriting Recognition API. Online recognition via Google Handwriting IME is used in the browser with explicit user consent.
  - When disconnected, pen strokes are queued safely without data loss. An active `online` event listener automatically submits queued strokes as soon as network connectivity is restored.
  - Live engine status pill (`● Online` vs `○ Offline`) keeps writer informed of connection status.
- **Virtual Keyboard Suppression**:
  - Active fields use `inputMode="none"` during handwriting mode to keep the on-screen software keyboard closed while writing with Apple Pencil.
  - System dictation guidance provided for native iOS multilingual voice input.

### 2.4 Media Recording, Export & PWA Hardening
- **iOS Media Recording**:
  - Safari produces `audio/mp4` or `audio/aac` rather than `audio/webm`. Added progressive MIME type detection (`audio/mp4`, `audio/aac`, `audio/webm`) with fallback handling and inline Safari microphone permission prompts.
- **Native Web Share Integration**:
  - `download()` in `exporters.ts` attempts `navigator.share({ files })` first when invoked via user gesture on mobile WebKit, seamlessly routing exported `.fountain`, `.pdf`, `.html`, or `.json` files to iOS AirDrop, "Save to Files", or Mail.
  - Fallback `<a download>` trigger is preserved for desktop and non-share browsers.
- **PWA Shell & Icons**:
  - 180×180 Apple Touch Icon registered in `index.html`.
  - Full-screen standalone PWA configuration in `manifest.webmanifest`.
  - Non-intrusive "Add to Home Screen" instructions banner for users visiting via standard Safari tab.
  - Cache version incremented to `cine-ezhuthu-v2-ipad` with offline asset precaching.
  - Automatic persistent storage request (`navigator.storage.persist()`) on startup to guard IndexedDB against iOS low-disk space eviction.

---

## 3. Native Capacitor iOS Upgrade Pathway

To provide **100% offline handwriting recognition** on iOS without network requests, Cine Ezhuthu includes a Capacitor bridge configuration:

- Configuration: [`capacitor.config.ts`](file:///c:/Users/Sunith%20K/OneDrive/Documents/projects/cine-ezhuthu/capacitor.config.ts)
- Engine Slot: `capacitorMlKitRecognizer` in [`src/lib/recognizer.ts`](file:///c:/Users/Sunith%20K/OneDrive/Documents/projects/cine-ezhuthu/src/lib/recognizer.ts)

When packaged with Capacitor for the App Store:
1. Google ML Kit Digital Ink Recognition SDK runs locally on iOS.
2. Models for Malayalam (`ml`), Tamil (`ta`), Telugu (`te`), Kannada (`kn`), and English (`en`) are downloaded once onto the device.
3. All stroke recognition runs on-device inside CoreML / Neural Engine with zero latency and full privacy.

---

## 4. Manual Verification Checklist for Physical iPad

Execute the following test battery on a physical iPad running iPadOS 17 or 18:

| # | Category | Test Action | Expected Result | Pass/Fail |
|---|---|---|---|:---:|
| 1 | **Apple Pencil** | Write text with Apple Pencil on the handwriting pad. | Smooth, low-latency, pressure-sensitive strokes; no jagged artifacts. | [ ] |
| 2 | **Palm Rejection** | Rest palm on the lower screen while writing with Apple Pencil. | Only pencil strokes register; palm creates no unintended ink or button presses. | [ ] |
| 3 | **Pad Ergonomics** | Tap the pad height button (180px $\to$ 260px $\to$ 340px) and switch to Left-hand mode in Settings. | Pad expands smoothly; controls shift to left side without obscuring the canvas. | [ ] |
| 4 | **On-Screen Undo** | Draw a stroke, then tap the on-screen Undo Stroke button. | Last stroke immediately disappears without needing to scratch-out. | [ ] |
| 5 | **Multilingual Dictation** | Tap the microphone icon, or switch to iOS onscreen keyboard dictation in Malayalam/Tamil. | Spoken speech converts accurately to screenplay text in the active block. | [ ] |
| 6 | **Audio Notes** | Record a scene voice note in the Scene Panel. | Safari records `audio/mp4` cleanly; playable inline and persists across reloads. | [ ] |
| 7 | **Camera / Photos** | Tap photo attachment in Scene Notes and select "Take Photo" or "Photo Library". | Image uploads and renders within scene notes without crashing or page refresh. | [ ] |
| 8 | **Touch Reorder** | On the Card Board or Scene list, drag cards using handles or tap Move Up / Move Down buttons. | Dragging works without page scroll jitter; non-drag buttons move cards by 1 position. | [ ] |
| 9 | **Share Sheet Export** | Tap Export $\to$ Fountain / PDF $\to$ Share. | iOS native Share Sheet appears; "Save to Files" and "AirDrop" successfully receive file. | [ ] |
| 10 | **Orientation Transition** | Rotate iPad between Landscape and Portrait. | Layout dynamically switches between 3-pane docked and slide-over drawers; no caret loss. | [ ] |
| 11 | **Split View / Slide Over** | Drag another app into Split View (1/2, 1/3) and Slide Over (320px). | Cine Ezhuthu adapts to compact layout; no horizontal scrollbar or clipped actions. | [ ] |
| 12 | **Offline Airplane Mode** | Enable Airplane Mode in Control Center and reload the app. | App opens instantly from Service Worker; IndexedDB scripts remain fully editable. | [ ] |
| 13 | **Home Screen PWA** | In Safari, tap Share $\to$ "Add to Home Screen" $\to$ Open icon from Home Screen. | Launches in standalone mode without Safari URL bar; status bar and safe areas blend cleanly. | [ ] |

---

## 5. Known iOS Platform Limitations & Mitigations

1. **Lack of W3C Handwriting Recognition API in Safari**:
   - *Limitation*: Apple has not implemented `navigator.createHandwritingRecognizer` in WebKit.
   - *Mitigation*: We provide an online Google Handwriting IME fallback with user permission and offline stroke queueing, alongside an App Store Capacitor native path with ML Kit Digital Ink.
2. **iPadOS Scribble Limitations**:
   - *Limitation*: System-level iPadOS Scribble supports English, Chinese, and select Latin scripts, but lacks native support for Malayalam, Tamil, Telugu, and Kannada.
   - *Mitigation*: Cine Ezhuthu's custom handwriting pad provides native Indic script recognition directly within the web app.
3. **Audio MIME Types in WebKit**:
   - *Limitation*: Safari does not support `audio/webm;codecs=opus` recording via MediaRecorder.
   - *Mitigation*: Cine Ezhuthu dynamically selects `audio/mp4` or `audio/aac` on iOS devices.
4. **Safari IndexedDB Eviction Policy**:
   - *Limitation*: Safari may evict website data if device storage runs critically low after 7 days of inactivity if not marked persistent.
   - *Mitigation*: The app calls `navigator.storage.persist()` on boot and presents periodic backup reminders to export screenplay `.fountain` or `.json` backups.

