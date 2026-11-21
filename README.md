# Darpan

Peer-to-peer remote desktop and file transfer: **Qt 6.8.3** desktop, **Android** client, **Python** signaling-only server.

## Docs

- [Architecture](docs/ARCHITECTURE.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [Build](docs/BUILD.md)

## Clients & Components

- **Desktop (`Darpan.exe`):** Qt 6.8.3 remote desktop host and controller for Windows.
- **Mobile (`mobile/`):** Expo (React Native + TypeScript strict + Expo Router) cross-platform mobile client for Android/iOS with P2P WebRTC streaming, touch-to-mouse mapping, Windows virtual keyboard, and Android AccessibilityService remote control.
- **Native Android (`android/`):** Kotlin-based native Android client.
- **Signaling Server (`server/`):** Fast WebSocket signaling server in Python.

## Quick start

- **Desktop:** See [docs/BUILD.md](docs/BUILD.md).
- **Mobile (Expo):** See [mobile/README.md](mobile/README.md) (`cd mobile && npm install && npm start`).
- **Server:** `cd server && python server.py`.

## License

MIT — see [LICENSE](LICENSE).
