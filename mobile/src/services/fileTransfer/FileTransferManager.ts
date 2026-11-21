import { FILE_PROTOCOL_VERSION, FileMessageType, FileTransferProgress, IncomingFileOffer } from './types';

const CHUNK_SIZE = 32 * 1024; // 32 KiB chunks per docs/PROTOCOL.md

export class FileTransferManager {
  private sendChannelBinary: ((bytes: Uint8Array) => void) | null = null;
  private activeTransfers: Map<number, FileTransferProgress> = new Map();
  private pendingSends: Map<number, { name: string; fileData: Uint8Array }> = new Map();
  private incomingBuffers: Map<
    number,
    { chunks: Uint8Array[]; totalSize: number; receivedBytes: number; name: string }
  > = new Map();
  private listeners: {
    onOffer?: (offer: IncomingFileOffer) => void;
    onProgress?: (progress: FileTransferProgress) => void;
    onComplete?: (id: number, name: string, isOutgoing: boolean, data?: Uint8Array) => void;
  } = {};

  constructor(
    sendBinary: ((bytes: Uint8Array) => void) | null = null,
    listeners: {
      onOffer?: (offer: IncomingFileOffer) => void;
      onProgress?: (progress: FileTransferProgress) => void;
      onComplete?: (id: number, name: string, isOutgoing: boolean, data?: Uint8Array) => void;
    } = {}
  ) {
    this.sendChannelBinary = sendBinary;
    this.listeners = listeners;
  }

  setSendBinary(fn: (bytes: Uint8Array) => void) {
    this.sendChannelBinary = fn;
  }

  setListeners(listeners: typeof this.listeners) {
    this.listeners = { ...this.listeners, ...listeners };
  }

  getActiveTransfers(): FileTransferProgress[] {
    return Array.from(this.activeTransfers.values());
  }

  /**
   * Dispatches incoming binary message from darpan.files DataChannel
   */
  handleIncomingBinary(data: Uint8Array) {
    if (data.length < 2) return;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const version = view.getUint8(0);
    const type = view.getUint8(1);

    if (version !== FILE_PROTOCOL_VERSION) return;

    switch (type) {
      case FileMessageType.OFFER:
        this.handleOffer(data, view);
        break;
      case FileMessageType.ACCEPT:
        this.handleAccept(view);
        break;
      case FileMessageType.REJECT:
        this.handleReject(view);
        break;
      case FileMessageType.CHUNK:
        this.handleChunk(data, view);
        break;
      case FileMessageType.COMPLETE:
        this.handleComplete(data, view);
        break;
      case FileMessageType.CANCEL:
        this.handleCancel(view);
        break;
    }
  }

  private handleOffer(data: Uint8Array, view: DataView) {
    if (data.length < 15) return;
    const transferId = view.getUint32(2, true);
    // size is 64-bit integer, reading lower 32-bit for JS number safety
    const sizeLow = view.getUint32(6, true);
    const sizeHigh = view.getUint32(10, true);
    const size = sizeHigh * 0x100000000 + sizeLow;

    const nameLen = view.getUint8(14);
    if (data.length < 15 + nameLen) return;

    const nameBytes = data.subarray(15, 15 + nameLen);
    const decoder = new TextDecoder();
    const name = decoder.decode(nameBytes);

    const shaOffset = 15 + nameLen;
    let sha256Hex = '';
    if (data.length >= shaOffset + 32) {
      const shaBytes = data.subarray(shaOffset, shaOffset + 32);
      sha256Hex = Array.from(shaBytes).map(b => b.toString(16).padStart(2, '0')).join('');
    }

    const offer: IncomingFileOffer = {
      id: transferId,
      name,
      size,
      sha256Hex,
    };

    const progress: FileTransferProgress = {
      id: transferId,
      name,
      size,
      transferredBytes: 0,
      progressPercent: 0,
      speedBps: 0,
      isOutgoing: false,
      status: 'pending',
    };
    this.activeTransfers.set(transferId, progress);
    this.listeners.onProgress?.(progress);
    this.listeners.onOffer?.(offer);
  }

  acceptOffer(transferId: number) {
    const progress = this.activeTransfers.get(transferId);
    if (!progress) return;

    this.incomingBuffers.set(transferId, {
      chunks: [],
      totalSize: progress.size,
      receivedBytes: 0,
      name: progress.name,
    });

    progress.status = 'in_progress';
    this.listeners.onProgress?.(progress);

    // Send Accept: [0x01, 0x31, transfer_id: u32]
    const buf = new ArrayBuffer(6);
    const view = new DataView(buf);
    view.setUint8(0, FILE_PROTOCOL_VERSION);
    view.setUint8(1, FileMessageType.ACCEPT);
    view.setUint32(2, transferId, true);
    this.sendChannelBinary?.(new Uint8Array(buf));
  }

  rejectOffer(transferId: number) {
    const progress = this.activeTransfers.get(transferId);
    if (progress) {
      progress.status = 'rejected';
      this.listeners.onProgress?.(progress);
    }

    // Send Reject: [0x01, 0x32, transfer_id: u32]
    const buf = new ArrayBuffer(6);
    const view = new DataView(buf);
    view.setUint8(0, FILE_PROTOCOL_VERSION);
    view.setUint8(1, FileMessageType.REJECT);
    view.setUint32(2, transferId, true);
    this.sendChannelBinary?.(new Uint8Array(buf));
  }

  private handleAccept(view: DataView) {
    const transferId = view.getUint32(2, true);
    const pending = this.pendingSends.get(transferId);
    if (pending) {
      this.streamChunks(transferId, pending.name, pending.fileData);
    } else {
      const progress = this.activeTransfers.get(transferId);
      if (progress && progress.isOutgoing) {
        progress.status = 'in_progress';
        this.listeners.onProgress?.(progress);
      }
    }
  }

  private handleReject(view: DataView) {
    const transferId = view.getUint32(2, true);
    this.pendingSends.delete(transferId);
    const progress = this.activeTransfers.get(transferId);
    if (progress) {
      progress.status = 'rejected';
      this.listeners.onProgress?.(progress);
    }
  }

  private handleChunk(data: Uint8Array, view: DataView) {
    if (data.length < 18) return;
    const transferId = view.getUint32(2, true);
    const chunkLen = view.getUint32(14, true);

    const chunkData = data.subarray(18, 18 + chunkLen);
    const incoming = this.incomingBuffers.get(transferId);
    const progress = this.activeTransfers.get(transferId);

    if (incoming && progress) {
      incoming.chunks.push(chunkData);
      incoming.receivedBytes += chunkData.length;
      progress.transferredBytes = incoming.receivedBytes;
      progress.progressPercent = Math.min(100, Math.floor((incoming.receivedBytes / incoming.totalSize) * 100));
      progress.status = 'in_progress';
      this.listeners.onProgress?.(progress);
    }
  }

  private handleComplete(data: Uint8Array, view: DataView) {
    const transferId = view.getUint32(2, true);
    const progress = this.activeTransfers.get(transferId);
    const incoming = this.incomingBuffers.get(transferId);

    if (progress) {
      progress.status = 'completed';
      progress.progressPercent = 100;
      this.listeners.onProgress?.(progress);

      let assembledData: Uint8Array | undefined;
      if (incoming) {
        const full = new Uint8Array(incoming.receivedBytes);
        let offset = 0;
        for (const c of incoming.chunks) {
          full.set(c, offset);
          offset += c.length;
        }
        assembledData = full;
        this.incomingBuffers.delete(transferId);
      }

      this.listeners.onComplete?.(transferId, progress.name, progress.isOutgoing, assembledData);
    }
  }

  private handleCancel(view: DataView) {
    const transferId = view.getUint32(2, true);
    this.pendingSends.delete(transferId);
    const progress = this.activeTransfers.get(transferId);
    if (progress) {
      progress.status = 'cancelled';
      this.listeners.onProgress?.(progress);
    }
    this.incomingBuffers.delete(transferId);
  }

  /**
   * Sends a file from client to peer
   */
  async sendFile(name: string, fileData: Uint8Array) {
    const transferId = Math.floor(Math.random() * 0x7fffffff) + 1;
    const nameBytes = new TextEncoder().encode(name);

    const progress: FileTransferProgress = {
      id: transferId,
      name,
      size: fileData.length,
      transferredBytes: 0,
      progressPercent: 0,
      speedBps: 0,
      isOutgoing: true,
      status: 'pending',
    };
    this.activeTransfers.set(transferId, progress);
    this.listeners.onProgress?.(progress);

    // Save pending send so chunks are pumped upon peer acceptance
    this.pendingSends.set(transferId, { name, fileData });

    // Offer packet: [0x01, 0x30, id: u32, size: u64, name_len: u8, name_bytes, 32 bytes sha]
    const offerPacket = new Uint8Array(15 + nameBytes.length + 32);
    const view = new DataView(offerPacket.buffer);
    view.setUint8(0, FILE_PROTOCOL_VERSION);
    view.setUint8(1, FileMessageType.OFFER);
    view.setUint32(2, transferId, true);
    view.setUint32(6, fileData.length & 0xffffffff, true);
    view.setUint32(10, Math.floor(fileData.length / 0x100000000), true);
    view.setUint8(14, nameBytes.length);
    offerPacket.set(nameBytes, 15);
    // sha256 bytes remain 0
    this.sendChannelBinary?.(offerPacket);
  }

  /**
   * Streams file chunks across darpan.files
   */
  private async streamChunks(transferId: number, name: string, fileData: Uint8Array) {
    const progress = this.activeTransfers.get(transferId);
    if (progress) {
      progress.status = 'in_progress';
      this.listeners.onProgress?.(progress);
    }

    let offset = 0;
    while (offset < fileData.length) {
      if (!this.activeTransfers.has(transferId)) return;
      const end = Math.min(offset + CHUNK_SIZE, fileData.length);
      const chunk = fileData.subarray(offset, end);
      const chunkPacket = new Uint8Array(18 + chunk.length);
      const chunkView = new DataView(chunkPacket.buffer);
      chunkView.setUint8(0, FILE_PROTOCOL_VERSION);
      chunkView.setUint8(1, FileMessageType.CHUNK);
      chunkView.setUint32(2, transferId, true);
      chunkView.setUint32(6, offset & 0xffffffff, true);
      chunkView.setUint32(10, Math.floor(offset / 0x100000000), true);
      chunkView.setUint32(14, chunk.length, true);
      chunkPacket.set(chunk, 18);

      this.sendChannelBinary?.(chunkPacket);
      offset = end;
      if (progress) {
        progress.transferredBytes = offset;
        progress.progressPercent = Math.min(100, Math.floor((offset / fileData.length) * 100));
        this.listeners.onProgress?.(progress);
      }
      await new Promise(r => setTimeout(r, 8)); // gentle throttle to avoid buffer overflow
    }

    // Complete packet: [0x01, 0x34, id: u32, 32 bytes sha]
    const completePacket = new Uint8Array(38);
    const completeView = new DataView(completePacket.buffer);
    completeView.setUint8(0, FILE_PROTOCOL_VERSION);
    completeView.setUint8(1, FileMessageType.COMPLETE);
    completeView.setUint32(2, transferId, true);
    this.sendChannelBinary?.(completePacket);

    this.pendingSends.delete(transferId);
    if (progress) {
      progress.status = 'completed';
      progress.progressPercent = 100;
      this.listeners.onProgress?.(progress);
      this.listeners.onComplete?.(transferId, name, true);
    }
  }
}
