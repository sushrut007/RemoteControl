<div align="center">

# Darpan — Cross-Platform P2P Remote Desktop, Android Screen Control & Audio Mirroring

**Open-source peer-to-peer remote desktop, screen sharing, internal audio forwarding, bidirectional clipboard sync, and file transfer between Windows PC and Android.**

[![Latest Release](https://img.shields.io/github/v/release/sushrut007/RemoteControl?style=flat-square&color=3b82f6)](https://github.com/sushrut007/RemoteControl/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%20x64%20%7C%20Android-27272a?style=flat-square)](#downloads)
[![Desktop](https://img.shields.io/badge/Desktop-C%2B%2B17%20%C2%B7%20Qt%206.8%20%C2%B7%20libdatachannel-18181b?style=flat-square)](#architecture)
[![Mobile](https://img.shields.io/badge/Mobile-Expo%20%C2%B7%20React%20Native%20%C2%B7%20Kotlin-18181b?style=flat-square)](#architecture)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981?style=flat-square)](LICENSE)

[Download Windows & Android](https://github.com/sushrut007/RemoteControl/releases/latest) · [Architecture](docs/ARCHITECTURE.md) · [Build Guide](docs/BUILD.md) · [User Guide](docs/USER_GUIDE.md)

</div>

---

**Darpan** is a lightweight, self-hostable open-source **remote desktop and remote control** suite built for **Windows ↔ Windows**, **Windows ↔ Android**, and **Android → Windows** sessions over **peer-to-peer WebRTC**.

Unlike proprietary tools such as TeamViewer, AnyDesk, or Chrome Remote Desktop, Darpan's signaling server only exchanges room membership, SDP offers/answers, and ICE candidates. All screen frames, internal device audio, mouse/touch/keyboard events, clipboard text & images, and file transfers travel **directly peer-to-peer** over encrypted WebRTC DataChannels.

---

## Key Features

### Control Android Phone from Windows PC (Screen Mirroring + Internal Audio + Input)
- **Full Screen & Single-App Android Mirroring**: Captures Android 10–15+ displays using `MediaProjection` + adaptive `DPJ1` compression with portrait and landscape auto-orientation.
- **Internal Audio Forwarding to PC (`darpan.audio` / `DPA1`)**: Streams Android media and game playback audio (`48000 Hz` PCM via `AudioPlaybackCapture`) directly to your Windows speakers with low-latency WinMM playback.
- **Phone Speaker Mute & Quiet Modes**:
  - **Normal**: Hear audio on both the Android phone and Windows PC.
  - **Quiet (1%)**: Drops the Android media speaker to the lowest audible step (`1%`) while applying smooth AGC gain boost on the forwarded stream so you hear crisp audio on Windows without loud phone playback.
  - **Muted (0%)** & **PC Sound: On / Muted**: Mute the phone remotely or mute Windows playback independently, with automatic original volume restoration on disconnect.
- **Remote Touch, Gestures & Full PC Keyboard Input**: Click, long-press, drag/swipe, mouse wheel scroll, Back/Home/Recents, plus full physical Windows keyboard typing and shortcuts (`Enter`, `Backspace`, `Tab`, `Ctrl+A`, `Ctrl+C`, `Ctrl+V`, `Ctrl+X`, arrow keys, `Home`/`End`) injected via `DarpanAccessibilityService`.
- **Stay-Awake, Lock/Unlock Recovery & Live Status Detection**: Keeps Android awake during active sessions (`FLAG_KEEP_SCREEN_ON` + foreground wake locks), recovers capture after manual lock/unlock, supports seamless **Host Rejoin** from Recent Rooms, and detects paused or locked mobile hosts on Windows.

### Control Windows PC from Android Phone
- **Direct Touch & Trackpad Modes**: Switch between pixel-accurate 1:1 **Direct Touch** (taps, drags, double-tap, long-press right-click, two-finger scroll) and relative **Trackpad** mode with adjustable sensitivity.
- **Virtual Windows Keyboard**: Send standard keys and Windows modifiers (`Ctrl`, `Alt`, `Shift`, `Win`, shortcuts like `Ctrl+C`/`Ctrl+V`).
- **Recent Rooms Quick Reconnect**: Stores recently hosted and joined rooms (with optional saved PIN) for one-tap reconnection.

### Windows Desktop Experience
- **Windows ↔ Windows Remote Control**: Full PC-to-PC screen sharing (Qt, GDI, or optional DXGI Desktop Duplication) and native Win32 mouse/keyboard injection.
- **Detachable Always-on-Top PiP Preview**: Pop any remote view (portrait phone or landscape PC) out into a borderless floating always-on-top window with edge/corner resizing, locked aspect ratio, zero black letterbox bars, and full interactive remote control inside the detached window.

### Bidirectional Smart Clipboard Sync & P2P File Transfer
- **Smart Clipboard Sync (Text & Images)**: Automatically syncs copied text and PNG images in both directions across Windows and Android. Small payloads send inline; large text or screenshots chunk cleanly in the background without cluttering file-transfer history.
- **Verified P2P File Transfer**: Send and receive files up to 50 MB over `darpan.files` with real-time progress, speed/ETA telemetry, cancellation support, DataChannel backpressure handling, and SHA-256 integrity verification.
  - **Windows**: Configurable Receive & Watch Folder with live `QFileSystemWatcher`, **Open**, **Show in Explorer**, auto-save toggle, and transfer history.
  - **Android**: Native file picker (`Pick & Send File`) and automatic saving into `Downloads/Darpan` with an **Open** button.

---

## Downloads

Pre-built binaries are published on the [**Releases page**](https://github.com/sushrut007/RemoteControl/releases/latest):

| Platform | Package | Notes |
| --- | --- | --- |
| **Windows x64 Installer** | [`Darpan-Setup-v1.1.0-x64.exe`](https://github.com/sushrut007/RemoteControl/releases/download/v1.1.0/Darpan-Setup-v1.1.0-x64.exe) | Recommended Windows setup wizard with Start Menu shortcut and uninstaller |
| **Windows x64 Portable** | [`Darpan-Windows-x64-v1.1.0.zip`](https://github.com/sushrut007/RemoteControl/releases/download/v1.1.0/Darpan-Windows-x64-v1.1.0.zip) | Extract and run `Darpan.exe` directly (includes Qt 6.8.3 & `datachannel.dll`) |
| **Android APK** | [`Darpan-Android-v1.1.0.apk`](https://github.com/sushrut007/RemoteControl/releases/download/v1.1.0/Darpan-Android-v1.1.0.apk) | Android 10+ recommended for internal audio playback capture |

> **Android Accessibility Setup (for PC → Android remote control):**
> On Android 13+, sideloaded APKs show *"App was denied access"* for Restricted Settings. Tap **App Info → ⋮ (top-right menu) → Allow restricted settings**, then enable **Darpan Remote Control Service** in **Settings → Accessibility**.

---

## Architecture

```mermaid
flowchart LR
    subgraph Desktop["Windows Desktop (C++17 / Qt 6.8.3 / libdatachannel)"]
        UI["DarpanMainWindow & Detached PiP"]
        SC["SessionCoordinator"]
        AP["WinMM AudioPlayer + Capturer + InputInjector"]
    end

    subgraph Mobile["Android Mobile (Expo React Native + Kotlin Bridge)"]
        RN["Session UI / Direct Touch / Recent Rooms"]
        NB["DarpanWebRtcBridge & AccessibilityService"]
        MP["MediaProjection + AudioPlaybackCapture"]
    end

    subgraph Signaling["Signaling Server (Python / FastAPI WebSocket)"]
        SIG["Room Auth, SDP & ICE Relay Only"]
    end

    Desktop <-->|"WSS JSON Signaling"| Signaling
    Mobile <-->|"WSS JSON Signaling"| Signaling
    Desktop <-->|"WebRTC P2P DataChannels\ndarpan.preview · darpan.audio · darpan.control · darpan.files"| Mobile
```

| DataChannel | Reliability | Purpose |
| --- | --- | --- |
| `darpan.preview` | Ordered | `DPJ1` adaptive JPEG screen frames + stream dimensions |
| `darpan.audio` | Unordered, `maxRetransmits: 0` | `DPA1` 48 kHz 16-bit PCM internal playback audio frames |
| `darpan.control` | Ordered | Normalized mouse/touch, keyboard, text, and `0x50`/`0x51` audio state control |
| `darpan.files` | Ordered | Bidirectional SHA-256 verified file transfers and `0x40`–`0x42` clipboard sync |

---

## Quick Start & Building from Source

### 1. Signaling Server (`server/`)
```bash
cd server
pip install -r requirements.txt
python server.py
```

### 2. Windows Desktop (`Darpan.exe`)
Requires **CMake 3.21+**, **MSVC (Visual Studio 2022)**, and **Qt 6.8.3+**. Full details in [docs/BUILD.md](docs/BUILD.md).
```powershell
cmake -S . -B build
cmake --build build --config Release --parallel
# Optional: package Windows Setup EXE via Inno Setup 6
.\scripts\build_installer.ps1
```

### 3. Android Mobile (`mobile/`)
```bash
cd mobile
npm install
npm run typecheck
npm test
npx expo prebuild --platform android
# Or build a cloud APK via Expo EAS:
npx eas-cli build -p android --profile preview
```

---

## Documentation

- [Architecture Overview](docs/ARCHITECTURE.md)
- [Build Instructions](docs/BUILD.md)
- [Protocol Specification](docs/PROTOCOL.md)
- [Cross-Network & TURN Setup](docs/CROSS_NETWORK.md)
- [User Guide](docs/USER_GUIDE.md)

## License

MIT — see [LICENSE](LICENSE).
