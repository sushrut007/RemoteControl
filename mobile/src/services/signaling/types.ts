export interface RoomMember {
  device_id: string;
  display_name: string;
  role: 'host' | 'controller' | 'viewer';
  control_state: 'view_only' | 'requested' | 'control_granted' | 'denied';
}

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface SignalMessage {
  type: 'offer' | 'answer' | 'ice';
  sdp?: string;
  candidate?: {
    candidate: string;
    sdpMid?: string;
    sdpMLineIndex?: number;
  };
}

export interface SignalingListeners {
  onConnectionChange: (state: ConnectionState) => void;
  onRegistered: (deviceId: string) => void;
  onRoomCreated: (roomId: string, role: string, members: RoomMember[]) => void;
  onRoomJoined: (roomId: string, role: string, members: RoomMember[]) => void;
  onRoomLeft: () => void;
  onMembersUpdated: (members: RoomMember[]) => void;
  onMemberJoined: (member: RoomMember) => void;
  onMemberLeft: (deviceId: string, wasHost: boolean) => void;
  onHostUpdated: (hostDeviceId: string) => void;
  onScreenShareState: (deviceId: string, active: boolean) => void;
  onSignal: (fromDeviceId: string, signalType: 'offer' | 'answer' | 'ice', sdp?: string, candidate?: any) => void;
  onControlRequest: (fromDeviceId: string, displayName: string) => void;
  onControlState: (deviceId: string, state: string) => void;
  onError: (code: string, message: string) => void;
}
