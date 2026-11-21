import { FileTransferManager } from '../src/services/fileTransfer/FileTransferManager';
import { FILE_PROTOCOL_VERSION, FileMessageType } from '../src/services/fileTransfer/types';

describe('FileTransferManager', () => {
  test('generates offer packet and streams chunks on accept', async () => {
    const sentPackets: Uint8Array[] = [];
    const manager = new FileTransferManager((bytes) => {
      sentPackets.push(bytes);
    });

    const sampleData = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    await manager.sendFile('test.txt', sampleData);

    expect(sentPackets.length).toBe(1); // Offer packet sent
    expect(sentPackets[0][0]).toBe(FILE_PROTOCOL_VERSION);
    expect(sentPackets[0][1]).toBe(FileMessageType.OFFER);

    // Read transferId from the sent offer packet
    const view = new DataView(sentPackets[0].buffer, sentPackets[0].byteOffset, sentPackets[0].byteLength);
    const transferId = view.getUint32(2, true);

    // Simulate peer sending ACCEPT packet: [0x01, 0x31, transferId]
    const acceptBuf = new ArrayBuffer(6);
    const acceptView = new DataView(acceptBuf);
    acceptView.setUint8(0, FILE_PROTOCOL_VERSION);
    acceptView.setUint8(1, FileMessageType.ACCEPT);
    acceptView.setUint32(2, transferId, true);

    manager.handleIncomingBinary(new Uint8Array(acceptBuf));

    // Wait for streaming chunks
    await new Promise((r) => setTimeout(r, 50));

    expect(sentPackets.length).toBeGreaterThanOrEqual(3); // Offer, Chunk(s), Complete
    const chunkPacket = sentPackets[1];
    expect(chunkPacket[1]).toBe(FileMessageType.CHUNK);

    const lastPacket = sentPackets[sentPackets.length - 1];
    expect(lastPacket[1]).toBe(FileMessageType.COMPLETE);
  });
});
