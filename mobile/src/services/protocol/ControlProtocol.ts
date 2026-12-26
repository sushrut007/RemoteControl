/**
 * Binary control protocol for Darpan:
 * Follows docs/PROTOCOL.md and desktop ControlProtocol.h
 *
 * Header: [version: u8, type: u8]
 * Little-endian for all multi-byte fields.
 */

export const PROTOCOL_VERSION = 0x01;

export enum ControlType {
  MOUSE_MOVE = 0x10,
  MOUSE_BUTTON = 0x11,
  MOUSE_WHEEL = 0x12,
  KEY_DOWN = 0x20,
  KEY_UP = 0x21,
  AUDIO_CONTROL = 0x50,
  AUDIO_STATE = 0x51,
}

export enum AudioSubCmd {
  SET_STREAM_ENABLED = 1,
  SET_SPEAKER_MODE = 2,
}

export type HostSpeakerMode = 0 | 1 | 2; // 0 = normal, 1 = quiet (1% + AGC), 2 = muted (0%)

export enum MouseButton {
  LEFT = 0,
  RIGHT = 1,
  MIDDLE = 2,
}

// Windows Virtual Key Codes
export const WindowsVK = {
  BACKSPACE: 0x08,
  TAB: 0x09,
  ENTER: 0x0D,
  SHIFT: 0x10,
  CONTROL: 0x11,
  ALT: 0x12,
  ESCAPE: 0x1B,
  SPACE: 0x20,
  LEFT: 0x25,
  UP: 0x26,
  RIGHT: 0x27,
  DOWN: 0x28,
  DELETE: 0x2E,
  LWIN: 0x5B,
  RWIN: 0x5C,
  A: 0x41,
  C: 0x43,
  V: 0x56,
  X: 0x58,
  Z: 0x5A,
} as const;

export class ControlProtocol {
  /**
   * Normalizes screen coordinate to [0, 65535]
   */
  static normalize(value: number, max: number): number {
    if (max <= 0) return 0;
    const clamped = Math.max(0, Math.min(1, value / max));
    return Math.floor(clamped * 65535);
  }

  /**
   * Packs MouseMove packet: [0x01, 0x10, nx: u16, ny: u16] = 6 bytes
   */
  static packMouseMove(nx: number, ny: number): Uint8Array {
    const buffer = new ArrayBuffer(6);
    const view = new DataView(buffer);
    view.setUint8(0, PROTOCOL_VERSION);
    view.setUint8(1, ControlType.MOUSE_MOVE);
    view.setUint16(2, nx, true);
    view.setUint16(4, ny, true);
    return new Uint8Array(buffer);
  }

  /**
   * Packs MouseButton packet: [0x01, 0x11, button: u8, down: u8, nx: u16, ny: u16] = 8 bytes
   */
  static packMouseButton(button: number, down: boolean, nx: number, ny: number): Uint8Array {
    const buffer = new ArrayBuffer(8);
    const view = new DataView(buffer);
    view.setUint8(0, PROTOCOL_VERSION);
    view.setUint8(1, ControlType.MOUSE_BUTTON);
    view.setUint8(2, button);
    view.setUint8(3, down ? 1 : 0);
    view.setUint16(4, nx, true);
    view.setUint16(6, ny, true);
    return new Uint8Array(buffer);
  }

  /**
   * Packs MouseWheel packet: [0x01, 0x12, delta: i16, nx: u16, ny: u16] = 8 bytes
   */
  static packMouseWheel(delta: number, nx: number, ny: number): Uint8Array {
    const buffer = new ArrayBuffer(8);
    const view = new DataView(buffer);
    view.setUint8(0, PROTOCOL_VERSION);
    view.setUint8(1, ControlType.MOUSE_WHEEL);
    view.setInt16(2, delta, true);
    view.setUint16(4, nx, true);
    view.setUint16(6, ny, true);
    return new Uint8Array(buffer);
  }

  /**
   * Packs Key event packet: [0x01, 0x20/0x21, vk: u16, flags: u16] = 6 bytes
   */
  static packKey(down: boolean, vk: number, extended: boolean = false): Uint8Array {
    const buffer = new ArrayBuffer(6);
    const view = new DataView(buffer);
    view.setUint8(0, PROTOCOL_VERSION);
    view.setUint8(1, down ? ControlType.KEY_DOWN : ControlType.KEY_UP);
    view.setUint16(2, vk, true);
    view.setUint16(4, extended ? 1 : 0, true);
    return new Uint8Array(buffer);
  }

  /**
   * Packs AudioControl packet: [0x01, 0x50, subCmd: u8, value: u8] = 4 bytes
   */
  static packAudioControl(subCmd: AudioSubCmd, value: number): Uint8Array {
    return new Uint8Array([PROTOCOL_VERSION, ControlType.AUDIO_CONTROL, subCmd & 0xff, value & 0xff]);
  }

  /**
   * Packs AudioState packet: [0x01, 0x51, streamEnabled: u8, speakerMode: u8, permissionGranted: u8, silenceWhileMuted: u8] = 6 bytes
   */
  static packAudioState(
    streamEnabled: boolean,
    speakerMode: HostSpeakerMode,
    permissionGranted: boolean,
    silenceWhileMuted: boolean
  ): Uint8Array {
    return new Uint8Array([
      PROTOCOL_VERSION,
      ControlType.AUDIO_STATE,
      streamEnabled ? 1 : 0,
      speakerMode & 0xff,
      permissionGranted ? 1 : 0,
      silenceWhileMuted ? 1 : 0,
    ]);
  }

  /**
   * Unpacks a control packet received from desktop (e.g. when mobile is host)
   */
  static unpackControlMessage(data: Uint8Array): {
    version: number;
    type: ControlType;
    nx?: number;
    ny?: number;
    button?: number;
    down?: boolean;
    delta?: number;
    vk?: number;
    extended?: boolean;
    subCmd?: AudioSubCmd;
    value?: number;
    streamEnabled?: boolean;
    speakerMode?: HostSpeakerMode;
    permissionGranted?: boolean;
    silenceWhileMuted?: boolean;
  } | null {
    if (data.length < 2) return null;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const version = view.getUint8(0);
    const type = view.getUint8(1);

    if (type === ControlType.MOUSE_MOVE && data.length >= 6) {
      return {
        version,
        type,
        nx: view.getUint16(2, true),
        ny: view.getUint16(4, true),
      };
    }

    if (type === ControlType.MOUSE_BUTTON && data.length >= 8) {
      return {
        version,
        type,
        button: view.getUint8(2),
        down: view.getUint8(3) === 1,
        nx: view.getUint16(4, true),
        ny: view.getUint16(6, true),
      };
    }

    if (type === ControlType.MOUSE_WHEEL && data.length >= 8) {
      return {
        version,
        type,
        delta: view.getInt16(2, true),
        nx: view.getUint16(4, true),
        ny: view.getUint16(6, true),
      };
    }

    if ((type === ControlType.KEY_DOWN || type === ControlType.KEY_UP) && data.length >= 6) {
      return {
        version,
        type,
        down: type === ControlType.KEY_DOWN,
        vk: view.getUint16(2, true),
        extended: view.getUint16(4, true) === 1,
      };
    }

    if (type === ControlType.AUDIO_CONTROL && data.length >= 4) {
      return {
        version,
        type,
        subCmd: view.getUint8(2) as AudioSubCmd,
        value: view.getUint8(3),
      };
    }

    if (type === ControlType.AUDIO_STATE && data.length >= 6) {
      return {
        version,
        type,
        streamEnabled: view.getUint8(2) !== 0,
        speakerMode: Math.min(2, view.getUint8(3)) as HostSpeakerMode,
        permissionGranted: view.getUint8(4) !== 0,
        silenceWhileMuted: view.getUint8(5) !== 0,
      };
    }

    return null;
  }
}
