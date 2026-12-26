import { AudioSubCmd, ControlProtocol, ControlType, MouseButton, WindowsVK } from '../src/services/protocol/ControlProtocol';
import { PreviewProtocol } from '../src/services/protocol/PreviewProtocol';

describe('ControlProtocol', () => {
  test('normalizes coordinates accurately', () => {
    expect(ControlProtocol.normalize(0, 1920)).toBe(0);
    expect(ControlProtocol.normalize(1920, 1920)).toBe(65535);
    expect(ControlProtocol.normalize(960, 1920)).toBe(32767);
  });

  test('packs and unpacks MouseMove correctly', () => {
    const packet = ControlProtocol.packMouseMove(1000, 2000);
    expect(packet.length).toBe(6);
    expect(packet[0]).toBe(0x01);
    expect(packet[1]).toBe(ControlType.MOUSE_MOVE);

    const unpacked = ControlProtocol.unpackControlMessage(packet);
    expect(unpacked).not.toBeNull();
    expect(unpacked?.type).toBe(ControlType.MOUSE_MOVE);
    expect(unpacked?.nx).toBe(1000);
    expect(unpacked?.ny).toBe(2000);
  });

  test('packs and unpacks MouseButton correctly', () => {
    const packet = ControlProtocol.packMouseButton(MouseButton.RIGHT, true, 3000, 4000);
    expect(packet.length).toBe(8);

    const unpacked = ControlProtocol.unpackControlMessage(packet);
    expect(unpacked).not.toBeNull();
    expect(unpacked?.type).toBe(ControlType.MOUSE_BUTTON);
    expect(unpacked?.button).toBe(MouseButton.RIGHT);
    expect(unpacked?.down).toBe(true);
    expect(unpacked?.nx).toBe(3000);
    expect(unpacked?.ny).toBe(4000);
  });

  test('packs and unpacks Key event correctly', () => {
    const packet = ControlProtocol.packKey(true, WindowsVK.ENTER, false);
    expect(packet.length).toBe(6);

    const unpacked = ControlProtocol.unpackControlMessage(packet);
    expect(unpacked).not.toBeNull();
    expect(unpacked?.type).toBe(ControlType.KEY_DOWN);
    expect(unpacked?.down).toBe(true);
    expect(unpacked?.vk).toBe(WindowsVK.ENTER);
  });

  test('packs and unpacks AudioControl correctly', () => {
    const packet = ControlProtocol.packAudioControl(AudioSubCmd.SET_SPEAKER_MODE, 1);
    expect(packet.length).toBe(4);

    const unpacked = ControlProtocol.unpackControlMessage(packet);
    expect(unpacked?.type).toBe(ControlType.AUDIO_CONTROL);
    expect(unpacked?.subCmd).toBe(AudioSubCmd.SET_SPEAKER_MODE);
    expect(unpacked?.value).toBe(1);
  });

  test('packs and unpacks AudioState correctly', () => {
    const packet = ControlProtocol.packAudioState(true, 1, true, false);
    expect(packet.length).toBe(6);

    const unpacked = ControlProtocol.unpackControlMessage(packet);
    expect(unpacked?.type).toBe(ControlType.AUDIO_STATE);
    expect(unpacked?.streamEnabled).toBe(true);
    expect(unpacked?.speakerMode).toBe(1);
    expect(unpacked?.permissionGranted).toBe(true);
    expect(unpacked?.silenceWhileMuted).toBe(false);
  });
});

describe('PreviewProtocol', () => {
  test('packs and unpacks DPJ1 frame header correctly', () => {
    const sampleJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const packet = PreviewProtocol.packPreview(1280, 720, sampleJpeg);

    expect(PreviewProtocol.isDpj1Frame(packet)).toBe(true);

    const frame = PreviewProtocol.unpackPreview(packet);
    expect(frame).not.toBeNull();
    expect(frame?.width).toBe(1280);
    expect(frame?.height).toBe(720);
    expect(frame?.jpegBytes.length).toBe(sampleJpeg.length);
    expect(frame?.jpegBytes[0]).toBe(0xff);
    expect(frame?.jpegBytes[1]).toBe(0xd8);
  });
});
