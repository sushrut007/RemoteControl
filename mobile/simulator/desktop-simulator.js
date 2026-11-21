/**
 * Desktop Simulator for Darpan Remote
 * Connects to signaling server as "Windows PC Host" or "Windows PC Controller"
 * Usage: node simulator/desktop-simulator.js [host|join] [roomId]
 */

const WebSocket = require('ws');

const SIGNALING_URL = process.env.SIGNALING_URL || 'ws://127.0.0.1:8765';
const PROTOCOL_VERSION = 1;

const mode = process.argv[2] || 'host';
const targetRoom = process.argv[3];

console.log(`[Simulator] Starting Darpan Desktop Simulator in ${mode.toUpperCase()} mode...`);
console.log(`[Simulator] Connecting to ${SIGNALING_URL}`);

const ws = new WebSocket(SIGNALING_URL);

let deviceId = '';
let currentRoomId = '';

ws.on('open', () => {
  console.log('[Simulator] Connected to signaling server');
  ws.send(
    JSON.stringify({
      v: PROTOCOL_VERSION,
      type: 'hello',
      device_name: `Windows PC Simulator (${mode})`,
      client_platform: 'windows',
    })
  );
});

ws.on('message', (data) => {
  try {
    const msg = JSON.parse(data.toString());
    console.log(`[Simulator] Received:`, msg.type, msg);

    if (msg.type === 'hello_ok') {
      deviceId = msg.device_id;
      console.log(`[Simulator] Registered device_id: ${deviceId}`);

      if (mode === 'host') {
        console.log('[Simulator] Creating host room...');
        ws.send(
          JSON.stringify({
            v: PROTOCOL_VERSION,
            type: 'create_room',
          })
        );
      } else if (mode === 'join' && targetRoom) {
        console.log(`[Simulator] Joining room ${targetRoom}...`);
        ws.send(
          JSON.stringify({
            v: PROTOCOL_VERSION,
            type: 'join_room',
            room_id: targetRoom,
            role_hint: 'controller',
          })
        );
      }
    } else if (msg.type === 'room_created') {
      currentRoomId = msg.room_id;
      console.log(`\n========================================`);
      console.log(`  ROOM CREATED: ${currentRoomId}`);
      console.log(`  Enter this code in Darpan Mobile Join Tab!`);
      console.log(`========================================\n`);
    } else if (msg.type === 'member_joined') {
      console.log(`[Simulator] New member joined:`, msg.member);
    } else if (msg.type === 'control_request') {
      console.log(`[Simulator] Controller requested remote control! Auto-granting...`);
      ws.send(
        JSON.stringify({
          v: PROTOCOL_VERSION,
          type: 'grant_control',
          target_device_id: msg.from_device_id,
        })
      );
    }
  } catch (err) {
    console.error('[Simulator] Parse error:', err);
  }
});

ws.on('close', () => {
  console.log('[Simulator] Disconnected from signaling server');
});

ws.on('error', (err) => {
  console.error('[Simulator] WebSocket error:', err.message);
});
