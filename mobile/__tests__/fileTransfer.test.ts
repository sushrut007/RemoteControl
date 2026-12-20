import { FileTransferManager } from '../src/services/fileTransfer/FileTransferManager';
import { FILE_PROTOCOL_VERSION, FileMessageType } from '../src/services/fileTransfer/types';
import { sha256Bytes, bytesToHex, isAllZeroBytes } from '../src/utils/sha256';

describe('FileTransferManager', () => {
  test('generates offer with real SHA-256 and streams chunks on accept', async () => {
    const sentPackets: Uint8Array[] = [];
    const manager = new FileTransferManager((bytes) => {
      sentPackets.push(bytes);
      return true;
    });

    const sampleData = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const expectedSha = sha256Bytes(sampleData);
    await manager.sendFile('test.txt', sampleData);

    expect(sentPackets.length).toBe(1);
    expect(sentPackets[0][0]).toBe(FILE_PROTOCOL_VERSION);
    expect(sentPackets[0][1]).toBe(FileMessageType.OFFER);

    const view = new DataView(sentPackets[0].buffer, sentPackets[0].byteOffset, sentPackets[0].byteLength);
    const transferId = view.getUint32(2, true);
    const nameLen = view.getUint8(14);
    const offerSha = sentPackets[0].subarray(15 + nameLen, 15 + nameLen + 32);
    expect(isAllZeroBytes(offerSha)).toBe(false);
    expect(bytesToHex(offerSha)).toBe(bytesToHex(expectedSha));

    const acceptBuf = new ArrayBuffer(6);
    const acceptView = new DataView(acceptBuf);
    acceptView.setUint8(0, FILE_PROTOCOL_VERSION);
    acceptView.setUint8(1, FileMessageType.ACCEPT);
    acceptView.setUint32(2, transferId, true);

    manager.handleIncomingBinary(new Uint8Array(acceptBuf));

    await new Promise((r) => setTimeout(r, 80));

    expect(sentPackets.length).toBeGreaterThanOrEqual(3);
    expect(sentPackets[1][1]).toBe(FileMessageType.CHUNK);

    const lastPacket = sentPackets[sentPackets.length - 1];
    expect(lastPacket[1]).toBe(FileMessageType.COMPLETE);
    const completeSha = lastPacket.subarray(6, 38);
    expect(bytesToHex(completeSha)).toBe(bytesToHex(expectedSha));
  });

  test('transfers multi-chunk file between sender and receiver with SHA-256 verification', async () => {
    let sender!: FileTransferManager;
    let receiver!: FileTransferManager;

    let receivedResult: { name: string; data?: Uint8Array; verified?: boolean } | null = null as {
      name: string;
      data?: Uint8Array;
      verified?: boolean;
    } | null;

    sender = new FileTransferManager((bytes) => {
      receiver.handleIncomingBinary(bytes);
      return true;
    });

    receiver = new FileTransferManager(
      (bytes) => {
        sender.handleIncomingBinary(bytes);
        return true;
      },
      {
        onOffer: (offer) => {
          receiver.acceptOffer(offer.id);
        },
        onComplete: (_id, name, _isOutgoing, data, verified) => {
          receivedResult = { name, data, verified };
        },
      }
    );

    // 70 KiB file -> spans 3 chunks (32K + 32K + 6K)
    const bigData = new Uint8Array(70 * 1024);
    for (let i = 0; i < bigData.length; i++) {
      bigData[i] = (i * 31) & 0xff;
    }

    await sender.sendFile('payload.bin', bigData);
    await new Promise((r) => setTimeout(r, 150));

    expect(receivedResult).not.toBeNull();
    expect(receivedResult?.name).toBe('payload.bin');
    expect(receivedResult?.verified).toBe(true);
    expect(receivedResult?.data?.length).toBe(bigData.length);
    expect(bytesToHex(sha256Bytes(receivedResult!.data!))).toBe(bytesToHex(sha256Bytes(bigData)));
  });

  test('rejects corrupted file when SHA-256 mismatches', async () => {
    let sender!: FileTransferManager;
    let receiver!: FileTransferManager;
    let completion: { verified?: boolean; error?: string } | null = null as {
      verified?: boolean;
      error?: string;
    } | null;

    sender = new FileTransferManager((bytes) => {
      // Corrupt first byte of chunk payload in flight
      if (bytes[1] === FileMessageType.CHUNK && bytes.length > 18) {
        const tampered = new Uint8Array(bytes);
        tampered[18] ^= 0xff;
        receiver.handleIncomingBinary(tampered);
      } else {
        receiver.handleIncomingBinary(bytes);
      }
      return true;
    });

    receiver = new FileTransferManager(
      (bytes) => {
        sender.handleIncomingBinary(bytes);
        return true;
      },
      {
        onOffer: (offer) => receiver.acceptOffer(offer.id),
        onComplete: (_id, _name, _isOutgoing, data, verified, error) => {
          completion = { verified, error };
          expect(data).toBeUndefined();
        },
      }
    );

    await sender.sendFile('secret.bin', new Uint8Array([10, 20, 30, 40]));
    await new Promise((r) => setTimeout(r, 80));

    expect(completion?.verified).toBe(false);
    expect(completion?.error).toContain('mismatch');
  });

  test('supports transfer cancellation', async () => {
    const sent: Uint8Array[] = [];
    const manager = new FileTransferManager((b) => {
      sent.push(b);
      return true;
    });
    const id = await manager.sendFile('cancelme.txt', new Uint8Array([1, 2, 3]));
    await manager.cancelTransfer(id);

    const cancelPkt = sent[sent.length - 1];
    expect(cancelPkt[1]).toBe(FileMessageType.CANCEL);
    const active = manager.getActiveTransfers().find((t) => t.id === id);
    expect(active?.status).toBe('cancelled');
  });
});
