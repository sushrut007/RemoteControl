import { PreviewProtocol, PreviewFrame } from '../protocol/PreviewProtocol';
import { FileTransferManager } from '../fileTransfer/FileTransferManager';
import { ClipboardSyncManager } from '../clipboard/ClipboardSyncManager';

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
  private clipboardManager: ClipboardSyncManager | null = null;
  private previewChannel: any = null;
  private controlChannel: any = null;
  private filesChannel: any = null;
  private pc: any = null;
  private remoteDeviceId: string = '';
  private isHost: boolean = false;
  private stunUrl: string = 'stun:stun.l.google.com:19302';
  private turnUrl: string = '';
  private turnUser: string = '';
  private turnPass: string = '';
  private isConnected: boolean = false;

  constructor(
    callbacks: WebRtcCallbacks,
    fileManager?: FileTransferManager,
    clipboardManager?: ClipboardSyncManager
  ) {
    this.callbacks = callbacks;
    this.fileManager = fileManager || new FileTransferManager();
    this.clipboardManager = clipboardManager || null;
    this.fileManager.setSendBinary(this.sendFilesBinary.bind(this));
    this.fileManager.setBackpressureProvider(() => this.getFilesBufferedAmount());
  }

  get files(): FileTransferManager {
    return this.fileManager;
  }

  get active(): boolean {
    return this.pc !== null;
  }

  configureIce(stunUrl: string, turnUrl: string = '', turnUser: string = '', turnPass: string = '') {
    this.stunUrl = stunUrl || 'stun:stun.l.google.com:19302';
    this.turnUrl = turnUrl || '';
    this.turnUser = turnUser || '';
    this.turnPass = turnPass || '';
  }

  private buildIceServers(): any[] {
    const servers: any[] = [{ urls: this.stunUrl }];
    if (this.turnUrl) {
      const turn: any = { urls: this.turnUrl };
      if (this.turnUser) turn.username = this.turnUser;
      if (this.turnPass) turn.credential = this.turnPass;
      servers.push(turn);
    }
    return servers;
  }

  async initPeerConnection(remoteDeviceId: string, isHost: boolean) {
    this.remoteDeviceId = remoteDeviceId;
    this.isHost = isHost;
    this.cleanup();

    try {
      let RTCPeerConnection: any;
      try {
        const webrtc = require('react-native-webrtc');
        RTCPeerConnection = webrtc.RTCPeerConnection;
      } catch (_) {
        // Fallback in pure JS / Jest / web without react-native-webrtc
      }

      if (RTCPeerConnection) {
        const config = {
          iceServers: this.buildIceServers(),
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

    channel.onclose = () => {};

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
        if (ClipboardSyncManager.isClipboardPacket(data)) {
          this.clipboardManager?.handleIncomingBinary(data);
        } else {
          this.fileManager.handleIncomingBinary(data);
        }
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

  sendControlBinary(bytes: Uint8Array): boolean {
    if (this.controlChannel && this.controlChannel.readyState === 'open') {
      this.controlChannel.send(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      return true;
    }
    return false;
  }

  sendPreviewBinary(bytes: Uint8Array): boolean {
    if (this.previewChannel && this.previewChannel.readyState === 'open') {
      this.previewChannel.send(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      return true;
    }
    return false;
  }

  sendFilesBinary(bytes: Uint8Array): boolean {
    if (this.filesChannel && this.filesChannel.readyState === 'open') {
      this.filesChannel.send(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      return true;
    }
    return false;
  }

  getFilesBufferedAmount(): number {
    return typeof this.filesChannel?.bufferedAmount === 'number' ? this.filesChannel.bufferedAmount : 0;
  }

  isFilesChannelOpen(): boolean {
    return this.filesChannel?.readyState === 'open';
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
