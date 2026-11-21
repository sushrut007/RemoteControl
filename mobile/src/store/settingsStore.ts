import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface RecentRoom {
  roomId: string;
  pin?: string;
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

  setDeviceName: (name: string) => void;
  setSignalingUrl: (url: string) => void;
  setStunUrl: (url: string) => void;
  setTurnConfig: (url: string, user: string, pass: string) => void;
  addRecentRoom: (roomId: string, pin?: string) => void;
  removeRecentRoom: (roomId: string) => void;
  setAccessibilityGranted: (granted: boolean) => void;
  loadSettings: () => Promise<void>;
  resetDefaults: () => Promise<void>;
  saveCurrentState: () => Promise<void>;
}

const STORAGE_KEY = '@darpan_settings_v1';

const DEFAULT_SETTINGS = {
  deviceName: 'Android Device',
  // Default to emulator/LAN or local signaling server
  signalingUrl: 'ws://10.0.2.2:8765',
  stunUrl: 'stun:stun.l.google.com:19302',
  turnUrl: '',
  turnUser: '',
  turnPass: '',
  recentRooms: [] as RecentRoom[],
  isAccessibilityGranted: false,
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

  addRecentRoom: (roomId, pin) => {
    const list = get().recentRooms || [];
    const existing = list.filter((r) => r && r.roomId !== roomId);
    const updated = [{ roomId, pin, lastConnected: Date.now() }, ...existing].slice(0, 5);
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

  loadSettings: async () => {
    try {
      const data = await AsyncStorage.getItem(STORAGE_KEY);
      if (data) {
        const parsed = JSON.parse(data);
        set((state) => ({
          ...state,
          ...parsed,
          recentRooms: Array.isArray(parsed.recentRooms) ? parsed.recentRooms : [],
        }));
      }
    } catch (e) {
      console.warn('Failed to load settings:', e);
    }
  },

  resetDefaults: async () => {
    set(DEFAULT_SETTINGS);
    try {
      await AsyncStorage.removeItem(STORAGE_KEY);
    } catch (_) {}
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
      };
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
    } catch (e) {
      console.warn('Failed to save settings:', e);
    }
  },
}));
