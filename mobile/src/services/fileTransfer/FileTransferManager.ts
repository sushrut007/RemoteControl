import { FILE_PROTOCOL_VERSION, FileMessageType, FileTransferProgress, IncomingFileOffer } from './types';
import { sha256Bytes, bytesToHex, bytesEqual, isAllZeroBytes } from '../../utils/sha256';

const CHUNK_SIZE = 32 * 1024; // 32 KiB chunks per docs/PROTOCOL.md
const MAX_BUFFERED_AMOUNT = 256 * 1024;

export type BinarySender = (bytes: Uint8Array) => boolean | Promise<boolean> | void;
export type BufferedAmountProvider = () => number | Promise<number>;

export interface FileTransferListeners {
  onOffer?: (offer: IncomingFileOffer) => void;
  onProgress?: (progress: FileTransferProgress) => void;
  onComplete?: (
    id: number,
    name: string,
    isOutgoing: boolean,
    data?: Uint8Array,
    verified?: boolean,
    errorMessage?: string
  ) => void;
}

export class FileTransferManager {
  private sendChannelBinary: BinarySender | null = null;
  private getBufferedAmount: BufferedAmountProvider | null = null;
  private activeTransfers: Map<number, FileTransferProgress> = new Map();
  private pendingSends: Map<number, { name: string; fileData: Uint8Array; sha256: Uint8Array; startedAt: number }> =
    new Map();
  private incomingBuffers: Map<
    number,
    {
      chunks: Uint8Array[];
      totalSize: number;
      receivedBytes: number;
      name: string;
      expectedSha256: Uint8Array;
      startedAt: number;
    }
  > = new Map();
  private listeners: FileTransferListeners = {};

  constructor(
    sendBinary: BinarySender | null = null,
    listeners: FileTransferListeners = {}
  ) {
    this.sendChannelBinary = sendBinary;
    this.listeners = listeners;
  }

  setSendBinary(fn: BinarySender) {
    this.sendChannelBinary = fn;
  }

  setBackpressureProvider(fn: BufferedAmountProvider | null) {
    this.getBufferedAmount = fn;
  }

  setListeners(listeners: FileTransferListeners) {
    this.listeners = { ...this.listeners, ...listeners };
  }

  getActiveTransfers(): FileTransferProgress[] {
    return Array.from(this.activeTransfers.values());
  }

  private async emitBinary(bytes: Uint8Array): Promise<boolean> {
    if (!this.sendChannelBinary) return false;
    const res = await this.sendChannelBinary(bytes);
    return res !== false;
  }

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
    const sizeLow = view.getUint32(6, true);
    const sizeHigh = view.getUint32(10, true);
    const size = sizeHigh * 0x100000000 + sizeLow;

    const nameLen = view.getUint8(14);
    if (data.length < 15 + nameLen) return;

    const nameBytes = data.subarray(15, 15 + nameLen);
    const name = new TextDecoder().decode(nameBytes);

    const shaOffset = 15 + nameLen;
    let expectedSha256 = new Uint8Array(32);
    let sha256Hex = '';
    if (data.length >= shaOffset + 32) {
      expectedSha256 = new Uint8Array(data.subarray(shaOffset, shaOffset + 32));
      sha256Hex = bytesToHex(expectedSha256);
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
    this.incomingBuffers.set(transferId, {
      chunks: [],
      totalSize: size,
      receivedBytes: 0,
      name,
      expectedSha256,
      startedAt: Date.now(),
    });
    this.listeners.onProgress?.({ ...progress });
    this.listeners.onOffer?.(offer);
  }

  async acceptOffer(transferId: number) {
    const progress = this.activeTransfers.get(transferId);
    if (!progress) return;

    const incoming = this.incomingBuffers.get(transferId);
    if (incoming) {
      incoming.chunks = [];
      incoming.receivedBytes = 0;
      incoming.startedAt = Date.now();
    } else {
      this.incomingBuffers.set(transferId, {
        chunks: [],
        totalSize: progress.size,
        receivedBytes: 0,
        name: progress.name,
        expectedSha256: new Uint8Array(32),
        startedAt: Date.now(),
      });
    }

    progress.status = 'in_progress';
    this.listeners.onProgress?.({ ...progress });

    const buf = new ArrayBuffer(6);
    const view = new DataView(buf);
    view.setUint8(0, FILE_PROTOCOL_VERSION);
    view.setUint8(1, FileMessageType.ACCEPT);
    view.setUint32(2, transferId, true);
    await this.emitBinary(new Uint8Array(buf));
  }

  async rejectOffer(transferId: number) {
    this.incomingBuffers.delete(transferId);
    const progress = this.activeTransfers.get(transferId);
    if (progress) {
      progress.status = 'rejected';
      this.listeners.onProgress?.({ ...progress });
    }

    const buf = new ArrayBuffer(6);
    const view = new DataView(buf);
    view.setUint8(0, FILE_PROTOCOL_VERSION);
    view.setUint8(1, FileMessageType.REJECT);
    view.setUint32(2, transferId, true);
    await this.emitBinary(new Uint8Array(buf));
  }

  async cancelTransfer(transferId: number) {
    this.pendingSends.delete(transferId);
    this.incomingBuffers.delete(transferId);
    const progress = this.activeTransfers.get(transferId);
    if (progress) {
      progress.status = 'cancelled';
      this.listeners.onProgress?.({ ...progress });
    }

    const buf = new ArrayBuffer(6);
    const view = new DataView(buf);
    view.setUint8(0, FILE_PROTOCOL_VERSION);
    view.setUint8(1, FileMessageType.CANCEL);
    view.setUint32(2, transferId, true);
    await this.emitBinary(new Uint8Array(buf));
  }

  private handleAccept(view: DataView) {
    if (view.byteLength < 6) return;
    const transferId = view.getUint32(2, true);
    const pending = this.pendingSends.get(transferId);
    if (pending) {
      pending.startedAt = Date.now();
      this.streamChunks(transferId, pending.name, pending.fileData, pending.sha256);
    } else {
      const progress = this.activeTransfers.get(transferId);
      if (progress && progress.isOutgoing) {
        progress.status = 'in_progress';
        this.listeners.onProgress?.({ ...progress });
      }
    }
  }

  private handleReject(view: DataView) {
    if (view.byteLength < 6) return;
    const transferId = view.getUint32(2, true);
    const pending = this.pendingSends.get(transferId);
    this.pendingSends.delete(transferId);
    const progress = this.activeTransfers.get(transferId);
    if (progress) {
      progress.status = 'rejected';
      this.listeners.onProgress?.({ ...progress });
      this.listeners.onComplete?.(transferId, pending?.name || progress.name, true, undefined, false, 'Rejected by peer');
    }
  }

  private handleChunk(data: Uint8Array, view: DataView) {
    if (data.length < 18) return;
    const transferId = view.getUint32(2, true);
    const chunkLen = view.getUint32(14, true);
    if (data.length < 18 + chunkLen) return;

    const chunkData = new Uint8Array(data.subarray(18, 18 + chunkLen));
    const incoming = this.incomingBuffers.get(transferId);
    const progress = this.activeTransfers.get(transferId);

    if (incoming && progress) {
      incoming.chunks.push(chunkData);
      incoming.receivedBytes += chunkData.length;
      const elapsedSec = Math.max(0.05, (Date.now() - incoming.startedAt) / 1000);
      progress.transferredBytes = incoming.receivedBytes;
      progress.progressPercent =
        incoming.totalSize > 0
          ? Math.min(100, Math.floor((incoming.receivedBytes / incoming.totalSize) * 100))
          : 100;
      progress.speedBps = Math.round(incoming.receivedBytes / elapsedSec);
      progress.status = 'in_progress';
      this.listeners.onProgress?.({ ...progress });
    }
  }

  private handleComplete(data: Uint8Array, view: DataView) {
    if (data.length < 38) return;
    const transferId = view.getUint32(2, true);
    const completeSha = new Uint8Array(data.subarray(6, 38));
    const progress = this.activeTransfers.get(transferId);
    const incoming = this.incomingBuffers.get(transferId);

    if (!progress) return;

    let assembledData: Uint8Array | undefined;
    let verified = true;
    let errorMessage: string | undefined;

    if (incoming) {
      const full = new Uint8Array(incoming.receivedBytes);
      let offset = 0;
      for (const c of incoming.chunks) {
        full.set(c, offset);
        offset += c.length;
      }
      assembledData = full;
      this.incomingBuffers.delete(transferId);

      const actualSha = sha256Bytes(full);
      const hasCompleteSha = !isAllZeroBytes(completeSha);
      const hasOfferSha = !isAllZeroBytes(incoming.expectedSha256);

      if (hasCompleteSha && !bytesEqual(actualSha, completeSha)) {
        verified = false;
        errorMessage = 'SHA-256 checksum mismatch';
      } else if (hasOfferSha && !bytesEqual(actualSha, incoming.expectedSha256)) {
        verified = false;
        errorMessage = 'SHA-256 checksum mismatch against offer';
      } else if (incoming.totalSize > 0 && full.length !== incoming.totalSize) {
        verified = false;
        errorMessage = `Incomplete file (${full.length}/${incoming.totalSize} bytes)`;
      }
    }

    progress.status = verified ? 'completed' : 'error';
    progress.progressPercent = verified ? 100 : progress.progressPercent;
    if (errorMessage) progress.error = errorMessage;
    this.listeners.onProgress?.({ ...progress });
    this.listeners.onComplete?.(
      transferId,
      progress.name,
      progress.isOutgoing,
      verified ? assembledData : undefined,
      verified,
      errorMessage
    );
  }

  private handleCancel(view: DataView) {
    if (view.byteLength < 6) return;
    const transferId = view.getUint32(2, true);
    this.pendingSends.delete(transferId);
    this.incomingBuffers.delete(transferId);
    const progress = this.activeTransfers.get(transferId);
    if (progress) {
      progress.status = 'cancelled';
      this.listeners.onProgress?.({ ...progress });
    }
  }

  async sendFile(name: string, fileData: Uint8Array): Promise<number> {
    const transferId = Math.floor(Math.random() * 0x7fffffff) + 1;
    const nameBytes = new TextEncoder().encode(name);
    const clampedName = nameBytes.length > 255 ? nameBytes.subarray(0, 255) : nameBytes;
    const sha256 = sha256Bytes(fileData);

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
    this.listeners.onProgress?.({ ...progress });

    this.pendingSends.set(transferId, {
      name,
      fileData,
      sha256,
      startedAt: Date.now(),
    });

    // Offer packet: [0x01, 0x30, id: u32, size: u64, name_len: u8, name_bytes, 32 bytes sha]
    const offerPacket = new Uint8Array(15 + clampedName.length + 32);
    const view = new DataView(offerPacket.buffer);
    view.setUint8(0, FILE_PROTOCOL_VERSION);
    view.setUint8(1, FileMessageType.OFFER);
    view.setUint32(2, transferId, true);
    view.setUint32(6, fileData.length & 0xffffffff, true);
    view.setUint32(10, Math.floor(fileData.length / 0x100000000), true);
    view.setUint8(14, clampedName.length);
    offerPacket.set(clampedName, 15);
    offerPacket.set(sha256, 15 + clampedName.length);

    const sent = await this.emitBinary(offerPacket);
    if (!sent) {
      this.pendingSends.delete(transferId);
      progress.status = 'error';
      progress.error = 'File DataChannel is not open';
      this.listeners.onProgress?.({ ...progress });
    }
    return transferId;
  }

  private async waitForBackpressure() {
    if (!this.getBufferedAmount) return;
    for (let i = 0; i < 60; i++) {
      const buffered = await this.getBufferedAmount();
      if (buffered < MAX_BUFFERED_AMOUNT) return;
      await new Promise((r) => setTimeout(r, 20));
    }
  }

  private async streamChunks(
    transferId: number,
    name: string,
    fileData: Uint8Array,
    sha256: Uint8Array
  ) {
    const progress = this.activeTransfers.get(transferId);
    const startedAt = Date.now();
    if (progress) {
      progress.status = 'in_progress';
      this.listeners.onProgress?.({ ...progress });
    }

    let offset = 0;
    while (offset < fileData.length) {
      if (!this.pendingSends.has(transferId)) return;
      const current = this.activeTransfers.get(transferId);
      if (!current || current.status === 'cancelled' || current.status === 'rejected') return;

      await this.waitForBackpressure();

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

      const sent = await this.emitBinary(chunkPacket);
      if (!sent) {
        this.pendingSends.delete(transferId);
        if (progress) {
          progress.status = 'error';
          progress.error = 'Failed to send file chunk';
          this.listeners.onProgress?.({ ...progress });
        }
        this.listeners.onComplete?.(transferId, name, true, undefined, false, 'Failed to send file chunk');
        return;
      }

      offset = end;
      if (progress) {
        const elapsedSec = Math.max(0.05, (Date.now() - startedAt) / 1000);
        progress.transferredBytes = offset;
        progress.progressPercent =
          fileData.length > 0 ? Math.min(100, Math.floor((offset / fileData.length) * 100)) : 100;
        progress.speedBps = Math.round(offset / elapsedSec);
        this.listeners.onProgress?.({ ...progress });
      }
      await new Promise((r) => setTimeout(r, 4));
    }

    if (!this.pendingSends.has(transferId)) return;

    const completePacket = new Uint8Array(38);
    const completeView = new DataView(completePacket.buffer);
    completeView.setUint8(0, FILE_PROTOCOL_VERSION);
    completeView.setUint8(1, FileMessageType.COMPLETE);
    completeView.setUint32(2, transferId, true);
    completePacket.set(sha256, 6);

    const completeSent = await this.emitBinary(completePacket);
    this.pendingSends.delete(transferId);

    if (!completeSent) {
      if (progress) {
        progress.status = 'error';
        progress.error = 'Failed to send completion packet';
        this.listeners.onProgress?.({ ...progress });
      }
      this.listeners.onComplete?.(transferId, name, true, undefined, false, 'Failed to send completion packet');
      return;
    }

    if (progress) {
      progress.status = 'completed';
      progress.progressPercent = 100;
      this.listeners.onProgress?.({ ...progress });
      this.listeners.onComplete?.(transferId, name, true, undefined, true);
    }
  }
}
