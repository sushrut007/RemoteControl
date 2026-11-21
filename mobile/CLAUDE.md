# Darpan Mobile (Expo) - Rules & Architecture

## Core Stack
- **Framework:** Expo (SDK 58+, Android focus, cross-platform ready)
- **Language:** TypeScript with strict mode enabled (`"strict": true` in tsconfig)
- **Navigation:** `expo-router` with file-based routing under `app/`
- **State Management:** Zustand (atomic selector pattern: `useSessionStore(s => s.status)`)
- **Signaling:** WebSocket over ws/wss (`v: 1` protocol with `hello`, `create_room`, `join_room`, `signal`, `request_control`)
- **Transport / P2P:** WebRTC DataChannels & Video:
  - `darpan.preview`: JPEG stream with `DPJ1` magic and dimensions header
  - `darpan.control`: Binary input events (mouse move, mouse button, wheel, Windows VK keys)
  - `darpan.files`: Binary file transfer chunks with SHA-256 verification
- **Android Control Injection:** AccessibilityService module with `dispatchGesture` for remote Android control from desktop
- **Design:** Dark teal/slate theme matching Darpan desktop (`#0a0e13`, `#121a24`, `#00ADB5`, `#4CAF50`, `#FF5252`)

## Folder Layout
```
mobile/
├── app/                  # File-based routes (tabs, session, host-session)
├── plugins/              # Expo Config Plugin for AccessibilityService & MediaProjection
├── src/
│   ├── components/       # Shared UI primitives (Buttons, Cards, Dialogs, Header, VirtualKeyboard)
│   ├── features/
│   │   ├── host/         # Screen sharing, room creation, permission management
│   │   ├── remote/       # Touch surface, remote desktop view, mouse simulation
│   │   ├── keyboard/     # Windows virtual keyboard & hotkeys
│   │   └── files/        # File transfers, progress tracker, chunk sender
│   ├── services/
│   │   ├── signaling/    # WebSocket client & JSON signaling controller
│   │   ├── webrtc/       # WebRTC session & DataChannels manager
│   │   ├── protocol/     # DPJ1 and ControlProtocol binary packers
│   │   └── fileTransfer/ # 32KB chunking & SHA-256 validation
│   ├── store/            # Zustand stores (sessionStore, settingsStore)
│   ├── theme/            # Theme tokens, dark palette, spacing, typography
│   └── utils/            # Binary array conversions, formatters, base64
├── simulator/            # Mock desktop simulator for testing
└── __tests__/            # Jest test suites
```
