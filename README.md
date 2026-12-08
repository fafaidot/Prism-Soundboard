<p align="center">
  <img src="docs/screenshots/hero-banner.png?v=2" alt="Prism Soundboard" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/fafaidot/Prism-Soundboard/releases/latest">
    <img src="https://img.shields.io/github/v/release/fafaidot/Prism-Soundboard?style=flat-square&color=ffffff&labelColor=111114" alt="Latest release" />
  </a>
  <a href="https://github.com/fafaidot/Prism-Soundboard/releases">
    <img src="https://img.shields.io/github/downloads/fafaidot/Prism-Soundboard/total?style=flat-square&color=1c1c23&labelColor=111114" alt="Downloads" />
  </a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%20%2F%2011-1c1c23?style=flat-square&labelColor=111114" alt="Windows 10 / 11" />
  <a href="https://github.com/fafaidot/Prism-Soundboard/issues">
    <img src="https://img.shields.io/github/issues/fafaidot/Prism-Soundboard?style=flat-square&color=1c1c23&labelColor=111114" alt="Issues" />
  </a>
</p>

# Prism

**Prism is a Windows soundboard with instant replay clipping and a phone remote.**

Trigger sounds with global hotkeys while you game, clip the last few seconds of voice chat straight onto your board, save GPU-encoded gameplay replays, and let friends trigger your sounds from a link.

## Features

- Soundboard with per-sound volume, speed, hotkeys, and playback modes (`Overlap`, `Pause`, `Stop`, `Restart`, `Loop`)
- Import audio from YouTube
- Clip the last 5 seconds of audio instantly, including voice chat
- Always-on video replay buffer (15s to 2m) with hardware encoding, saved with one hotkey
- Prism Deck: control your board from your phone
- Share a link so friends can trigger your sounds

<p align="center">
  <img src="docs/screenshots/feature-grid.png?v=2" alt="Prism feature overview" width="100%" />
</p>

---

## Soundboard & Controls

Bind any sound to a global hotkey and play it into Discord or in-game voice chat without tabbing out. Each sound has its own volume, speed, trim points, and playback behavior, plus a single panic key to stop all audio at once.

<p align="center">
  <img src="docs/screenshots/sounds-main.png?v=2" alt="Prism main soundboard window" width="100%" />
</p>

---

## Prism Deck (Phone Remote)

Prism Deck lets you trigger sounds from any phone browser without installing a mobile app.

- **On your own phone (same Wi-Fi):** Open the **Remote** button in the bottom bar, turn on Prism Deck, and scan the QR code or open the local Wi-Fi address.
- **Over the internet (for friends):** Toggle on the public share link to generate a temporary tunnel URL you can send to friends.
- **Sharing & revoking access:** Prism Deck uses separate **Owner PIN** and **Friend PIN** codes. You can limit what friends can do (such as blocking Stop All), kick any connected device individually, or regenerate your PIN to disconnect everyone at once.
- **Security:** Nobody can connect unless you turn Prism Deck on and they have your active PIN. Turning off the server or closing Prism shuts down both the local remote and the public link immediately.

<p align="center">
  <img src="docs/screenshots/prism-deck-remote.png?v=2" alt="Prism Deck running on a phone next to the desktop app" width="100%" />
</p>

<p align="center">
  <img src="docs/screenshots/prism-deck-share.png?v=2" alt="Prism Deck share link and PIN dialog" width="100%" />
</p>

---

## Video Replay Buffer

Keep an always-on replay buffer running in the background from **15 seconds up to 2 minutes**. Press `F10` to save the last clip to disk, trim it in-app, or extract its audio straight into your soundboard.

<p align="center">
  <img src="docs/screenshots/video-replay.png?v=2" alt="Prism video replay buffer tab" width="100%" />
</p>

---

## Voice Chat Clipping

You can capture the last 5 to 60 seconds of audio directly into your soundboard with `F9` (or pick a duration from the **Clip** menu in the top bar).

- **What it captures:** Depending on your clip source setting, Prism captures desktop/voice-chat audio (such as Discord), your microphone, or both via Windows WASAPI loopback.
- **Discord & game routing:** To play sounds and clips back into voice chat, select **VB-CABLE Input** as your Virtual Microphone in Prism Settings (a one-click VB-CABLE installer is built in) and choose **CABLE Output** as your Input Device in Discord. Enable **Mute mic** on a sound if you want your live microphone muted while that clip plays so there is no echo.
- **Be upfront with friends:** Let people in your call know if you plan to clip voice chat audio.

<p align="center">
  <img src="docs/screenshots/voice-chat-clipping.png" alt="Voice chat clipping duration menu and playback options" width="100%" />
</p>

---

## Quick Start

**Requirements:** Windows 10 or Windows 11 (64-bit). An NVIDIA (NVENC), AMD (AMF), or Intel (QSV) GPU is recommended for hardware video replay; Prism falls back to CPU encoding (`x264`) if none is available.

1. Download the latest installer (`Prism Soundboard Setup.exe`) from the [Releases page](https://github.com/fafaidot/Prism-Soundboard/releases/latest).
2. Run the installer and launch **Prism**.
3. Open **Settings**, install/select **VB-CABLE** as your virtual mic, and pick your physical microphone and headphones.
4. Click **Add sound** to import an audio file or pull a clip from YouTube, then bind a hotkey.

---

## Default Hotkeys

All shortcuts can be changed in **Settings → Hotkeys**.

| Shortcut | Action |
| --- | --- |
| `Escape` | Stop all playing sounds (panic key) |
| `F8` | Toggle in-game overlay |
| `F9` | Save instant audio clip (default 5s) |
| `F10` | Save video replay clip (default 30s) |
| Custom per sound | Trigger or stop an individual sound |

---

## FAQ & Known Limitations

- **Does Prism run on macOS or Linux?** No. Prism is Windows-only because it relies on Win32 low-level keyboard hooks, WASAPI loopback, Windows Graphics Capture, and VB-CABLE.
- **Do I need VB-CABLE?** Only if you want to pipe sounds into Discord or games as a microphone. Local playback through your headphones works without it.
- **Do I need an NVIDIA GPU for video replay?** No, but hardware encoding (NVENC, AMF, or Quick Sync) uses much less CPU than the `x264` software fallback.
- **Does the Prism Deck link stay online when I close the app?** No. The remote server and tunnel run locally on your PC and stop as soon as you turn them off or quit Prism.

---

## Tech & License

Built with Electron, React, TypeScript, Tailwind CSS, Web Audio API, and C# Win32/WASAPI/WGC helpers.

- [Report a bug or request a feature (Issues)](https://github.com/fafaidot/Prism-Soundboard/issues)
- [Contributing & Development](https://github.com/fafaidot/Prism-Soundboard/pulls) — run `npm install`, `npm run dev` to develop, or `npm run dist` to package the Windows installer.
- License: See repository license terms in [package.json](package.json).
