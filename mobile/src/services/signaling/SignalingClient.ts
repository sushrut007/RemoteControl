import { ConnectionState, RoomMember, SignalingListeners } from './types';

export const SIGNALING_PROTOCOL_VERSION = 1;

export class SignalingClient {
  private ws: WebSocket | null = null;
  private url: string = '';
  private deviceName: string = 'Android Expo Client';
  private pingInterval: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private isExplicitDisconnect = false;
  private listeners: Partial<SignalingListeners> = {};

  deviceId: string = '';
  currentRoomId: string = '';
  currentRole: 'host' | 'controller' | 'viewer' | null = null;
  hostDeviceId: string = '';
  members: RoomMember[] = [];

  constructor(listeners: Partial<SignalingListeners> = {}) {
    this.listeners = listeners;
  }

  setListeners(listeners: Partial<SignalingListeners>) {
    this.listeners = { ...this.listeners, ...listeners };
  }

  connect(url: string, deviceName: string = 'Android Expo') {
    this.url = url;
    this.deviceName = deviceName;
    this.isExplicitDisconnect = false;
    this.cleanupSocket();

    this.listeners.onConnectionChange?.('connecting');

    try {
      this.ws = new WebSocket(url);
      this.ws.onopen = this.handleOpen.bind(this);
      this.ws.onmessage = this.handleMessage.bind(this);
      this.ws.onclose = this.handleClose.bind(this);
      this.ws.onerror = this.handleError.bind(this);
    } catch (err: any) {
      this.listeners.onError?.('WS_INIT_ERROR', err?.message || 'WebSocket init failed');
      this.scheduleReconnect();
    }
  }

  disconnect() {
    this.isExplicitDisconnect = true;
    this.cleanupSocket();
    this.currentRoomId = '';
    this.currentRole = null;
    this.hostDeviceId = '';
    this.members = [];
    this.listeners.onConnectionChange?.('disconnected');
  }

  private cleanupSocket() {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onclose = null;
      this.ws.onerror = null;
      try {
        this.ws.close();
      } catch (_) {}
      this.ws = null;
    }
  }

  private scheduleReconnect() {
    if (this.isExplicitDisconnect || this.reconnectTimer) return;
    this.listeners.onConnectionChange?.('reconnecting');
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.isExplicitDisconnect && this.url) {
        this.connect(this.url, this.deviceName);
      }
    }, 3000);
  }

  private handleOpen() {
    this.listeners.onConnectionChange?.('connected');
    // Start heartbeat
    this.pingInterval = setInterval(() => {
      this.send({ v: SIGNALING_PROTOCOL_VERSION, type: 'ping' });
    }, 15000);

    // Register device
    this.sendHello(this.deviceName);
  }

  private handleClose() {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    if (!this.isExplicitDisconnect) {
      this.scheduleReconnect();
    } else {
      this.listeners.onConnectionChange?.('disconnected');
    }
  }

  private handleError(event: any) {
    this.listeners.onError?.('WS_ERROR', event?.message || 'WebSocket connection error');
  }

  private handleMessage(event: WebSocketMessageEvent) {
    try {
      const data = JSON.parse(event.data);
      if (!data || typeof data !== 'object') return;
      const type = data.type;

      switch (type) {
        case 'hello_ok':
          this.deviceId = data.device_id;
          this.listeners.onRegistered?.(this.deviceId);
          break;

        case 'room_created':
          this.currentRoomId = data.room_id;
          this.currentRole = 'host';
          this.hostDeviceId = this.deviceId;
          this.members = data.members || [];
          this.listeners.onRoomCreated?.(this.currentRoomId, this.currentRole, this.members);
          this.listeners.onMembersUpdated?.(this.members);
          break;

        case 'room_joined':
          this.currentRoomId = data.room_id;
          this.currentRole = data.role || 'controller';
          this.members = data.members || [];
          this.syncHostFromMembers();
          this.listeners.onRoomJoined?.(this.currentRoomId, this.currentRole || 'controller', this.members);
          this.listeners.onMembersUpdated?.(this.members);
          break;

        case 'room_left':
          this.currentRoomId = '';
          this.currentRole = null;
          this.members = [];
          this.listeners.onRoomLeft?.();
          this.listeners.onMembersUpdated?.([]);
          break;

        case 'room_state':
          if (data.host_device_id) {
            this.hostDeviceId = data.host_device_id;
          }
          if (Array.isArray(data.members)) {
            this.members = data.members;
            this.syncHostFromMembers();
            this.listeners.onMembersUpdated?.(this.members);
          }
          break;

        case 'member_joined':
          if (data.member) {
            this.members = [...this.members.filter(m => m.device_id !== data.member.device_id), data.member];
            this.listeners.onMemberJoined?.(data.member);
            this.listeners.onMembersUpdated?.(this.members);
          }
          break;

        case 'member_left':
          const did = data.device_id;
          const wasHost = did === this.hostDeviceId;
          this.members = this.members.filter(m => m.device_id !== did);
          this.listeners.onMemberLeft?.(did, wasHost);
          this.listeners.onMembersUpdated?.(this.members);
          break;

        case 'screen_share_state':
          this.listeners.onScreenShareState?.(data.device_id, data.active ?? true);
          break;

        case 'signal':
          this.listeners.onSignal?.(
            data.from_device_id,
            data.signal_type,
            data.sdp,
            data.candidate
          );
          break;

        case 'control_request':
          this.listeners.onControlRequest?.(data.device_id || data.from_device_id, data.display_name || 'Controller');
          break;

        case 'control_state':
          this.listeners.onControlState?.(data.device_id, data.state);
          break;

        case 'control_granted':
          this.listeners.onControlState?.(data.device_id || this.deviceId, 'control_granted');
          break;

        case 'control_revoked':
          this.listeners.onControlState?.(data.device_id || this.deviceId, 'view_only');
          break;

        case 'error':
          this.listeners.onError?.(data.code || 'UNKNOWN', data.message || 'Server error');
          break;
      }
    } catch (err: any) {
      console.warn('Failed to parse signaling message:', err);
    }
  }

  private syncHostFromMembers() {
    const host = this.members.find(m => m.role === 'host');
    if (host) {
      this.hostDeviceId = host.device_id;
      this.listeners.onHostUpdated?.(this.hostDeviceId);
    }
  }

  send(payload: any): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.ws.send(JSON.stringify(payload));
    return true;
  }

  sendHello(deviceName: string) {
    this.send({
      v: SIGNALING_PROTOCOL_VERSION,
      type: 'hello',
      device_name: deviceName,
      client_platform: 'android',
    });
  }

  createRoom(pin?: string) {
    const payload: any = {
      v: SIGNALING_PROTOCOL_VERSION,
      type: 'create_room',
    };
    if (pin) payload.pin = pin;
    this.send(payload);
  }

  joinRoom(roomId: string, pin?: string, roleHint?: string) {
    const payload: any = {
      v: SIGNALING_PROTOCOL_VERSION,
      type: 'join_room',
      room_id: roomId.trim().toUpperCase(),
    };
    if (pin) payload.pin = pin;
    if (roleHint) payload.role_hint = roleHint;
    this.send(payload);
  }

  leaveRoom() {
    this.send({
      v: SIGNALING_PROTOCOL_VERSION,
      type: 'leave_room',
    });
  }

  sendSignalOffer(targetDeviceId: string, sdp: string) {
    this.send({
      v: SIGNALING_PROTOCOL_VERSION,
      type: 'signal',
      signal_type: 'offer',
      target_device_id: targetDeviceId,
      sdp,
    });
  }

  sendSignalAnswer(targetDeviceId: string, sdp: string) {
    this.send({
      v: SIGNALING_PROTOCOL_VERSION,
      type: 'signal',
      signal_type: 'answer',
      target_device_id: targetDeviceId,
      sdp,
    });
  }

  sendSignalIce(targetDeviceId: string, candidate: any) {
    this.send({
      v: SIGNALING_PROTOCOL_VERSION,
      type: 'signal',
      signal_type: 'ice',
      target_device_id: targetDeviceId,
      candidate,
    });
  }

  requestControl() {
    this.send({
      v: SIGNALING_PROTOCOL_VERSION,
      type: 'request_control',
      host_device_id: this.hostDeviceId,
    });
  }

  grantControl(targetDeviceId: string) {
    this.send({
      v: SIGNALING_PROTOCOL_VERSION,
      type: 'grant_control',
      target_device_id: targetDeviceId,
    });
  }

  revokeControl(targetDeviceId: string) {
    this.send({
      v: SIGNALING_PROTOCOL_VERSION,
      type: 'revoke_control',
      target_device_id: targetDeviceId,
    });
  }

  setScreenShare(active: boolean) {
    this.send({
      v: SIGNALING_PROTOCOL_VERSION,
      type: 'set_screen_share',
      active,
    });
  }
}
