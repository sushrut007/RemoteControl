import { create } from 'zustand';
import { RoomMember } from '../services/signaling/types';
import { FileTransferProgress, IncomingFileOffer } from '../services/fileTransfer/types';
import { PreviewFrame } from '../services/protocol/PreviewProtocol';
import { uint8ArrayToBase64 } from '../utils/base64';

export type SessionRole = 'host' | 'controller' | 'viewer' | null;
export type ControlState = 'none' | 'requested' | 'granted' | 'denied';

export interface TouchIndicator {
  id: number;
  nx: number;
  ny: number;
  timestamp: number;
}

export interface TransferHistoryEntry {
  id: number;
  name: string;
  isOutgoing: boolean;
  success: boolean;
  savedUri?: string;
  savedPath?: string;
  error?: string;
}

export interface SessionState {
  // Signaling & Room
  signalingStatus: 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
  lastError: string | null;
  deviceId: string;
  roomId: string;
  role: SessionRole;
  members: RoomMember[];
  hostDeviceId: string;

  // WebRTC & Preview
  rtcConnected: boolean;
  screenShareActive: boolean;
  capturePausedBySystem: boolean;
  accessibilityGranted: boolean;
  hostAudioStreamEnabled: boolean;
  hostSpeakerMode: 0 | 1 | 2;
  hostAudioPermissionGranted: boolean;
  hostAudioSilenceWhileMuted: boolean;
  latestPreviewFrame: PreviewFrame | null;
  previewBase64: string | null;
  streamWidth: number;
  streamHeight: number;

  // Control state
  controlState: ControlState;
  incomingControlRequests: { deviceId: string; displayName: string }[];
  activeTouchIndicators: TouchIndicator[];

  // File transfers
  activeTransfers: FileTransferProgress[];
  pendingOffers: IncomingFileOffer[];
  transferHistory: TransferHistoryEntry[];

  // Actions
  setSignalingStatus: (status: SessionState['signalingStatus']) => void;
  setLastError: (error: string | null) => void;
  setDeviceId: (id: string) => void;
  setRoom: (roomId: string, role: SessionRole, members: RoomMember[]) => void;
  clearRoom: () => void;
  setMembers: (members: RoomMember[]) => void;
  setHostDeviceId: (hostDeviceId: string) => void;
  setRtcConnected: (connected: boolean) => void;
  setScreenShareActive: (active: boolean) => void;
  setCapturePausedBySystem: (paused: boolean) => void;
  setAccessibilityGranted: (granted: boolean) => void;
  setHostAudioState: (state: {
    streamEnabled: boolean;
    speakerMode: 0 | 1 | 2;
    permissionGranted: boolean;
    silenceWhileMuted: boolean;
  }) => void;
  setPreviewFrame: (frame: PreviewFrame | { base64: string; width: number; height: number; jpegBytes?: Uint8Array }) => void;
  clearPreviewFrame: () => void;
  setControlState: (state: ControlState) => void;
  addControlRequest: (deviceId: string, displayName: string) => void;
  removeControlRequest: (deviceId: string) => void;
  addTouchIndicator: (nx: number, ny: number) => void;
  updateTransferProgress: (progress: FileTransferProgress) => void;
  addPendingOffer: (offer: IncomingFileOffer) => void;
  removePendingOffer: (id: number) => void;
  addTransferHistory: (entry: TransferHistoryEntry) => void;
}

export const useSessionStore = create<SessionState>((set) => ({
  signalingStatus: 'disconnected',
  lastError: null,
  deviceId: '',
  roomId: '',
  role: null,
  members: [],
  hostDeviceId: '',

  rtcConnected: false,
  screenShareActive: true,
  capturePausedBySystem: false,
  accessibilityGranted: false,
  hostAudioStreamEnabled: true,
  hostSpeakerMode: 0,
  hostAudioPermissionGranted: true,
  hostAudioSilenceWhileMuted: false,
  latestPreviewFrame: null,
  previewBase64: null,
  streamWidth: 1280,
  streamHeight: 720,

  controlState: 'none',
  incomingControlRequests: [],
  activeTouchIndicators: [],

  activeTransfers: [],
  pendingOffers: [],
  transferHistory: [],

  setSignalingStatus: (signalingStatus) => set({ signalingStatus }),
  setLastError: (lastError) => set({ lastError }),
  setDeviceId: (deviceId) => set({ deviceId }),

  setRoom: (roomId, role, members) =>
    set({
      roomId,
      role,
      members,
      lastError: null,
      screenShareActive: true,
      capturePausedBySystem: false,
      hostAudioStreamEnabled: true,
      hostSpeakerMode: 0,
      hostAudioPermissionGranted: true,
      hostAudioSilenceWhileMuted: false,
      controlState: role === 'host' ? 'granted' : 'none',
    }),

  clearRoom: () =>
    set({
      roomId: '',
      role: null,
      members: [],
      hostDeviceId: '',
      rtcConnected: false,
      screenShareActive: true,
      capturePausedBySystem: false,
      hostAudioStreamEnabled: true,
      hostSpeakerMode: 0,
      hostAudioPermissionGranted: true,
      hostAudioSilenceWhileMuted: false,
      latestPreviewFrame: null,
      previewBase64: null,
      controlState: 'none',
      incomingControlRequests: [],
      activeTouchIndicators: [],
      activeTransfers: [],
      pendingOffers: [],
    }),

  setMembers: (members) => set({ members }),
  setHostDeviceId: (hostDeviceId) => set({ hostDeviceId }),
  setRtcConnected: (rtcConnected) => set({ rtcConnected }),
  setScreenShareActive: (screenShareActive) => set({ screenShareActive }),
  setCapturePausedBySystem: (capturePausedBySystem) => set({ capturePausedBySystem }),
  setAccessibilityGranted: (accessibilityGranted) => set({ accessibilityGranted }),

  setHostAudioState: (audio) =>
    set({
      hostAudioStreamEnabled: audio.streamEnabled,
      hostSpeakerMode: audio.speakerMode,
      hostAudioPermissionGranted: audio.permissionGranted,
      hostAudioSilenceWhileMuted: audio.silenceWhileMuted,
    }),

  setPreviewFrame: (frame: any) => {
    let uri = '';
    if (frame.base64) {
      uri = frame.base64.startsWith('data:') ? frame.base64 : `data:image/jpeg;base64,${frame.base64}`;
    } else if (frame.jpegBytes) {
      const b64 = uint8ArrayToBase64(frame.jpegBytes);
      uri = `data:image/jpeg;base64,${b64}`;
    }

    set({
      latestPreviewFrame: frame,
      previewBase64: uri,
      streamWidth: frame.width || 1280,
      streamHeight: frame.height || 720,
    });
  },

  clearPreviewFrame: () => set({ latestPreviewFrame: null, previewBase64: null }),

  setControlState: (controlState) => set({ controlState }),

  addControlRequest: (deviceId, displayName) =>
    set((state) => ({
      incomingControlRequests: [
        ...state.incomingControlRequests.filter((r) => r.deviceId !== deviceId),
        { deviceId, displayName },
      ],
    })),

  removeControlRequest: (deviceId) =>
    set((state) => ({
      incomingControlRequests: state.incomingControlRequests.filter((r) => r.deviceId !== deviceId),
    })),

  addTouchIndicator: (nx, ny) => {
    const id = Date.now() + Math.random();
    set((state) => ({
      activeTouchIndicators: [...state.activeTouchIndicators.slice(-4), { id, nx, ny, timestamp: Date.now() }],
    }));
  },

  updateTransferProgress: (progress) =>
    set((state) => {
      const idx = state.activeTransfers.findIndex((t) => t.id === progress.id);
      if (idx >= 0) {
        const next = [...state.activeTransfers];
        next[idx] = progress;
        return { activeTransfers: next };
      }
      return { activeTransfers: [...state.activeTransfers, progress] };
    }),

  addPendingOffer: (offer) =>
    set((state) => ({
      pendingOffers: [...state.pendingOffers.filter((o) => o.id !== offer.id), offer],
    })),

  removePendingOffer: (id) =>
    set((state) => ({
      pendingOffers: state.pendingOffers.filter((o) => o.id !== id),
    })),

  addTransferHistory: (entry) =>
    set((state) => ({
      transferHistory: [entry, ...state.transferHistory].slice(0, 20),
    })),
}));
