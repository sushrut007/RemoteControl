import {
  ClipboardSyncManager,
  ClipboardMessageType,
  CLIPBOARD_PROTOCOL_VERSION,
} from '../src/services/clipboard/ClipboardSyncManager';
import { FileTransferManager } from '../src/services/fileTransfer/FileTransferManager';
import { uint8ArrayToBase64 } from '../src/utils/base64';

describe('ClipboardSyncManager', () => {
  test('syncs small text inline in a single packet without polluting FileTransferManager', async () => {
    const packets: Uint8Array[] = [];
    const appliedTexts: string[] = [];

    const fileOffers: any[] = [];
    const fileProgress: any[] = [];
    const fileCompletes: any[] = [];
    const fileManager = new FileTransferManager(null, {
      onOffer: (o) => fileOffers.push(o),
      onProgress: (p) => fileProgress.push(p),
      onComplete: (id) => fileCompletes.push(id),
    });

    const receiver = new ClipboardSyncManager(null, {
      onApplyText: (txt) => {
        appliedTexts.push(txt);
      },
      onApplyImageBase64: () => {},
    });

    const sender = new ClipboardSyncManager((bytes) => {
      packets.push(bytes);
      // Simulate darpan.files routing check
      if (ClipboardSyncManager.isClipboardPacket(bytes)) {
        receiver.handleIncomingBinary(bytes);
      } else {
        fileManager.handleIncomingBinary(bytes);
      }
      return true;
    });

    const ok = await sender.pushText('Hello from Darpan clipboard!');
    expect(ok).toBe(true);
    expect(packets.length).toBe(1);
    expect(packets[0][0]).toBe(CLIPBOARD_PROTOCOL_VERSION);
    expect(packets[0][1]).toBe(ClipboardMessageType.INLINE);
    expect(appliedTexts).toEqual(['Hello from Darpan clipboard!']);

    // Zero FileTransfer history / offers / active transfers
    expect(fileOffers.length).toBe(0);
    expect(fileProgress.length).toBe(0);
    expect(fileCompletes.length).toBe(0);
    expect(fileManager.getActiveTransfers().length).toBe(0);
  });

  test('streams large clipboard text (> 48 KiB) via background chunks with SHA-256 verification', async () => {
    const packets: Uint8Array[] = [];
    let receivedText = '';

    const receiver = new ClipboardSyncManager(null, {
      onApplyText: (txt) => {
        receivedText = txt;
      },
      onApplyImageBase64: () => {},
    });

    const sender = new ClipboardSyncManager((bytes) => {
      packets.push(bytes);
      receiver.handleIncomingBinary(bytes);
      return true;
    });

    const bigText = 'A'.repeat(110 * 1024); // 110 KiB -> 4 chunks + COMPLETE
    const ok = await sender.pushText(bigText);
    expect(ok).toBe(true);
    expect(packets.length).toBe(5);
    expect(packets[0][1]).toBe(ClipboardMessageType.CHUNK);
    expect(packets[packets.length - 1][1]).toBe(ClipboardMessageType.COMPLETE);
    expect(receivedText.length).toBe(bigText.length);
    expect(receivedText).toBe(bigText);
  });

  test('streams large clipboard image (> 48 KiB) via background chunks and preserves bytes', async () => {
    const packets: Uint8Array[] = [];
    let receivedImageBase64 = '';

    const receiver = new ClipboardSyncManager(null, {
      onApplyText: () => {},
      onApplyImageBase64: (b64) => {
        receivedImageBase64 = b64;
      },
    });

    const sender = new ClipboardSyncManager((bytes) => {
      packets.push(bytes);
      receiver.handleIncomingBinary(bytes);
      return true;
    });

    const rawPng = new Uint8Array(96 * 1024);
    for (let i = 0; i < rawPng.length; i++) {
      rawPng[i] = (i * 17) & 0xff;
    }
    const inputB64 = uint8ArrayToBase64(rawPng);

    const ok = await sender.pushImageBase64(inputB64);
    expect(ok).toBe(true);
    expect(packets.length).toBe(4); // 3 chunks (32K * 3) + COMPLETE
    expect(packets[0][1]).toBe(ClipboardMessageType.CHUNK);
    expect(packets[3][1]).toBe(ClipboardMessageType.COMPLETE);
    expect(receivedImageBase64).toBe(inputB64);
  });

  test('prevents echo loop when receiver clipboard listener sees applied remote content', async () => {
    const echoedPackets: Uint8Array[] = [];
    let applied = '';

    const peerB = new ClipboardSyncManager(
      (bytes) => {
        echoedPackets.push(bytes);
        return true;
      },
      {
        onApplyText: (txt) => {
          applied = txt;
        },
        onApplyImageBase64: () => {},
      }
    );

    const peerA = new ClipboardSyncManager((bytes) => {
      peerB.handleIncomingBinary(bytes);
      return true;
    });

    await peerA.pushText('Copied once');
    expect(applied).toBe('Copied once');

    // Simulate OS clipboard change firing on peerB immediately after applying 'Copied once'
    const echoed = await peerB.pushText('Copied once');
    expect(echoed).toBe(false);
    expect(echoedPackets.length).toBe(0);
  });
});
