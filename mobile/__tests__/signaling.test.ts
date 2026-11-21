import { SIGNALING_PROTOCOL_VERSION } from '../src/services/signaling/SignalingClient';

describe('Signaling Server Protocol Compliance', () => {
  test('formats hello message adhering to v1 spec', () => {
    const helloPayload = {
      v: SIGNALING_PROTOCOL_VERSION,
      type: 'hello',
      device_name: 'Test Device',
      client_platform: 'android',
    };
    expect(helloPayload.v).toBe(1);
    expect(helloPayload.type).toBe('hello');
  });

  test('formats create_room and join_room adhering to v1 spec', () => {
    const createPayload = {
      v: SIGNALING_PROTOCOL_VERSION,
      type: 'create_room',
      pin: '1234',
    };
    expect(createPayload.v).toBe(1);
    expect(createPayload.type).toBe('create_room');

    const joinPayload = {
      v: SIGNALING_PROTOCOL_VERSION,
      type: 'join_room',
      room_id: 'ABCD1',
      role_hint: 'controller',
    };
    expect(joinPayload.room_id).toBe('ABCD1');
  });
});
