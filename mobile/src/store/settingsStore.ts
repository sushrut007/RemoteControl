import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface RecentRoom {
  roomId: string;
  pin?: string;
  pinRequired?: boolean;
  role?: 'host' | 'controller';
  lastConnected: number;
}

export interface SettingsState {
  deviceName: string;
  signalingUrl: string;
  stunUrl: string;
  turnUrl: string;
  turnUser: string;
  turnPass: string;
  recentRooms: RecentRoom[];
  isAccessibilityGranted: boolean;
  clipboardSyncEnabled: boolean;

  setDeviceName: (name: string) => void;
  setSignalingUrl: (url: string) => void;
  setStunUrl: (url: string) => void;
  setTurnConfig: (url: string, user: string, pass: string) => void;
  addRecentRoom: (roomId: string, pin?: string, role?: 'host' | 'controller', pinRequired?: boolean) => void;
  removeRecentRoom: (roomId: string) => void;
  setAccessibilityGranted: (granted: boolean) => void;
  setClipboardSyncEnabled: (enabled: boolean) => void;
  loadSettings: () => Promise<void>;
  resetDefaults: () => Promise<void>;
  saveCurrentState: () => Promise<void>;
}

const STORAGE_KEY = '@darpan_settings_v2';

// Matches Secrets.h and desktop AppSettings defaults exactly
export const DEFAULT_SIGNALING_URL = 'wss://remotecontrol.sushrutmakes.qzz.io/ws';
export const DEFAULT_STUN_SERVER = 'stun:stun.l.google.com:19302';
export const DEFAULT_TURN_SERVER = 'turn:global.relay.metered.ca:80';
export const DEFAULT_TURN_USERNAME = 'd452e2ad13fac882aee4ea66';
export const DEFAULT_TURN_PASSWORD = 'YfzuNzZmTunlPAI3';

const DEFAULT_SETTINGS = {
  deviceName: 'Darpan Android',
  signalingUrl: DEFAULT_SIGNALING_URL,
  stunUrl: DEFAULT_STUN_SERVER,
  turnUrl: DEFAULT_TURN_SERVER,
  turnUser: DEFAULT_TURN_USERNAME,
  turnPass: DEFAULT_TURN_PASSWORD,
  recentRooms: [] as RecentRoom[],
  isAccessibilityGranted: false,
  clipboardSyncEnabled: true,
};

export const useSettingsStore = create<SettingsState>((set, get) => ({
  ...DEFAULT_SETTINGS,

  setDeviceName: (deviceName) => {
    set({ deviceName });
    get().saveCurrentState();
  },

  setSignalingUrl: (signalingUrl) => {
    set({ signalingUrl });
    get().saveCurrentState();
  },

  setStunUrl: (stunUrl) => {
    set({ stunUrl });
    get().saveCurrentState();
  },

  setTurnConfig: (turnUrl, turnUser, turnPass) => {
    set({ turnUrl, turnUser, turnPass });
    get().saveCurrentState();
  },

  addRecentRoom: (roomId, pin, role = 'controller', pinRequired) => {
    const code = roomId.trim().toUpperCase();
    if (!code) return;
    const list = get().recentRooms || [];
    const existing = list.filter((r) => r && r.roomId !== code);
    const entry: RecentRoom = {
      roomId: code,
      pin: pin || undefined,
      pinRequired: pinRequired ?? Boolean(pin),
      role,
      lastConnected: Date.now(),
    };
    const updated = [entry, ...existing].slice(0, 8);
    set({ recentRooms: updated });
    get().saveCurrentState();
  },

  removeRecentRoom: (roomId) => {
    const list = get().recentRooms || [];
    const updated = list.filter((r) => r && r.roomId !== roomId);
    set({ recentRooms: updated });
    get().saveCurrentState();
  },

  setAccessibilityGranted: (isAccessibilityGranted) => {
    set({ isAccessibilityGranted });
  },

  setClipboardSyncEnabled: (clipboardSyncEnabled) => {
    set({ clipboardSyncEnabled });
    get().saveCurrentState();
  },

  loadSettings: async () => {
    try {
      const data = await AsyncStorage.getItem(STORAGE_KEY);
      if (data) {
        const parsed = JSON.parse(data);
        // Migrate away from old localhost/emulator loopbacks if present
        let sigUrl = parsed.signalingUrl;
        if (!sigUrl || sigUrl.includes('10.0.2.2') || sigUrl.includes('127.0.0.1')) {
          sigUrl = DEFAULT_SIGNALING_URL;
        }

        set((state) => ({
          ...state,
          ...parsed,
          signalingUrl: sigUrl,
          stunUrl: parsed.stunUrl || DEFAULT_STUN_SERVER,
          turnUrl: parsed.turnUrl || DEFAULT_TURN_SERVER,
          turnUser: parsed.turnUser || DEFAULT_TURN_USERNAME,
          turnPass: parsed.turnPass || DEFAULT_TURN_PASSWORD,
          recentRooms: Array.isArray(parsed.recentRooms) ? parsed.recentRooms : [],
        }));
      }
    } catch (e) {
      console.warn('Failed to load settings:', e);
    }
  },

  resetDefaults: async () => {
    const preservedRooms = get().recentRooms || [];
    set({ ...DEFAULT_SETTINGS, recentRooms: preservedRooms });
    await get().saveCurrentState();
  },

  saveCurrentState: async () => {
    try {
      const s = get();
      const toSave = {
        deviceName: s.deviceName,
        signalingUrl: s.signalingUrl,
        stunUrl: s.stunUrl,
        turnUrl: s.turnUrl,
        turnUser: s.turnUser,
        turnPass: s.turnPass,
        recentRooms: s.recentRooms || [],
        clipboardSyncEnabled: s.clipboardSyncEnabled,
      };
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
    } catch (e) {
      console.warn('Failed to save settings:', e);
    }
  },
}));
