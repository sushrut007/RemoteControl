import { SignalingClient } from './signaling/SignalingClient';
import { WebRtcSession } from './webrtc/WebRtcSession';
import { FileTransferManager } from './fileTransfer/FileTransferManager';
import { ClipboardSyncManager } from './clipboard/ClipboardSyncManager';
import { useSessionStore } from '../store/sessionStore';
import { useSettingsStore } from '../store/settingsStore';
import { ControlProtocol } from './protocol/ControlProtocol';
import { DarpanNative } from './native/DarpanNative';
import { uint8ArrayToBase64, base64ToUint8Array } from '../utils/base64';
import { PermissionsAndroid, Platform } from 'react-native';

export class SessionCoordinator {
  private static instance: SessionCoordinator;
  private signaling: SignalingClient;
  private rtc: WebRtcSession;
  private files: FileTransferManager;
  private clipboard: ClipboardSyncManager;
  private offeredPeerId: string | null = null;
  private pendingRoomPin: string | undefined = undefined;
  private lastJoinAttemptRoomId: string = '';
  private resumingCapture: boolean = false;
  private hostCaptureInitializing: boolean = false;

  constructor(signalingOverride?: SignalingClient, rtcOverride?: WebRtcSession) {
    this.files = new FileTransferManager();
    this.clipboard = new ClipboardSyncManager(null, {
      onApplyText: async (text) => {
        if (DarpanNative.isAvailable) {
          await DarpanNative.setClipboard('text', text);
        }
      },
      onApplyImageBase64: async (base64Png) => {
        if (DarpanNative.isAvailable) {
          await DarpanNative.setClipboard('image', base64Png);
        }
      },
    });
    this.rtc =
      rtcOverride ||
      new WebRtcSession(
        {
          onConnected: () => {
            useSessionStore.getState().setRtcConnected(true);
          },
          onDisconnected: () => {
            useSessionStore.getState().setRtcConnected(false);
          },
          onPreviewFrame: (frame) => {
            useSessionStore.getState().setPreviewFrame(frame);
          },
          onControlPayload: (data) => {
            const unpacked = ControlProtocol.unpackControlMessage(data);
            if (unpacked && unpacked.nx !== undefined && unpacked.ny !== undefined) {
              useSessionStore.getState().addTouchIndicator(unpacked.nx, unpacked.ny);
            }
          },
          onLocalOffer: (sdp) => {
            const hostId = this.signaling.hostDeviceId;
            const target =
              this.signaling.currentRole === 'host'
                ? this.signaling.members.find((m) => m.device_id !== this.signaling.deviceId)?.device_id
                : hostId;
            if (target) {
              this.signaling.sendSignalOffer(target, sdp);
            }
          },
          onLocalAnswer: (sdp, targetDeviceId) => {
            this.signaling.sendSignalAnswer(targetDeviceId, sdp);
          },
          onLocalIceCandidate: (targetDeviceId, candidate) => {
            this.signaling.sendSignalIce(targetDeviceId, candidate);
          },
          onError: (err) => {
            console.warn('WebRtc error:', err);
            useSessionStore.getState().setLastError(err);
          },
        },
        this.files,
        this.clipboard
      );

    const sendFilesBinary = async (bytes: Uint8Array) => {
      if (DarpanNative.isAvailable) {
        return await DarpanNative.sendFileBase64(uint8ArrayToBase64(bytes));
      }
      return this.rtc.sendFilesBinary(bytes);
    };
    const getFilesBuffered = async () => {
      if (DarpanNative.isAvailable) {
        return await DarpanNative.getFilesBufferedAmount();
      }
      return this.rtc.getFilesBufferedAmount();
    };

    this.files.setSendBinary(sendFilesBinary);
    this.files.setBackpressureProvider(getFilesBuffered);
    this.clipboard.setSendBinary(sendFilesBinary);
    this.clipboard.setBackpressureProvider(getFilesBuffered);

    if (DarpanNative.isAvailable) {
      DarpanNative.setListeners({
        onLocalOffer: (sdp, targetDeviceId) => {
          const hostId = this.signaling.hostDeviceId;
          const target =
            targetDeviceId ||
            (this.signaling.currentRole === 'host'
              ? this.signaling.members.find((m) => m.device_id !== this.signaling.deviceId)?.device_id
              : hostId);
          if (target) {
            this.signaling.sendSignalOffer(target, sdp);
          }
        },
        onLocalAnswer: (sdp, targetDeviceId) => {
          this.signaling.sendSignalAnswer(targetDeviceId, sdp);
        },
        onLocalIce: (event) => {
          this.signaling.sendSignalIce(event.targetDeviceId, {
            candidate: event.candidate,
            sdpMid: event.sdpMid,
            sdpMLineIndex: event.sdpMLineIndex,
          });
        },
        onPreviewFrame: (frame) => {
          useSessionStore.getState().setPreviewFrame({
            base64: frame.base64,
            width: frame.width,
            height: frame.height,
          });
        },
        onWebRtcConnected: () => {
          useSessionStore.getState().setRtcConnected(true);
          DarpanNative.setKeepScreenOn(true);
          this.clipboard.setEnabled(useSettingsStore.getState().clipboardSyncEnabled);
          DarpanNative.startClipboardListener();
        },
        onWebRtcDisconnected: () => {
          useSessionStore.getState().setRtcConnected(false);
          DarpanNative.stopClipboardListener();
        },
        onControlPayload: (payloadBase64) => {
          try {
            const bytes = base64ToUint8Array(payloadBase64);
            const unpacked = ControlProtocol.unpackControlMessage(bytes);
            if (unpacked && unpacked.nx !== undefined && unpacked.ny !== undefined) {
              useSessionStore.getState().addTouchIndicator(unpacked.nx, unpacked.ny);
            }
          } catch (_) { }
        },
        onFileBinary: (base64Chunk) => {
          try {
            const bytes = base64ToUint8Array(base64Chunk);
            if (ClipboardSyncManager.isClipboardPacket(bytes)) {
              this.clipboard.setEnabled(useSettingsStore.getState().clipboardSyncEnabled);
              this.clipboard.handleIncomingBinary(bytes);
            } else {
              this.files.handleIncomingBinary(bytes);
            }
          } catch (e) {
            console.warn('onFileBinary processing error:', e);
          }
        },
        onClipboardChanged: (ev) => {
          if (!useSettingsStore.getState().clipboardSyncEnabled) return;
          if (!useSessionStore.getState().rtcConnected) return;
          this.clipboard.setEnabled(true);
          if (ev.kind === 'text' && ev.text) {
            this.clipboard.pushText(ev.text);
          } else if (ev.kind === 'image' && ev.base64) {
            this.clipboard.pushImageBase64(ev.base64);
          }
        },
        onCaptureStopped: (needsReauth) => {
          if (this.signaling.currentRole === 'host') {
            useSessionStore.getState().setCapturePausedBySystem(needsReauth);
          }
        },
        onCaptureResumed: () => {
          useSessionStore.getState().setCapturePausedBySystem(false);
        },
        onHostUnlockedNeedsReauth: () => {
          if (this.signaling.currentRole === 'host') {
            useSessionStore.getState().setCapturePausedBySystem(true);
            setTimeout(() => {
              this.resumeHostCapture();
            }, 250);
          }
        },
        onAudioStateChanged: (state) => {
          useSessionStore.getState().setHostAudioState(state);
        },
        onError: (msg) => {
          useSessionStore.getState().setLastError(msg);
        },
      });
    }

    this.files.setListeners({
      onOffer: (offer) => {
        useSessionStore.getState().addPendingOffer(offer);
      },
      onProgress: (progress) => {
        useSessionStore.getState().updateTransferProgress(progress);
      },
      onComplete: async (id, name, isOutgoing, assembledData, verified = true, errorMessage) => {
        useSessionStore.getState().removePendingOffer(id);
        let savedUri: string | undefined;
        let savedPath: string | undefined;

        if (!isOutgoing && verified && assembledData && DarpanNative.isAvailable) {
          try {
            const saved = await DarpanNative.saveFileToDownloads(
              name,
              uint8ArrayToBase64(assembledData)
            );
            if (saved) {
              savedUri = saved.uri;
              savedPath = saved.displayPath;
            }
          } catch (e: any) {
            console.warn('Failed saving received file to Downloads:', e?.message);
          }
        }

        useSessionStore.getState().addTransferHistory({
          id,
          name,
          isOutgoing,
          success: verified,
          savedUri,
          savedPath,
          error: errorMessage,
        });
      },
    });

    const signalingListeners = {
      onConnectionChange: (status: any) => {
        useSessionStore.getState().setSignalingStatus(status);
      },
      onRegistered: (deviceId: string) => {
        useSessionStore.getState().setDeviceId(deviceId);
      },
      onRoomCreated: (roomId: string, _role: string, members: any[]) => {
        this.offeredPeerId = null;
        this.lastJoinAttemptRoomId = '';
        const pinUsed = this.pendingRoomPin;
        this.pendingRoomPin = undefined;
        useSessionStore.getState().setRoom(roomId, 'host', members);
        useSettingsStore.getState().addRecentRoom(roomId, pinUsed, 'host', Boolean(pinUsed));
        DarpanNative.setKeepScreenOn(true);
      },
      onRoomJoined: async (roomId: string, role: string, members: any[]) => {
        this.offeredPeerId = null;
        this.lastJoinAttemptRoomId = '';
        const pinUsed = this.pendingRoomPin;
        this.pendingRoomPin = undefined;
        const normalizedRole = role === 'host' ? 'host' : 'controller';
        useSessionStore.getState().setRoom(roomId, role as any, members);
        useSettingsStore.getState().addRecentRoom(roomId, pinUsed, normalizedRole, Boolean(pinUsed));
        DarpanNative.setKeepScreenOn(true);

        if (normalizedRole === 'host') {
          this.syncHostControlFlag(members);
          const ready = await this.ensureHostCaptureReady();
          if (ready) {
            this.maybeInitiateHostOffer(this.signaling.members);
          } else {
            useSessionStore.getState().setLastError('Screen capture permission is required to host.');
            this.leaveRoom();
          }
        } else if (DarpanNative.isAvailable && (await DarpanNative.isHostCaptureActive())) {
          // Host slot was already taken by another member; tear down local host capture
          DarpanNative.stopSession();
        }
      },
      onRoomLeft: () => {
        this.offeredPeerId = null;
        DarpanNative.setKeepScreenOn(false);
        useSessionStore.getState().clearRoom();
        DarpanNative.stopSession();
        this.rtc.cleanup();
      },
      onMembersUpdated: (members: any[]) => {
        useSessionStore.getState().setMembers(members);
        this.syncHostControlFlag(members);
        this.maybeInitiateHostOffer(members);
      },
      onMemberJoined: (member: any) => {
        if (member.device_id === this.signaling.deviceId) return;
        this.maybeInitiateHostOffer(this.signaling.members);
      },
      onMemberLeft: (deviceId: string, wasHost: boolean) => {
        if (this.offeredPeerId === deviceId) {
          this.offeredPeerId = null;
          useSessionStore.getState().setRtcConnected(false);
          if (this.signaling.currentRole === 'host' && DarpanNative.isAvailable) {
            DarpanNative.resetHostPeerConnection();
          } else if (this.signaling.currentRole === 'host') {
            this.rtc.cleanup();
          }
        }
        if (wasHost && this.signaling.currentRole !== 'host') {
          useSessionStore.getState().setRtcConnected(false);
          useSessionStore.getState().clearPreviewFrame();
          useSessionStore.getState().setLastError('Host left the room');
        }
      },
      onHostUpdated: (hostDeviceId: string) => {
        useSessionStore.getState().setHostDeviceId(hostDeviceId);
      },
      onScreenShareState: (_deviceId: string, active: boolean) => {
        if (this.signaling.currentRole !== 'host') {
          useSessionStore.getState().setScreenShareActive(active);
          if (!active) {
            useSessionStore.getState().clearPreviewFrame();
          }
        }
      },
      onSignal: async (fromDeviceId: string, signalType: string, sdp?: string, candidate?: any) => {
        this.applyIceConfiguration();
        if (signalType === 'offer' && sdp) {
          // Host always creates the offer; ignore glare offers from joiners
          if (this.signaling.currentRole === 'host') return;
          if (DarpanNative.isAvailable) {
            await DarpanNative.startAsClient(fromDeviceId);
            await DarpanNative.handleRemoteOffer(sdp);
          } else {
            await this.rtc.initPeerConnection(fromDeviceId, false);
            await this.rtc.handleRemoteOffer(sdp);
          }
        } else if (signalType === 'answer' && sdp) {
          if (this.signaling.currentRole !== 'host') return;
          if (DarpanNative.isAvailable) {
            await DarpanNative.handleRemoteAnswer(sdp);
          } else {
            await this.rtc.handleRemoteAnswer(sdp);
          }
        } else if (signalType === 'ice' && candidate) {
          if (DarpanNative.isAvailable) {
            await DarpanNative.handleRemoteIce(candidate);
          } else {
            await this.rtc.handleRemoteIce(candidate);
          }
        }
      },
      onControlRequest: (fromDeviceId: string, displayName: string) => {
        useSessionStore.getState().addControlRequest(fromDeviceId, displayName);
      },
      onControlState: (deviceId: string, state: string) => {
        const myId = useSessionStore.getState().deviceId;
        if (deviceId === myId || !deviceId) {
          useSessionStore
            .getState()
            .setControlState(
              state === 'control_granted' ? 'granted' : state === 'requested' ? 'requested' : 'none'
            );
        }
        // Keep members list control_state synchronized even before next room_state
        const currentMembers = useSessionStore.getState().members;
        const updatedMembers = currentMembers.map((m) =>
          m.device_id === deviceId ? { ...m, control_state: state as any } : m
        );
        useSessionStore.getState().setMembers(updatedMembers);
        this.syncHostControlFlag(updatedMembers);
      },
      onError: (code: string, message: string) => {
        console.warn(`Signaling Error [${code}]:`, message);
        if (code === 'ROOM_NOT_FOUND' && this.lastJoinAttemptRoomId) {
          useSettingsStore.getState().removeRecentRoom(this.lastJoinAttemptRoomId);
          this.lastJoinAttemptRoomId = '';
        }
        useSessionStore.getState().setLastError(`${code}: ${message}`);
      },
    };

    this.signaling = signalingOverride || new SignalingClient(signalingListeners);
    if (signalingOverride) {
      this.signaling.setListeners(signalingListeners);
    }
  }

  private applyIceConfiguration() {
    const { stunUrl, turnUrl, turnUser, turnPass } = useSettingsStore.getState();
    this.rtc.configureIce(stunUrl, turnUrl, turnUser, turnPass);
    if (DarpanNative.isAvailable) {
      DarpanNative.configureIce(stunUrl, turnUrl, turnUser, turnPass);
    }
  }

  private syncHostControlFlag(members: { device_id: string; role: string; control_state: string }[]) {
    if (this.signaling.currentRole !== 'host') return;
    const peerHasControl = members.some(
      (m) => m.device_id !== this.signaling.deviceId && m.role !== 'host' && m.control_state === 'control_granted'
    );
    if (DarpanNative.isAvailable) {
      DarpanNative.setHostControlEnabled(peerHasControl);
    }
  }

  private maybeInitiateHostOffer(members: { device_id: string; role: string }[]) {
    if (this.signaling.currentRole !== 'host') return;
    if (this.hostCaptureInitializing) return;
    const peer = members.find((m) => m.device_id !== this.signaling.deviceId);
    if (!peer) return;
    if (this.offeredPeerId === peer.device_id) return;
    if (useSessionStore.getState().rtcConnected) return;

    this.offeredPeerId = peer.device_id;
    this.applyIceConfiguration();
    if (DarpanNative.isAvailable) {
      DarpanNative.createOffer(peer.device_id);
    } else {
      this.rtc.initPeerConnection(peer.device_id, true);
    }
  }

  async ensureHostCaptureReady(): Promise<boolean> {
    if (!DarpanNative.isAvailable) return true;
    if (await DarpanNative.isHostCaptureActive()) return true;
    if (this.hostCaptureInitializing) return false;
    this.hostCaptureInitializing = true;
    try {
      if (Platform.OS === 'android') {
        if (Platform.Version >= 33) {
          try {
            await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
          } catch (_) {}
        }
        if (Platform.Version >= 29) {
          try {
            await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
          } catch (_) {}
        }
      }
      return await DarpanNative.requestScreenCapture();
    } finally {
      this.hostCaptureInitializing = false;
    }
  }

  static getInstance(): SessionCoordinator {
    if (!SessionCoordinator.instance) {
      SessionCoordinator.instance = new SessionCoordinator();
    }
    return SessionCoordinator.instance;
  }

  getSignaling(): SignalingClient {
    return this.signaling;
  }

  getRtc(): WebRtcSession {
    return this.rtc;
  }

  getFileManager(): FileTransferManager {
    return this.files;
  }

  getClipboardManager(): ClipboardSyncManager {
    return this.clipboard;
  }

  async handleAppForeground() {
    const state = useSessionStore.getState();
    if (DarpanNative.isAvailable && (state.roomId || state.rtcConnected)) {
      DarpanNative.setKeepScreenOn(true);
    }
    if (state.role === 'host' && DarpanNative.isAvailable) {
      const captureActive = await DarpanNative.isHostCaptureActive();
      const locked = await DarpanNative.isDeviceLocked();
      if (!captureActive && !locked) {
        useSessionStore.getState().setCapturePausedBySystem(true);
        await this.resumeHostCapture();
      }
    }
    await this.syncClipboardOnForeground();
  }

  async syncClipboardOnForeground() {
    if (!useSettingsStore.getState().clipboardSyncEnabled) return;
    if (!useSessionStore.getState().rtcConnected) return;
    if (!DarpanNative.isAvailable) return;
    const ev = await DarpanNative.readClipboardIfChanged();
    if (!ev) return;
    this.clipboard.setEnabled(true);
    if (ev.kind === 'text' && ev.text) {
      await this.clipboard.pushText(ev.text);
    } else if (ev.kind === 'image' && ev.base64) {
      await this.clipboard.pushImageBase64(ev.base64);
    }
  }

  connectSignaling() {
    const { signalingUrl, deviceName } = useSettingsStore.getState();
    this.applyIceConfiguration();
    this.signaling.connect(signalingUrl, deviceName);
  }

  createRoom(pin?: string) {
    useSessionStore.getState().setLastError(null);
    this.pendingRoomPin = pin || undefined;
    this.applyIceConfiguration();
    this.signaling.createRoom(pin);
  }

  joinRoom(roomId: string, pin?: string, roleHint: 'host' | 'controller' = 'controller') {
    useSessionStore.getState().setLastError(null);
    this.pendingRoomPin = pin || undefined;
    this.lastJoinAttemptRoomId = roomId.trim().toUpperCase();
    this.applyIceConfiguration();
    this.signaling.joinRoom(roomId, pin, roleHint);
  }

  async resumeHostCapture(): Promise<boolean> {
    if (this.resumingCapture) return false;
    if (this.signaling.currentRole !== 'host') return false;
    if (!DarpanNative.isAvailable) return false;
    if (await DarpanNative.isDeviceLocked()) {
      return false;
    }
    this.resumingCapture = true;
    try {
      const ok = await DarpanNative.resumeScreenCapture();
      if (ok) {
        useSessionStore.getState().setCapturePausedBySystem(false);
        this.signaling.setScreenShare(true);
      }
      return ok;
    } finally {
      this.resumingCapture = false;
    }
  }

  leaveRoom() {
    this.offeredPeerId = null;
    DarpanNative.setKeepScreenOn(false);
    DarpanNative.stopClipboardListener();
    this.signaling.leaveRoom();
    DarpanNative.stopSession();
    this.rtc.cleanup();
    useSessionStore.getState().clearRoom();
  }

  setHostSpeakerMode(mode: 0 | 1 | 2) {
    DarpanNative.setHostSpeakerMode(mode);
  }

  setAudioStreamEnabled(enabled: boolean) {
    DarpanNative.setAudioStreamEnabled(enabled);
  }

  refreshAudioPermission() {
    DarpanNative.refreshAudioPermission();
  }

  setScreenShareActive(active: boolean) {
    useSessionStore.getState().setScreenShareActive(active);
    if (DarpanNative.isAvailable) {
      DarpanNative.setScreenShareActive(active);
    }
    this.signaling.setScreenShare(active);
  }

  requestControl() {
    this.signaling.requestControl();
    useSessionStore.getState().setControlState('requested');
  }

  grantControl(deviceId: string) {
    this.signaling.grantControl(deviceId);
    useSessionStore.getState().removeControlRequest(deviceId);
    if (DarpanNative.isAvailable) {
      DarpanNative.setHostControlEnabled(true);
    }
  }

  revokeControl(deviceId: string) {
    this.signaling.revokeControl(deviceId);
    if (DarpanNative.isAvailable && this.signaling.currentRole === 'host') {
      DarpanNative.setHostControlEnabled(false);
    }
  }

  sendControlPayload(bytes: Uint8Array) {
    if (DarpanNative.isAvailable) {
      DarpanNative.sendControlBase64(uint8ArrayToBase64(bytes));
    } else {
      this.rtc.sendControlBinary(bytes);
    }
  }

  sendFile(name: string, data: Uint8Array) {
    return this.files.sendFile(name, data);
  }

  async pickAndSendFile(): Promise<{ started: boolean; name?: string; error?: string }> {
    if (!DarpanNative.isAvailable) {
      return { started: false, error: 'Native file picker is only available on Android builds' };
    }
    try {
      const picked = await DarpanNative.pickFile();
      if (!picked) {
        return { started: false };
      }
      const bytes = base64ToUint8Array(picked.base64);
      await this.files.sendFile(picked.name, bytes);
      return { started: true, name: picked.name };
    } catch (e: any) {
      return { started: false, error: e?.message || 'Failed to pick file' };
    }
  }

  cancelFileTransfer(id: number) {
    return this.files.cancelTransfer(id);
  }

  acceptFileOffer(id: number) {
    this.files.acceptOffer(id);
    useSessionStore.getState().removePendingOffer(id);
  }

  rejectFileOffer(id: number) {
    this.files.rejectOffer(id);
    useSessionStore.getState().removePendingOffer(id);
  }

  async openSavedFile(uri: string): Promise<boolean> {
    return await DarpanNative.openSavedFile(uri);
  }
}

export const coordinator = SessionCoordinator.getInstance();
