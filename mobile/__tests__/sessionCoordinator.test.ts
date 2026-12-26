jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

import { SessionCoordinator } from '../src/services/sessionCoordinator';
import { SignalingClient } from '../src/services/signaling/SignalingClient';
import { useSessionStore } from '../src/store/sessionStore';
import { useSettingsStore } from '../src/store/settingsStore';

describe('SessionCoordinator signaling & WebRTC offer guard', () => {
  beforeEach(() => {
    useSessionStore.getState().clearRoom();
    useSessionStore.getState().setDeviceId('');
    useSettingsStore.setState({ recentRooms: [] });
  });

  test('host initiates exactly one WebRTC offer when member_joined and room_state both fire', async () => {
    const initMock = jest.fn().mockResolvedValue(undefined);
    const cleanupMock = jest.fn();
    const fakeRtc: any = {
      initPeerConnection: initMock,
      cleanup: cleanupMock,
      configureIce: jest.fn(),
      sendControlBinary: jest.fn(),
      sendFilesBinary: jest.fn(),
      getFilesBufferedAmount: jest.fn().mockReturnValue(0),
      handleRemoteOffer: jest.fn(),
      handleRemoteAnswer: jest.fn(),
      handleRemoteIce: jest.fn(),
    };

    const fakeSignaling = new SignalingClient();
    const coord = new SessionCoordinator(fakeSignaling, fakeRtc);

    // Wire listeners via SignalingClient message handler
    const listeners = (coord as any).signaling;
    expect(listeners).toBe(fakeSignaling);

    // Simulate hello_ok -> room_created -> member_joined + room_state
    (fakeSignaling as any).handleMessage({
      data: JSON.stringify({ type: 'hello_ok', device_id: 'host-1' }),
    } as any);
    (fakeSignaling as any).handleMessage({
      data: JSON.stringify({
        type: 'room_created',
        room_id: 'ROOM1',
        role: 'host',
        members: [
          { device_id: 'host-1', display_name: 'Phone', role: 'host', control_state: 'control_granted' },
        ],
      }),
    } as any);

    // Peer joins -> server emits member_joined followed immediately by room_state
    (fakeSignaling as any).handleMessage({
      data: JSON.stringify({
        type: 'member_joined',
        member: { device_id: 'pc-1', display_name: 'Windows PC', role: 'controller', control_state: 'view_only' },
      }),
    } as any);
    (fakeSignaling as any).handleMessage({
      data: JSON.stringify({
        type: 'room_state',
        host_device_id: 'host-1',
        members: [
          { device_id: 'host-1', display_name: 'Phone', role: 'host', control_state: 'control_granted' },
          { device_id: 'pc-1', display_name: 'Windows PC', role: 'controller', control_state: 'view_only' },
        ],
      }),
    } as any);

    // Must have initiated offer ONLY ONCE for pc-1
    expect(initMock).toHaveBeenCalledTimes(1);
    expect(initMock).toHaveBeenCalledWith('pc-1', true);

    // If pc-1 leaves and pc-2 joins, host should send one fresh offer to pc-2
    (fakeSignaling as any).handleMessage({
      data: JSON.stringify({ type: 'member_left', device_id: 'pc-1' }),
    } as any);
    (fakeSignaling as any).handleMessage({
      data: JSON.stringify({
        type: 'member_joined',
        member: { device_id: 'pc-2', display_name: 'PC 2', role: 'controller', control_state: 'view_only' },
      }),
    } as any);

    expect(initMock).toHaveBeenCalledTimes(2);
    expect(initMock).toHaveBeenLastCalledWith('pc-2', true);
  });

  test('updates controlState and screenShareActive from signaling events', () => {
    const fakeRtc: any = {
      initPeerConnection: jest.fn(),
      cleanup: jest.fn(),
      configureIce: jest.fn(),
      sendControlBinary: jest.fn(),
      sendFilesBinary: jest.fn(),
      getFilesBufferedAmount: jest.fn().mockReturnValue(0),
      handleRemoteOffer: jest.fn(),
      handleRemoteAnswer: jest.fn(),
      handleRemoteIce: jest.fn(),
    };
    const fakeSignaling = new SignalingClient();
    new SessionCoordinator(fakeSignaling, fakeRtc);

    (fakeSignaling as any).handleMessage({
      data: JSON.stringify({ type: 'hello_ok', device_id: 'ctrl-1' }),
    } as any);
    (fakeSignaling as any).handleMessage({
      data: JSON.stringify({
        type: 'room_joined',
        room_id: 'ROOM2',
        role: 'controller',
        members: [
          { device_id: 'host-1', display_name: 'PC', role: 'host', control_state: 'control_granted' },
          { device_id: 'ctrl-1', display_name: 'Phone', role: 'controller', control_state: 'view_only' },
        ],
      }),
    } as any);

    expect(useSessionStore.getState().controlState).toBe('none');

    (fakeSignaling as any).handleMessage({
      data: JSON.stringify({ type: 'control_state', device_id: 'ctrl-1', state: 'control_granted' }),
    } as any);

    expect(useSessionStore.getState().controlState).toBe('granted');
    const selfMember = useSessionStore.getState().members.find((m) => m.device_id === 'ctrl-1');
    expect(selfMember?.control_state).toBe('control_granted');

    (fakeSignaling as any).handleMessage({
      data: JSON.stringify({ type: 'screen_share_state', device_id: 'host-1', active: false }),
    } as any);
    expect(useSessionStore.getState().screenShareActive).toBe(false);
  });

  test('records recent rooms on room_joined/room_created and removes on ROOM_NOT_FOUND', () => {
    const fakeRtc: any = {
      initPeerConnection: jest.fn(),
      cleanup: jest.fn(),
      configureIce: jest.fn(),
      sendControlBinary: jest.fn(),
      sendFilesBinary: jest.fn(),
      getFilesBufferedAmount: jest.fn().mockReturnValue(0),
      handleRemoteOffer: jest.fn(),
      handleRemoteAnswer: jest.fn(),
      handleRemoteIce: jest.fn(),
    };
    const fakeSignaling = new SignalingClient();
    const coord = new SessionCoordinator(fakeSignaling, fakeRtc);

    coord.joinRoom('abc12', '4321');
    // Not stored until server confirms join
    expect(useSettingsStore.getState().recentRooms.length).toBe(0);

    (fakeSignaling as any).handleMessage({
      data: JSON.stringify({
        type: 'room_joined',
        room_id: 'ABC12',
        role: 'controller',
        members: [],
      }),
    } as any);

    const rooms = useSettingsStore.getState().recentRooms;
    expect(rooms.length).toBe(1);
    expect(rooms[0].roomId).toBe('ABC12');
    expect(rooms[0].pin).toBe('4321');
    expect(rooms[0].pinRequired).toBe(true);

    // If a subsequent rejoin gets ROOM_NOT_FOUND, remove it
    coord.joinRoom('ABC12');
    (fakeSignaling as any).handleMessage({
      data: JSON.stringify({ type: 'error', code: 'ROOM_NOT_FOUND', message: 'missing' }),
    } as any);
    expect(useSettingsStore.getState().recentRooms.length).toBe(0);
  });

  test('rejoining room as host records host role and initiates WebRTC offer to existing peer', async () => {
    const initMock = jest.fn().mockResolvedValue(undefined);
    const fakeRtc: any = {
      initPeerConnection: initMock,
      cleanup: jest.fn(),
      configureIce: jest.fn(),
      sendControlBinary: jest.fn(),
      sendFilesBinary: jest.fn(),
      getFilesBufferedAmount: jest.fn().mockReturnValue(0),
      handleRemoteOffer: jest.fn(),
      handleRemoteAnswer: jest.fn(),
      handleRemoteIce: jest.fn(),
    };
    const fakeSignaling = new SignalingClient();
    const coord = new SessionCoordinator(fakeSignaling, fakeRtc);

    (fakeSignaling as any).handleMessage({
      data: JSON.stringify({ type: 'hello_ok', device_id: 'phone-host' }),
    } as any);

    coord.joinRoom('REJOIN1', '1234', 'host');
    (fakeSignaling as any).handleMessage({
      data: JSON.stringify({
        type: 'room_joined',
        room_id: 'REJOIN1',
        role: 'host',
        members: [
          { device_id: 'pc-wait', display_name: 'Windows PC', role: 'controller', control_state: 'view_only' },
          { device_id: 'phone-host', display_name: 'Phone', role: 'host', control_state: 'control_granted' },
        ],
      }),
    } as any);

    // Wait a microtask for async onRoomJoined host capture check
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(useSessionStore.getState().role).toBe('host');
    expect(useSettingsStore.getState().recentRooms[0]?.role).toBe('host');
    expect(initMock).toHaveBeenCalledTimes(1);
    expect(initMock).toHaveBeenCalledWith('pc-wait', true);
  });
});
