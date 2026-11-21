import { ControlProtocol } from '../protocol/ControlProtocol';
import { PreviewProtocol, PreviewFrame } from '../protocol/PreviewProtocol';
import { FileTransferManager } from '../fileTransfer/FileTransferManager';

export interface WebRtcCallbacks {
  onConnected: () => void;
  onDisconnected: () => void;
  onPreviewFrame: (frame: PreviewFrame) => void;
  onControlPayload: (data: Uint8Array) => void;
  onLocalOffer: (sdp: string) => void;
  onLocalAnswer: (sdp: string, targetDeviceId: string) => void;
  onLocalIceCandidate: (targetDeviceId: string, candidate: any) => void;
  onError: (error: string) => void;
}

export class WebRtcSession {
  private callbacks: WebRtcCallbacks;
  private fileManager: FileTransferManager;
  private previewChannel: any = null;
  private controlChannel: any = null;
  private filesChannel: any = null;
  private pc: any = null;
  private remoteDeviceId: string = '';
  private isHost: boolean = false;
  private stunUrl: string = 'stun:stun.l.google.com:19302';
  private isConnected: boolean = false;

  constructor(callbacks: WebRtcCallbacks, fileManager?: FileTransferManager) {
    this.callbacks = callbacks;
    this.fileManager = fileManager || new FileTransferManager();
    this.fileManager.setSendBinary(this.sendFilesBinary.bind(this));
  }

  get files(): FileTransferManager {
    return this.fileManager;
  }

  configureIce(stunUrl: string) {
    this.stunUrl = stunUrl || 'stun:stun.l.google.com:19302';
  }

  /**
   * Initializes WebRTC peer connection.
   * Dynamically loads react-native-webrtc if available in environment.
   */
  async initPeerConnection(remoteDeviceId: string, isHost: boolean) {
    this.remoteDeviceId = remoteDeviceId;
    this.isHost = isHost;
    this.cleanup();

    try {
      // Dynamic import of react-native-webrtc if in native runtime
      let RTCPeerConnection: any;
      try {
        const webrtc = require('react-native-webrtc');
        RTCPeerConnection = webrtc.RTCPeerConnection;
      } catch (_) {
        // Fallback or simulated RTC in pure JS/dev environment
      }

      if (RTCPeerConnection) {
        const config = {
          iceServers: [{ urls: this.stunUrl }],
        };
        this.pc = new RTCPeerConnection(config);

        this.pc.onconnectionstatechange = () => {
          const state = this.pc?.connectionState;
          if (state === 'connected') {
            this.isConnected = true;
            this.callbacks.onConnected();
          } else if (state === 'disconnected' || state === 'failed' || state === 'closed') {
            this.isConnected = false;
            this.callbacks.onDisconnected();
          }
        };

        this.pc.onicecandidate = (event: any) => {
          if (event?.candidate && this.remoteDeviceId) {
            this.callbacks.onLocalIceCandidate(this.remoteDeviceId, {
              candidate: event.candidate.candidate,
              sdpMid: event.candidate.sdpMid,
              sdpMLineIndex: event.candidate.sdpMLineIndex,
            });
          }
        };

        if (this.isHost) {
          // Host creates data channels
          this.previewChannel = this.pc.createDataChannel('darpan.preview');
          this.controlChannel = this.pc.createDataChannel('darpan.control');
          this.filesChannel = this.pc.createDataChannel('darpan.files');

          this.wireDataChannel(this.previewChannel, 'darpan.preview');
          this.wireDataChannel(this.controlChannel, 'darpan.control');
          this.wireDataChannel(this.filesChannel, 'darpan.files');

          const offer = await this.pc.createOffer();
          await this.pc.setLocalDescription(offer);
          this.callbacks.onLocalOffer(offer.sdp);
        } else {
          // Client waits for data channels
          this.pc.ondatachannel = (event: any) => {
            const channel = event.channel;
            this.wireDataChannel(channel, channel.label);
          };
        }
      }
    } catch (err: any) {
      this.callbacks.onError(err?.message || 'Failed to initialize WebRTC');
    }
  }

  private wireDataChannel(channel: any, label: string) {
    if (!channel) return;
    channel.binaryType = 'arraybuffer';

    channel.onopen = () => {
      if (label === 'darpan.control' || label === 'darpan.preview') {
        this.isConnected = true;
        this.callbacks.onConnected();
      }
    };

    channel.onclose = () => {
      // Handle channel closure
    };

    channel.onmessage = (event: any) => {
      const data = new Uint8Array(event.data);
      if (label === 'darpan.preview') {
        const frame = PreviewProtocol.unpackPreview(data);
        if (frame) {
          this.callbacks.onPreviewFrame(frame);
        }
      } else if (label === 'darpan.control') {
        this.callbacks.onControlPayload(data);
      } else if (label === 'darpan.files') {
        this.fileManager.handleIncomingBinary(data);
      }
    };

    if (label === 'darpan.preview') this.previewChannel = channel;
    if (label === 'darpan.control') this.controlChannel = channel;
    if (label === 'darpan.files') this.filesChannel = channel;
  }

  async handleRemoteOffer(sdp: string) {
    if (!this.pc) return;
    try {
      const { RTCSessionDescription } = require('react-native-webrtc');
      await this.pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp }));
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      this.callbacks.onLocalAnswer(answer.sdp, this.remoteDeviceId);
    } catch (err: any) {
      this.callbacks.onError(err?.message || 'Error handling remote offer');
    }
  }

  async handleRemoteAnswer(sdp: string) {
    if (!this.pc) return;
    try {
      const { RTCSessionDescription } = require('react-native-webrtc');
      await this.pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp }));
    } catch (err: any) {
      this.callbacks.onError(err?.message || 'Error handling remote answer');
    }
  }

  async handleRemoteIce(candidate: any) {
    if (!this.pc || !candidate) return;
    try {
      const { RTCIceCandidate } = require('react-native-webrtc');
      const ice = new RTCIceCandidate({
        candidate: candidate.candidate,
        sdpMid: candidate.sdpMid,
        sdpMLineIndex: candidate.sdpMLineIndex,
      });
      await this.pc.addIceCandidate(ice);
    } catch (err: any) {
      console.warn('Error adding ICE candidate:', err);
    }
  }

  sendControlBinary(bytes: Uint8Array) {
    if (this.controlChannel && this.controlChannel.readyState === 'open') {
      this.controlChannel.send(bytes.buffer);
    }
  }

  sendPreviewBinary(bytes: Uint8Array) {
    if (this.previewChannel && this.previewChannel.readyState === 'open') {
      this.previewChannel.send(bytes.buffer);
    }
  }

  sendFilesBinary(bytes: Uint8Array) {
    if (this.filesChannel && this.filesChannel.readyState === 'open') {
      this.filesChannel.send(bytes.buffer);
    }
  }

  cleanup() {
    this.isConnected = false;
    try {
      this.previewChannel?.close();
      this.controlChannel?.close();
      this.filesChannel?.close();
      this.pc?.close();
    } catch (_) {}
    this.previewChannel = null;
    this.controlChannel = null;
    this.filesChannel = null;
    this.pc = null;
  }
}
