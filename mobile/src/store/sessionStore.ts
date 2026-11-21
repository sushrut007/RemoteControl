import { create } from 'zustand';
import { RoomMember } from '../services/signaling/types';
import { FileTransferProgress, IncomingFileOffer } from '../services/fileTransfer/types';
import { PreviewFrame } from '../services/protocol/PreviewProtocol';

export type SessionRole = 'host' | 'controller' | 'viewer' | null;
export type ControlState = 'none' | 'requested' | 'granted' | 'denied';

export interface TouchIndicator {
  id: number;
  x: number;
  y: number;
  timestamp: number;
}

export interface SessionState {
  // Signaling & Room
  signalingStatus: 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
  deviceId: string;
  roomId: string;
  role: SessionRole;
  members: RoomMember[];
  hostDeviceId: string;

  // WebRTC & Preview
  rtcConnected: boolean;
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
  transferHistory: { id: number; name: string; isOutgoing: boolean; success: boolean }[];

  // Actions
  setSignalingStatus: (status: SessionState['signalingStatus']) => void;
  setDeviceId: (id: string) => void;
  setRoom: (roomId: string, role: SessionRole, members: RoomMember[]) => void;
  clearRoom: () => void;
  setMembers: (members: RoomMember[]) => void;
  setHostDeviceId: (hostDeviceId: string) => void;
  setRtcConnected: (connected: boolean) => void;
  setPreviewFrame: (frame: PreviewFrame) => void;
  setControlState: (state: ControlState) => void;
  addControlRequest: (deviceId: string, displayName: string) => void;
  removeControlRequest: (deviceId: string) => void;
  addTouchIndicator: (x: number, y: number) => void;
  updateTransferProgress: (progress: FileTransferProgress) => void;
  addPendingOffer: (offer: IncomingFileOffer) => void;
  removePendingOffer: (id: number) => void;
  addTransferHistory: (id: number, name: string, isOutgoing: boolean, success: boolean) => void;
}

export const useSessionStore = create<SessionState>((set) => ({
  signalingStatus: 'disconnected',
  deviceId: '',
  roomId: '',
  role: null,
  members: [],
  hostDeviceId: '',

  rtcConnected: false,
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
  setDeviceId: (deviceId) => set({ deviceId }),

  setRoom: (roomId, role, members) =>
    set({
      roomId,
      role,
      members,
      controlState: role === 'host' ? 'granted' : 'none',
    }),

  clearRoom: () =>
    set({
      roomId: '',
      role: null,
      members: [],
      hostDeviceId: '',
      rtcConnected: false,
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

  setPreviewFrame: (frame) => {
    // Convert JPEG Uint8Array to base64 for fast React Native Image rendering
    let binary = '';
    const bytes = frame.jpegBytes;
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const b64 = btoa(binary);

    set({
      latestPreviewFrame: frame,
      previewBase64: `data:image/jpeg;base64,${b64}`,
      streamWidth: frame.width,
      streamHeight: frame.height,
    });
  },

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

  addTouchIndicator: (x, y) => {
    const id = Date.now() + Math.random();
    set((state) => ({
      activeTouchIndicators: [...state.activeTouchIndicators.slice(-4), { id, x, y, timestamp: Date.now() }],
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

  addTransferHistory: (id, name, isOutgoing, success) =>
    set((state) => ({
      transferHistory: [{ id, name, isOutgoing, success }, ...state.transferHistory].slice(0, 20),
    })),
}));
