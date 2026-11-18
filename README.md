# Cine Ezhuthu (സിനി എഴുത്ത്)

### Your handwriting. Your language. Your screenplay.

Cine Ezhuthu is an offline-first, pen-first screenplay writing application designed for Malayalam and Tamil writers.

Write naturally using an Apple Pencil, Samsung S Pen, stylus or keyboard. Your handwriting is converted into editable text in the same language and automatically formatted into a professional screenplay.

**Malayalam in. Malayalam out. Tamil in. Tamil out.**

No translation. No unnecessary typing. Just your story.

## Overview

Cine Ezhuthu bridges the gap between traditional handwriting and digital screenwriting by combining handwriting recognition, native-language transliteration and intelligent screenplay formatting.

Built as an installable Progressive Web App (PWA), it works across tablets, laptops and touch-enabled devices.

## Features

### Handwriting Recognition
- Handwriting-to-text conversion for Malayalam and Tamil.
- Pressure-sensitive pen input and palm rejection where supported.
- Automatic recognition with correction suggestions.
- Scratch-out gestures for erasing.
- Mixed-language handwriting support.

### Native Language Support
- Manglish to Malayalam transliteration.
- Tanglish to Tamil transliteration.
- Offline phonetic conversion.
- English and regional languages within the same script.

### Screenplay Editor
- Automatic screenplay formatting.
- Scene headings, action, character, dialogue, parentheticals and transitions.
- Keyboard shortcuts and intelligent element navigation.
- Character and location autocomplete.
- Character consistency checking.

### Scene Management
- Scene navigator with drag-and-drop reordering.
- Visual index-card board.
- Scene-specific notes, photographs and voice recordings.
- Handwritten annotations and storyboard sketches.

### Script Tools
- Automatic page and scene-length estimation.
- Dialogue language identification.
- Find and replace.
- Spell checking and undo/redo.
- Version history and automatic backups.

### Export and Sharing
- PDF with Malayalam and Tamil font support.
- Word-compatible DOC export.
- Fountain format for professional screenplay software.
- CSV production breakdown.
- WhatsApp sharing.

### Offline and Privacy
- Installable Progressive Web App.
- Local storage using IndexedDB.
- Automatic saving.
- Offline application access.
- AES-256-GCM encrypted backups.
- No mandatory application backend.

## Technology Stack

| Component | Technology |
|---|---|
| Frontend | React, TypeScript |
| Styling | CSS |
| Application | Progressive Web App |
| Database | IndexedDB |
| Offline support | Service Workers |
| Handwriting | W3C Handwriting Recognition API |
| Online recognition | Google handwriting service |
| Encryption | AES-256-GCM, PBKDF2 |
| Fonts | Noto Malayalam and Tamil |
| Testing | Vitest, Playwright |
| Future native support | Capacitor, ML Kit Digital Ink |

## Handwriting Recognition

Cine Ezhuthu uses a modular recognition architecture with interchangeable engines.

- **On-device:** W3C Handwriting Recognition API where supported.
- **Online fallback:** Google handwriting service (optional).
- **Planned:** Google ML Kit Digital Ink for native Android and iOS applications.

The current online recognition integration requires an internet connection. Fully offline native handwriting recognition is part of the roadmap.

## Getting Started

### Prerequisites
- Node.js
- npm
- Modern web browser

### Installation

```bash
git clone https://github.com/YOUR_USERNAME/cine-ezhuthu.git

cd cine-ezhuthu

npm install
```

### Run locally

```bash
npm run dev
```

Open `http://localhost:5173`.

### Production build

```bash
npm run build
```

The production files will be generated in the `dist/` directory.

### Run tests

```bash
npm test
npm run test:e2e
```

## Project Structure

```text
cine-ezhuthu/
├── src/
│   ├── lib/
│   │   ├── translit.ts
│   │   ├── screenplay.ts
│   │   ├── exporters.ts
│   │   ├── backup.ts
│   │   ├── recognizer.ts
│   │   ├── ink.ts
│   │   └── db.ts
│   │
│   └── editor/
│       ├── Editor.tsx
│       ├── ScriptPage.tsx
│       ├── HandwritingPad.tsx
│       ├── Scenes.tsx
│       └── Dialogs.tsx
│
├── public/
│   └── sw.js
│
├── e2e/
│   └── app.spec.ts
│
└── package.json
```

## Roadmap

| Feature | Status |
|---|---|
| Malayalam and Tamil support | V1 |
| Handwriting recognition | V1 |
| Native-language transliteration | V1 |
| Screenplay editor | V1 |
| Scene and character management | V1 |
| PDF, DOC and Fountain exports | V1 |
| Encrypted backups | V1 |
| Native Android and iOS apps | Planned |
| Fully offline ML Kit recognition | Planned |
| Telugu and Kannada support | Planned |
| Live cloud synchronization | Planned |

## Vision

Cine Ezhuthu aims to make digital screenwriting accessible to regional-language filmmakers.

Writers should be able to think, write and create in their own language without adapting to English-first writing tools.

**Built for storytellers who write in their own language.**

---

**Project:** Cine Ezhuthu – സിനി എഴുത്ത്  
**Category:** AI-assisted Screenwriting  
**Languages:** Malayalam and Tamil  
**Platform:** Progressive Web App  
**Version:** V1

## New in this update

* **Fixed phonetic typing (Manglish / Tanglish)** — doubled consonants and context rules (ningal → നിങ്ങൾ,
  kadal → കടൽ, kochi → കൊച്ചി, enge → எங்கே, vendaam → வேண்டாம்), bigger everyday + film-set word lists,
  and loanwords (cinema → സിനിമ, phone → ഫോൺ).
* **Works with phone keyboards** — conversion now follows the text instead of key codes, so it works with
  Gboard, SwiftKey, Samsung and iOS keyboards (which report keys as "Unidentified"); IME composition is
  respected; Backspace-to-undo works on Android; pasted text is fully converted.
* **Dictation (speech → text)** in 40 languages from every writing stage (🎙 Dictate), with optional
  translate-into-script-language.
* **Voice & Translate tool** — type, paste or dictate in any language, translate, listen, and insert.
* **Read-aloud fixes** for Chrome's 15 s cut-off, Android pause/resume and iOS gesture unlock.
* **Cross-platform fixes** — real safe-area insets (notch/home bar), no iOS zoom-on-focus, full offline
  precache, Python dev-server crash fix on macOS/Linux.

See [PLATFORMS.md](PLATFORMS.md) for PC / Android / iOS install and support details.
