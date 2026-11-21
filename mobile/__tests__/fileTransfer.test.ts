import { FileTransferManager } from '../src/services/fileTransfer/FileTransferManager';
import { FILE_PROTOCOL_VERSION, FileMessageType } from '../src/services/fileTransfer/types';

describe('FileTransferManager', () => {
  test('generates offer packet and streams chunks', async () => {
    const sentPackets: Uint8Array[] = [];
    const manager = new FileTransferManager((bytes) => {
      sentPackets.push(bytes);
    });

    const sampleData = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    await manager.sendFile('test.txt', sampleData);

    expect(sentPackets.length).toBeGreaterThanOrEqual(3); // Offer, Chunk(s), Complete
    expect(sentPackets[0][0]).toBe(FILE_PROTOCOL_VERSION);
    expect(sentPackets[0][1]).toBe(FileMessageType.OFFER);

    // Complete packet
    const lastPacket = sentPackets[sentPackets.length - 1];
    expect(lastPacket[1]).toBe(FileMessageType.COMPLETE);
  });
});
