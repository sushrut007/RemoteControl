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

export interface DarpanNativeListeners {
  onLocalOffer?: (sdp: string, targetDeviceId: string) => void;
  onLocalAnswer?: (sdp: string, targetDeviceId: string) => void;
  onLocalIce?: (event: LocalIceEvent) => void;
  onPreviewFrame?: (frame: PreviewFrameEvent) => void;
  onWebRtcConnected?: () => void;
  onWebRtcDisconnected?: () => void;
  onControlPayload?: (payloadBase64: string) => void;
  onFileBinary?: (base64Chunk: string) => void;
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
      DeviceEventEmitter.addListener('onError', (data) => {
        this.listeners.onError?.(data?.message);
      })
    );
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

  async startAsClient(remoteDeviceId: string): Promise<boolean> {
    if (!this.isAvailable) return false;
    try {
      return await DarpanModule.startAsClient(remoteDeviceId);
    } catch (e) {
      return false;
    }
  }

  async createOffer(targetDeviceId: string): Promise<boolean> {
    if (!this.isAvailable) return false;
    try {
      return await DarpanModule.createOffer(targetDeviceId);
    } catch (e) {
      return false;
    }
  }

  async handleRemoteOffer(sdp: string): Promise<boolean> {
    if (!this.isAvailable) return false;
    try {
      return await DarpanModule.handleRemoteOffer(sdp);
    } catch (e) {
      return false;
    }
  }

  async handleRemoteAnswer(sdp: string): Promise<boolean> {
    if (!this.isAvailable) return false;
    try {
      return await DarpanModule.handleRemoteAnswer(sdp);
    } catch (e) {
      return false;
    }
  }

  async handleRemoteIce(candidate: { candidate: string; sdpMid: string; sdpMLineIndex: number }): Promise<boolean> {
    if (!this.isAvailable) return false;
    try {
      return await DarpanModule.handleRemoteIce(candidate);
    } catch (e) {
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

  sendFileBase64(base64Chunk: string) {
    if (this.isAvailable) {
      DarpanModule.sendFileBase64(base64Chunk);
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

  cleanup() {
    this.subscriptions.forEach((sub) => sub?.remove?.());
    this.subscriptions = [];
  }
}

export const DarpanNative = new DarpanNativeBridge();
