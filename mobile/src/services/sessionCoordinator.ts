import { SignalingClient } from './signaling/SignalingClient';
import { WebRtcSession } from './webrtc/WebRtcSession';
import { FileTransferManager } from './fileTransfer/FileTransferManager';
import { useSessionStore } from '../store/sessionStore';
import { useSettingsStore } from '../store/settingsStore';
import { ControlProtocol } from './protocol/ControlProtocol';
import { DarpanNative } from './native/DarpanNative';
import { uint8ArrayToBase64, base64ToUint8Array } from '../utils/base64';

class SessionCoordinator {
  private static instance: SessionCoordinator;
  private signaling: SignalingClient;
  private rtc: WebRtcSession;
  private files: FileTransferManager;

  private constructor() {
    this.files = new FileTransferManager();
    this.rtc = new WebRtcSession(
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
          if (unpacked) {
            if (unpacked.nx !== undefined && unpacked.ny !== undefined) {
              const x = (unpacked.nx / 65535) * 400;
              const y = (unpacked.ny / 65535) * 800;
              useSessionStore.getState().addTouchIndicator(x, y);
            }
          }
        },
        onLocalOffer: (sdp) => {
          const hostId = this.signaling.hostDeviceId;
          const target = this.signaling.currentRole === 'host' ? this.signaling.members.find(m => m.device_id !== this.signaling.deviceId)?.device_id : hostId;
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
        },
      },
      this.files
    );

    // Ensure file manager always has a binary sender wired to Native or WebRTC
    this.files.setSendBinary((bytes: Uint8Array) => {
      if (DarpanNative.isAvailable) {
        DarpanNative.sendFileBase64(uint8ArrayToBase64(bytes));
      } else {
        this.rtc.sendFilesBinary(bytes);
      }
    });

    // Bind Native Module listeners when running on Android
    if (DarpanNative.isAvailable) {
      DarpanNative.setListeners({
        onLocalOffer: (sdp, targetDeviceId) => {
          const hostId = this.signaling.hostDeviceId;
          const target = targetDeviceId || (this.signaling.currentRole === 'host'
            ? this.signaling.members.find(m => m.device_id !== this.signaling.deviceId)?.device_id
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
        },
        onWebRtcDisconnected: () => {
          useSessionStore.getState().setRtcConnected(false);
        },
        onControlPayload: (payloadBase64) => {
          try {
            const bytes = base64ToUint8Array(payloadBase64);
            const unpacked = ControlProtocol.unpackControlMessage(bytes);
            if (unpacked && unpacked.nx !== undefined && unpacked.ny !== undefined) {
              const x = (unpacked.nx / 65535) * 400;
              const y = (unpacked.ny / 65535) * 800;
              useSessionStore.getState().addTouchIndicator(x, y);
            }
          } catch (_) {}
        },
        onFileBinary: (base64Chunk) => {
          try {
            const bytes = base64ToUint8Array(base64Chunk);
            this.files.handleIncomingBinary(bytes);
          } catch (e) {
            console.warn('onFileBinary processing error:', e);
          }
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
      onComplete: (id, name, isOutgoing) => {
        useSessionStore.getState().addTransferHistory(id, name, isOutgoing, true);
        useSessionStore.getState().removePendingOffer(id);
      },
    });

    this.signaling = new SignalingClient({
      onConnectionChange: (status) => {
        useSessionStore.getState().setSignalingStatus(status);
      },
      onRegistered: (deviceId) => {
        useSessionStore.getState().setDeviceId(deviceId);
      },
      onRoomCreated: (roomId, role, members) => {
        useSessionStore.getState().setRoom(roomId, 'host', members);
      },
      onRoomJoined: (roomId, role, members) => {
        useSessionStore.getState().setRoom(roomId, role as any, members);
      },
      onRoomLeft: () => {
        useSessionStore.getState().clearRoom();
        DarpanNative.stopSession();
        this.rtc.cleanup();
      },
      onMembersUpdated: (members) => {
        useSessionStore.getState().setMembers(members);
        // If host and peer joined but RTC not connected yet, initiate offer to the peer
        if (this.signaling.currentRole === 'host' && !useSessionStore.getState().rtcConnected) {
          const peer = members.find((m) => m.device_id !== this.signaling.deviceId);
          if (peer) {
            if (DarpanNative.isAvailable) {
              DarpanNative.createOffer(peer.device_id);
            } else {
              this.rtc.initPeerConnection(peer.device_id, true);
            }
          }
        }
      },
      onMemberJoined: (member) => {
        if (member.device_id === this.signaling.deviceId) return;
        // Host creates offer to the newly joined peer
        if (this.signaling.currentRole === 'host') {
          if (DarpanNative.isAvailable) {
            DarpanNative.createOffer(member.device_id);
          } else {
            this.rtc.initPeerConnection(member.device_id, true);
          }
        }
      },
      onHostUpdated: (hostDeviceId) => {
        useSessionStore.getState().setHostDeviceId(hostDeviceId);
      },
      onSignal: async (fromDeviceId, signalType, sdp, candidate) => {
        if (signalType === 'offer' && sdp) {
          if (DarpanNative.isAvailable) {
            await DarpanNative.startAsClient(fromDeviceId);
            await DarpanNative.handleRemoteOffer(sdp);
          } else {
            await this.rtc.initPeerConnection(fromDeviceId, false);
            await this.rtc.handleRemoteOffer(sdp);
          }
        } else if (signalType === 'answer' && sdp) {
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
      onControlRequest: (fromDeviceId, displayName) => {
        useSessionStore.getState().addControlRequest(fromDeviceId, displayName);
      },
      onControlState: (deviceId, state) => {
        const myId = useSessionStore.getState().deviceId;
        if (deviceId === myId || !deviceId) {
          useSessionStore.getState().setControlState(
            state === 'control_granted' ? 'granted' : state === 'requested' ? 'requested' : 'none'
          );
        }
      },
      onError: (code, message) => {
        console.warn(`Signaling Error [${code}]:`, message);
      },
    });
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

  connectSignaling() {
    const { signalingUrl, deviceName } = useSettingsStore.getState();
    this.signaling.connect(signalingUrl, deviceName);
  }

  createRoom(pin?: string) {
    this.signaling.createRoom(pin);
  }

  joinRoom(roomId: string, pin?: string) {
    this.signaling.joinRoom(roomId, pin, 'controller');
    useSettingsStore.getState().addRecentRoom(roomId, pin);
  }

  leaveRoom() {
    this.signaling.leaveRoom();
    DarpanNative.stopSession();
    this.rtc.cleanup();
  }

  requestControl() {
    this.signaling.requestControl();
    useSessionStore.getState().setControlState('requested');
  }

  grantControl(deviceId: string) {
    this.signaling.grantControl(deviceId);
    useSessionStore.getState().removeControlRequest(deviceId);
  }

  revokeControl(deviceId: string) {
    this.signaling.revokeControl(deviceId);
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

  acceptFileOffer(id: number) {
    this.files.acceptOffer(id);
    useSessionStore.getState().removePendingOffer(id);
  }

  rejectFileOffer(id: number) {
    this.files.rejectOffer(id);
    useSessionStore.getState().removePendingOffer(id);
  }
}

export const coordinator = SessionCoordinator.getInstance();
