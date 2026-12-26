import { NativeModules, DeviceEventEmitter, Platform } from 'react-native';

const { DarpanModule } = NativeModules;

export interface PreviewFrameEvent {
  base64: string;
  width: number;
  height: number;
}

export interface LocalAnswerEvent {
  sdp: string;
  targetDeviceId: string;
}

export interface LocalIceEvent {
  targetDeviceId: string;
  candidate: string;
  sdpMid: string;
  sdpMLineIndex: number;
}

export interface PickedFileResult {
  name: string;
  size: number;
  base64: string;
}

export interface SavedFileResult {
  uri: string;
  displayPath: string;
}

export interface ClipboardChangedEvent {
  kind: 'text' | 'image';
  text?: string;
  base64?: string;
}

export interface AudioStateEvent {
  streamEnabled: boolean;
  speakerMode: 0 | 1 | 2;
  permissionGranted: boolean;
  silenceWhileMuted: boolean;
}

export interface DarpanNativeListeners {
  onLocalOffer?: (sdp: string, targetDeviceId: string) => void;
  onLocalAnswer?: (sdp: string, targetDeviceId: string) => void;
  onLocalIce?: (event: LocalIceEvent) => void;
  onPreviewFrame?: (frame: PreviewFrameEvent) => void;
  onWebRtcConnected?: () => void;
  onWebRtcDisconnected?: () => void;
  onControlPayload?: (payloadBase64: string) => void;
  onFileBinary?: (base64Chunk: string) => void;
  onClipboardChanged?: (event: ClipboardChangedEvent) => void;
  onCaptureStopped?: (needsReauth: boolean) => void;
  onCaptureResumed?: () => void;
  onHostUnlockedNeedsReauth?: () => void;
  onAudioStateChanged?: (event: AudioStateEvent) => void;
  onError?: (message: string) => void;
}

class DarpanNativeBridge {
  private subscriptions: any[] = [];
  private listeners: DarpanNativeListeners = {};

  get isAvailable(): boolean {
    return Platform.OS === 'android' && !!DarpanModule;
  }

  setListeners(listeners: DarpanNativeListeners) {
    this.listeners = { ...this.listeners, ...listeners };
    this.bindEvents();
  }

  private bindEvents() {
    this.subscriptions.forEach((sub) => sub?.remove?.());
    this.subscriptions = [];

    if (!this.isAvailable) return;

    this.subscriptions.push(
      DeviceEventEmitter.addListener('onLocalOffer', (data) => {
        this.listeners.onLocalOffer?.(data?.sdp, data?.targetDeviceId);
      }),
      DeviceEventEmitter.addListener('onLocalAnswer', (data) => {
        this.listeners.onLocalAnswer?.(data?.sdp, data?.targetDeviceId);
      }),
      DeviceEventEmitter.addListener('onLocalIce', (data) => {
        this.listeners.onLocalIce?.(data);
      }),
      DeviceEventEmitter.addListener('onPreviewFrame', (data) => {
        this.listeners.onPreviewFrame?.(data);
      }),
      DeviceEventEmitter.addListener('onWebRtcConnected', () => {
        this.listeners.onWebRtcConnected?.();
      }),
      DeviceEventEmitter.addListener('onWebRtcDisconnected', () => {
        this.listeners.onWebRtcDisconnected?.();
      }),
      DeviceEventEmitter.addListener('onControlPayload', (data) => {
        this.listeners.onControlPayload?.(data?.payload);
      }),
      DeviceEventEmitter.addListener('onFileBinary', (data) => {
        this.listeners.onFileBinary?.(data?.base64);
      }),
      DeviceEventEmitter.addListener('onClipboardChanged', (data) => {
        if (data?.kind) {
          this.listeners.onClipboardChanged?.(data);
        }
      }),
      DeviceEventEmitter.addListener('onCaptureStopped', (data) => {
        this.listeners.onCaptureStopped?.(Boolean(data?.needsReauth));
      }),
      DeviceEventEmitter.addListener('onCaptureResumed', () => {
        this.listeners.onCaptureResumed?.();
      }),
      DeviceEventEmitter.addListener('onHostUnlockedNeedsReauth', () => {
        this.listeners.onHostUnlockedNeedsReauth?.();
      }),
      DeviceEventEmitter.addListener('onAudioStateChanged', (data) => {
        if (data) {
          this.listeners.onAudioStateChanged?.({
            streamEnabled: Boolean(data.streamEnabled),
            speakerMode: Math.min(2, Math.max(0, Number(data.speakerMode || 0))) as 0 | 1 | 2,
            permissionGranted: Boolean(data.permissionGranted),
            silenceWhileMuted: Boolean(data.silenceWhileMuted),
          });
        }
      }),
      DeviceEventEmitter.addListener('onError', (data) => {
        this.listeners.onError?.(data?.message);
      })
    );
  }

  configureIce(stunUrl: string, turnUrl: string, turnUser: string, turnPass: string) {
    if (this.isAvailable && typeof DarpanModule.configureIce === 'function') {
      DarpanModule.configureIce(stunUrl || '', turnUrl || '', turnUser || '', turnPass || '');
    }
  }

  setHostControlEnabled(enabled: boolean) {
    if (this.isAvailable && typeof DarpanModule.setHostControlEnabled === 'function') {
      DarpanModule.setHostControlEnabled(enabled);
    }
  }

  setScreenShareActive(active: boolean) {
    if (this.isAvailable && typeof DarpanModule.setScreenShareActive === 'function') {
      DarpanModule.setScreenShareActive(active);
    }
  }

  async resetHostPeerConnection(): Promise<boolean> {
    if (!this.isAvailable || typeof DarpanModule.resetHostPeerConnection !== 'function') return false;
    try {
      return await DarpanModule.resetHostPeerConnection();
    } catch {
      return false;
    }
  }

  async requestScreenCapture(): Promise<boolean> {
    if (!this.isAvailable) return false;
    try {
      return await DarpanModule.requestScreenCapture();
    } catch (e: any) {
      console.warn('Screen capture request failed:', e?.message);
      return false;
    }
  }

  async resumeScreenCapture(): Promise<boolean> {
    if (!this.isAvailable || typeof DarpanModule.resumeScreenCapture !== 'function') return false;
    try {
      return await DarpanModule.resumeScreenCapture();
    } catch (e: any) {
      console.warn('Resume screen capture failed:', e?.message);
      return false;
    }
  }

  async isHostCaptureActive(): Promise<boolean> {
    if (!this.isAvailable || typeof DarpanModule.isHostCaptureActive !== 'function') return true;
    try {
      return await DarpanModule.isHostCaptureActive();
    } catch {
      return false;
    }
  }

  async isDeviceLocked(): Promise<boolean> {
    if (!this.isAvailable || typeof DarpanModule.isDeviceLocked !== 'function') return false;
    try {
      return await DarpanModule.isDeviceLocked();
    } catch {
      return false;
    }
  }

  setKeepScreenOn(enabled: boolean) {
    if (this.isAvailable && typeof DarpanModule.setKeepScreenOn === 'function') {
      DarpanModule.setKeepScreenOn(enabled);
    }
  }

  setHostSpeakerMode(mode: 0 | 1 | 2) {
    if (this.isAvailable && typeof DarpanModule.setHostSpeakerMode === 'function') {
      DarpanModule.setHostSpeakerMode(mode);
    }
  }

  setAudioStreamEnabled(enabled: boolean) {
    if (this.isAvailable && typeof DarpanModule.setAudioStreamEnabled === 'function') {
      DarpanModule.setAudioStreamEnabled(enabled);
    }
  }

  setRemoteAudioMuted(muted: boolean) {
    if (this.isAvailable && typeof DarpanModule.setRemoteAudioMuted === 'function') {
      DarpanModule.setRemoteAudioMuted(muted);
    }
  }

  async getAudioState(): Promise<AudioStateEvent | null> {
    if (!this.isAvailable || typeof DarpanModule.getAudioState !== 'function') return null;
    try {
      return await DarpanModule.getAudioState();
    } catch {
      return null;
    }
  }

  refreshAudioPermission() {
    if (this.isAvailable && typeof DarpanModule.refreshAudioPermission === 'function') {
      DarpanModule.refreshAudioPermission();
    }
  }

  async startAsClient(remoteDeviceId: string): Promise<boolean> {
    if (!this.isAvailable) return false;
    try {
      return await DarpanModule.startAsClient(remoteDeviceId);
    } catch {
      return false;
    }
  }

  async createOffer(targetDeviceId: string): Promise<boolean> {
    if (!this.isAvailable) return false;
    try {
      return await DarpanModule.createOffer(targetDeviceId);
    } catch {
      return false;
    }
  }

  async handleRemoteOffer(sdp: string): Promise<boolean> {
    if (!this.isAvailable) return false;
    try {
      return await DarpanModule.handleRemoteOffer(sdp);
    } catch {
      return false;
    }
  }

  async handleRemoteAnswer(sdp: string): Promise<boolean> {
    if (!this.isAvailable) return false;
    try {
      return await DarpanModule.handleRemoteAnswer(sdp);
    } catch {
      return false;
    }
  }

  async handleRemoteIce(candidate: { candidate: string; sdpMid?: string; sdpMLineIndex?: number }): Promise<boolean> {
    if (!this.isAvailable) return false;
    try {
      return await DarpanModule.handleRemoteIce({
        candidate: candidate.candidate || '',
        sdpMid: candidate.sdpMid ?? '0',
        sdpMLineIndex: candidate.sdpMLineIndex ?? 0,
      });
    } catch {
      return false;
    }
  }

  sendTouch(action: number, nx: number, ny: number) {
    if (this.isAvailable) {
      DarpanModule.sendTouch(action, nx, ny);
    }
  }

  sendControlBase64(base64Payload: string) {
    if (this.isAvailable) {
      DarpanModule.sendControlBase64(base64Payload);
    }
  }

  async sendFileBase64(base64Chunk: string): Promise<boolean> {
    if (!this.isAvailable) return false;
    try {
      const res = await DarpanModule.sendFileBase64(base64Chunk);
      return res !== false;
    } catch {
      return false;
    }
  }

  async getFilesBufferedAmount(): Promise<number> {
    if (!this.isAvailable || typeof DarpanModule.getFilesBufferedAmount !== 'function') return 0;
    try {
      return await DarpanModule.getFilesBufferedAmount();
    } catch {
      return 0;
    }
  }

  async isFilesChannelOpen(): Promise<boolean> {
    if (!this.isAvailable || typeof DarpanModule.isFilesChannelOpen !== 'function') return false;
    try {
      return await DarpanModule.isFilesChannelOpen();
    } catch {
      return false;
    }
  }

  async pickFile(): Promise<PickedFileResult | null> {
    if (!this.isAvailable || typeof DarpanModule.pickFile !== 'function') return null;
    return await DarpanModule.pickFile();
  }

  async saveFileToDownloads(fileName: string, base64Data: string): Promise<SavedFileResult | null> {
    if (!this.isAvailable || typeof DarpanModule.saveFileToDownloads !== 'function') return null;
    return await DarpanModule.saveFileToDownloads(fileName, base64Data);
  }

  async openSavedFile(uri: string): Promise<boolean> {
    if (!this.isAvailable || typeof DarpanModule.openSavedFile !== 'function') return false;
    try {
      return await DarpanModule.openSavedFile(uri);
    } catch {
      return false;
    }
  }

  async isAccessibilityGranted(): Promise<boolean> {
    if (!this.isAvailable) return false;
    try {
      return await DarpanModule.isAccessibilityGranted();
    } catch {
      return false;
    }
  }

  openAccessibilitySettings() {
    if (this.isAvailable) {
      DarpanModule.openAccessibilitySettings();
    }
  }

  stopSession() {
    if (this.isAvailable) {
      DarpanModule.stopSession();
    }
  }

  startClipboardListener() {
    if (this.isAvailable && typeof DarpanModule.startClipboardListener === 'function') {
      DarpanModule.startClipboardListener();
    }
  }

  stopClipboardListener() {
    if (this.isAvailable && typeof DarpanModule.stopClipboardListener === 'function') {
      DarpanModule.stopClipboardListener();
    }
  }

  async readClipboardIfChanged(): Promise<ClipboardChangedEvent | null> {
    if (!this.isAvailable || typeof DarpanModule.readClipboardIfChanged !== 'function') return null;
    try {
      return await DarpanModule.readClipboardIfChanged();
    } catch {
      return null;
    }
  }

  async setClipboard(kind: 'text' | 'image', value: string): Promise<boolean> {
    if (!this.isAvailable || typeof DarpanModule.setClipboard !== 'function') return false;
    try {
      return await DarpanModule.setClipboard(kind, value);
    } catch {
      return false;
    }
  }

  cleanup() {
    this.subscriptions.forEach((sub) => sub?.remove?.());
    this.subscriptions = [];
  }
}

export const DarpanNative = new DarpanNativeBridge();
