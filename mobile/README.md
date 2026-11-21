# Darpan Remote - Mobile (Expo)

Cross-platform mobile application for **Darpan** built with **Expo SDK 58**, **TypeScript (Strict)**, and **Expo Router**.
Enables bidirectional remote control with the Darpan Windows desktop application (`RemoteControl`) and Python signaling server.

---

## Capabilities

| Mode | Mobile Role | Desktop Role | Features |
|---|---|---|---|
| **Control Windows PC** | **Controller** (Join Room) | **Host** | View PC desktop stream (`DPJ1` JPEG), touch-to-mouse mapping (click, drag, right-click, scroll), Windows virtual keyboard with VK keys & hotkeys (Ctrl, Alt, Win, Tab, Esc). |
| **Control Android Phone** | **Host** (Create Room) | **Viewer / Controller** | Phone screen broadcast, desktop sends mouse/keyboard input over `darpan.control`, injected into Android via `AccessibilityService` (`dispatchGesture`). |
| **File Transfer** | Bidirectional | Bidirectional | Direct P2P file transfers over `darpan.files` with 32 KiB chunking, SHA-256 validation, and transfer history. |

---

## Tech Stack & Architecture

- **Framework:** Expo SDK 58 (React Native 0.88+)
- **Language:** TypeScript with strict mode enabled
- **Navigation:** `expo-router` with file-based routing (`app/`)
- **State Management:** `zustand` with atomic selector pattern (`useSessionStore`, `useSettingsStore`)
- **Storage:** `@react-native-async-storage/async-storage` for settings & recent room persistence
- **Signaling:** WebSocket client adhering to Darpan v1 signaling protocol (`hello`, `create_room`, `join_room`, `signal`, `grant_control`, `revoke_control`)
- **WebRTC Transport:**
  - `darpan.preview`: JPEG video stream with `DPJ1` magic and stream dimension headers
  - `darpan.control`: Binary input packets (`0x10` MouseMove, `0x11` MouseButton, `0x12` MouseWheel, `0x20` KeyDown, `0x21` KeyUp)
  - `darpan.files`: Binary file transfer protocol (`0x30` Offer, `0x31` Accept, `0x32` Reject, `0x33` Chunk, `0x34` Complete, `0x35` Cancel)
- **Accessibility Plugin:** Custom Expo config plugin (`plugins/withDarpanAccessibility.js`) that injects `DarpanAccessibilityService` for remote gesture injection.

---

## Directory Structure

```
mobile/
├── app/
│   ├── _layout.tsx              # Root Stack layout & global theme
│   ├── (tabs)/
│   │   ├── _layout.tsx          # Tab bar layout (Host, Control PC, Files, Settings)
│   │   ├── index.tsx            # Host Screen tab (Broadcast screen & allow PC control)
│   │   ├── join.tsx             # Control PC tab (Join room code, recent rooms)
│   │   ├── files.tsx            # File transfer tab (Incoming offers, active progress)
│   │   └── settings.tsx         # Settings tab (Signaling URL, STUN/TURN, Device Name)
│   ├── session.tsx              # Fullscreen remote desktop viewer with touch surface & keyboard
│   └── host-session.tsx         # Fullscreen host monitor showing desktop clicks and touch ripples
├── plugins/
│   └── withDarpanAccessibility.js # Expo Config Plugin for Android AccessibilityService
├── src/
│   ├── components/              # Reusable UI primitives (Card, Button, VirtualKeyboard, TouchSurface)
│   ├── services/
│   │   ├── signaling/           # WebSocket signaling client & protocol handler
│   │   ├── protocol/            # DPJ1 header parser & ControlProtocol binary packer
│   │   ├── webrtc/              # WebRTC session & DataChannel coordinator
│   │   ├── fileTransfer/        # Chunked file sender/receiver with progress tracking
│   │   └── sessionCoordinator.ts# Main application coordinator singleton
│   ├── store/                   # Zustand stores (sessionStore, settingsStore)
│   └── theme/                   # Theme tokens, dark palette, spacing, typography
├── simulator/
│   └── desktop-simulator.js     # Desktop simulator for automated testing
├── __tests__/                   # Jest unit & protocol tests
├── app.json
├── eas.json
├── package.json
└── tsconfig.json
```

---

## Quick Start

### 1. Run Development Server
```bash
cd mobile
npm install
npm start
```
Press `a` in the terminal to launch on an Android emulator or scan the QR code with Expo Go.

### 2. Run Tests & Type Checks
```bash
npm run tsc
npm test
```

### 3. Build Standalone Android APK (with Accessibility Service)
```bash
# Build local APK using EAS:
eas build --platform android --profile preview --local

# Or build native Android folder:
npx expo run:android
```

---

## Testing with Desktop Application

1. **Start Signaling Server:**
   ```bash
   cd ../server
   python server.py
   ```
2. **Start Desktop App (`Darpan.exe`):**
   - Click **Create Room** on desktop.
   - Note down the 5-character Room Code.
3. **Open Mobile App:**
   - Go to **Control PC** tab.
   - Enter Room Code & tap **Connect & Control PC**.
   - Tap **Request Control** to start controlling the Windows PC via touch gestures or virtual keyboard!
