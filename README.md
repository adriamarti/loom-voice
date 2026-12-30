# LoomVoice

Real-time macOS voice translator for live meetings (Google Meet, Microsoft Teams, Zoom) powered by **Gemini Live API**. Speak naturally in your own language and route the translated voice straight into any meeting app as a virtual microphone.

> **Personal use only:** This repository is strictly for personal, non-commercial, local use. Commercial use, resale, and offering it as a service to third parties are prohibited. See [License](#license) for details.

> **Current status:** LoomVoice currently supports **Google Gemini Live** models (Bring Your Own Key via macOS Keychain) and outgoing voice translation on macOS. Support for additional AI providers/models, incoming speech translation, and a native AudioDriverKit virtual mic are on the roadmap.

## Features

- **Real-time speech-to-speech translation** across 37 languages, with live mid-call language switching and one-click language swap (`⇄`) without disconnecting your meeting.
- **Simultaneous streaming & voice replication** with `gemini-4-live-translate`, plus selectable Gemini Live models and 8 bundled voice previews (`Kore`, `Puck`, `Charon`, `Fenrir`, `Aoede`, `Leda`, `Orus`, `Zephyr`).
- **Low-latency virtual microphone routing (macOS)** using dual independent `AudioContext` pipelines (`16 kHz` PCM capture → `24 kHz` PCM playback) and click-free `15 ms` crossfades between **Translate**, **Bypass** (`⌘⇧B`), and **Mute** (`⌘⇧M`).
- **Flexible turn-taking (VAD):** Simultaneous chunking, Server VAD, and Push-to-Talk.
- **Floating HUD Overlay (`⌘⇧O`) & macOS Tray:** Dual live transcript (original + translated) and instant mode switching above your meeting window.
- **Custom Domain Glossary:** Inject product names, acronyms, and technical jargon directly into the interpreter context.
- **Local Keychain security (BYOK):** Your Gemini API Key is encrypted locally using Electron `safeStorage` (macOS Keychain) and never exposed to the renderer process.
- **12 UI Languages:** English, Español, Català, Français, Deutsch, Português, Italiano, Русский, 简体中文, हिन्दी, 日本語, and العربية (with automatic RTL layout support).

## Tech Stack

- **Desktop:** Electron 35 + `electron-vite` + `electron-builder`
- **Frontend:** React 19, TypeScript, Zustand
- **Design System & Styling:** [`@floogic/ui`](https://www.npmjs.com/package/@floogic/ui) + StyleX (`@stylexjs/stylex`)
- **Audio Engine:** Web Audio API + custom `AudioWorkletProcessor`s + `setSinkId()`
- **AI SDK:** `@google/genai` (Gemini Live `BidiGenerateContent`)
- **Package Manager & Tests:** Yarn 4, Vitest

## Prerequisites (macOS)

1. **Node.js** 20+, **Yarn 4** (`corepack enable`), and **Xcode Command Line Tools** (to compile the native macOS audio driver and process tap helper)
2. A **Google AI Studio API Key** ([get one here](https://aistudio.google.com/api-keys))

## Getting Started

```bash
git clone https://github.com/adriamarti/loom-voice.git
cd loom-voice
yarn install
yarn dev
```

### Quick Setup in the App

1. Open **Translator Settings** and save your Gemini API Key (stored encrypted in macOS Keychain).
2. Open **Audio**, click **Install LoomVoice driver** (1-click native macOS HAL driver), and verify your physical microphone is selected as input and **LoomVoice** as virtual output.
3. In Google Meet, Microsoft Teams, or Zoom, choose **LoomVoice** as your microphone.
4. Click **Start translation** and speak normally. Use **Bypass** (`⌘⇧B`) anytime to pass your original voice through directly, or **Mute** (`⌘⇧M`) to silence the virtual mic.

## Scripts

| Command | Description |
| --- | --- |
| `yarn dev` | Launch LoomVoice in development mode with hot reload |
| `yarn build` | Run TypeScript checks (`node` + `web`) and build production bundles |
| `yarn test` | Run unit and integration test suites (Vitest) |
| `yarn typecheck` | Run TypeScript typechecking for main, preload, and renderer |
| `yarn voices:generate` | Generate/update bundled `.m4a` voice preview clips (`GEMINI_API_KEY=... yarn voices:generate`) |
| `yarn dist:mac` | Package a macOS `.dmg` installer |

## Contributing

LoomVoice is a public repository and community contributions are welcome!

- **Issues & Discussions:** Anyone can open bug reports, feature requests, or questions via [GitHub Issues](https://github.com/adriamarti/loom-voice/issues).
- **Pull Requests:** Anyone can fork the repository and submit Pull Requests targeting `main`.
  1. Fork the repo and create a feature branch (`git checkout -b feat/my-feature`).
  2. Make sure tests and builds pass (`yarn test && yarn build`).
  3. Open a Pull Request describing your changes clearly.
- **Merge Policy:** Only the repository owner (`@adriamarti`) can approve and merge Pull Requests into `main`. Direct pushes to `main` are restricted.

## License

Copyright © 2026 Adria Marti Blasco (`@adriamarti`). **Personal Use Only — Non-Commercial.**

- **Allowed:** Viewing, downloading, compiling, modifying, and running LoomVoice **locally for personal, non-commercial use**, as well as submitting contributions (Issues/PRs) to this repository.
- **Not allowed:** Any commercial use, selling/reselling/sublicensing, bundling in paid products, or hosting/offering LoomVoice (original or modified) as a service to third parties (SaaS, managed service, API, client deliverable, etc.) without prior written permission.

See the full terms in [LICENSE](./LICENSE).
