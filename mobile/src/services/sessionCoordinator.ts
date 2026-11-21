import { SignalingClient } from './signaling/SignalingClient';
import { WebRtcSession } from './webrtc/WebRtcSession';
import { FileTransferManager } from './fileTransfer/FileTransferManager';
import { useSessionStore } from '../store/sessionStore';
import { useSettingsStore } from '../store/settingsStore';
import { ControlProtocol } from './protocol/ControlProtocol';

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
          // When phone is host and desktop sends control:
          const unpacked = ControlProtocol.unpackControlMessage(data);
          if (unpacked) {
            // Visual indicator on phone
            if (unpacked.nx !== undefined && unpacked.ny !== undefined) {
              const x = (unpacked.nx / 65535) * 400; // mapped to screen space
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

    this.files.setListeners({
      onOffer: (offer) => {
        useSessionStore.getState().addPendingOffer(offer);
      },
      onProgress: (progress) => {
        useSessionStore.getState().updateTransferProgress(progress);
      },
      onComplete: (id, name, isOutgoing, data) => {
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
        this.rtc.cleanup();
      },
      onMembersUpdated: (members) => {
        useSessionStore.getState().setMembers(members);
      },
      onHostUpdated: (hostDeviceId) => {
        useSessionStore.getState().setHostDeviceId(hostDeviceId);
      },
      onSignal: (fromDeviceId, signalType, sdp, candidate) => {
        if (signalType === 'offer' && sdp) {
          this.rtc.initPeerConnection(fromDeviceId, false);
          this.rtc.handleRemoteOffer(sdp);
        } else if (signalType === 'answer' && sdp) {
          this.rtc.handleRemoteAnswer(sdp);
        } else if (signalType === 'ice' && candidate) {
          this.rtc.handleRemoteIce(candidate);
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
    this.rtc.sendControlBinary(bytes);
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
