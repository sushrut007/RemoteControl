import { sha256Bytes, bytesEqual } from '../../utils/sha256';
import { base64ToUint8Array, uint8ArrayToBase64 } from '../../utils/base64';

export const CLIPBOARD_PROTOCOL_VERSION = 0x01;

export enum ClipboardMessageType {
  INLINE = 0x40,
  CHUNK = 0x41,
  COMPLETE = 0x42,
}

export enum ClipboardKind {
  TEXT = 0,
  IMAGE = 1,
}

const INLINE_THRESHOLD_BYTES = 48 * 1024;
const CHUNK_SIZE_BYTES = 32 * 1024;
const MAX_CLIPBOARD_BYTES = 8 * 1024 * 1024;
const MAX_BUFFERED_AMOUNT = 256 * 1024;

export type ClipboardBinarySender = (bytes: Uint8Array) => boolean | Promise<boolean> | void;
export type ClipboardBackpressureProvider = () => number | Promise<number>;

export interface ClipboardApplyHandler {
  onApplyText: (text: string) => void | Promise<void>;
  onApplyImageBase64: (base64Png: string) => void | Promise<void>;
}

export class ClipboardSyncManager {
  private sendBinary: ClipboardBinarySender | null = null;
  private getBufferedAmount: ClipboardBackpressureProvider | null = null;
  private applyHandler: ClipboardApplyHandler | null = null;
  private enabled = true;
  private nextClipId = 1;
  private lastLocalSha: Uint8Array | null = null;
  private lastRemoteSha: Uint8Array | null = null;

  private incoming = new Map<
    number,
    { kind: ClipboardKind; totalSize: number; chunks: Uint8Array[]; receivedBytes: number }
  >();

  constructor(
    sendBinary: ClipboardBinarySender | null = null,
    applyHandler: ClipboardApplyHandler | null = null
  ) {
    this.sendBinary = sendBinary;
    this.applyHandler = applyHandler;
  }

  setSendBinary(fn: ClipboardBinarySender) {
    this.sendBinary = fn;
  }

  setBackpressureProvider(fn: ClipboardBackpressureProvider | null) {
    this.getBufferedAmount = fn;
  }

  setApplyHandler(handler: ClipboardApplyHandler) {
    this.applyHandler = handler;
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  static isClipboardPacket(data: Uint8Array): boolean {
    if (data.length < 2 || data[0] !== CLIPBOARD_PROTOCOL_VERSION) return false;
    const t = data[1];
    return (
      t === ClipboardMessageType.INLINE ||
      t === ClipboardMessageType.CHUNK ||
      t === ClipboardMessageType.COMPLETE
    );
  }

  async pushText(text: string): Promise<boolean> {
    if (!this.enabled || !text) return false;
    const utf8 = new TextEncoder().encode(text);
    const clamped = utf8.length > MAX_CLIPBOARD_BYTES ? utf8.subarray(0, MAX_CLIPBOARD_BYTES) : utf8;
    return await this.sendPayload(ClipboardKind.TEXT, clamped);
  }

  async pushImageBase64(base64Png: string): Promise<boolean> {
    if (!this.enabled || !base64Png) return false;
    const bytes = base64ToUint8Array(base64Png);
    if (bytes.length === 0 || bytes.length > MAX_CLIPBOARD_BYTES) return false;
    return await this.sendPayload(ClipboardKind.IMAGE, bytes);
  }

  private async emitBinary(bytes: Uint8Array): Promise<boolean> {
    if (!this.sendBinary) return false;
    const res = await this.sendBinary(bytes);
    return res !== false;
  }

  private async waitForBackpressure() {
    if (!this.getBufferedAmount) return;
    for (let i = 0; i < 60; i++) {
      const buffered = await this.getBufferedAmount();
      if (buffered < MAX_BUFFERED_AMOUNT) return;
      await new Promise((r) => setTimeout(r, 20));
    }
  }

  private async sendPayload(kind: ClipboardKind, bytes: Uint8Array): Promise<boolean> {
    const sha = sha256Bytes(bytes);
    if (this.lastRemoteSha && bytesEqual(sha, this.lastRemoteSha)) return false;
    if (this.lastLocalSha && bytesEqual(sha, this.lastLocalSha)) return false;
    this.lastLocalSha = sha;

    const clipId = this.nextClipId++;
    if (bytes.length <= INLINE_THRESHOLD_BYTES) {
      // [0x01, 0x40, kind: u8, id: u32, len: u32, bytes]
      const pkt = new Uint8Array(11 + bytes.length);
      const dv = new DataView(pkt.buffer);
      dv.setUint8(0, CLIPBOARD_PROTOCOL_VERSION);
      dv.setUint8(1, ClipboardMessageType.INLINE);
      dv.setUint8(2, kind);
      dv.setUint32(3, clipId, true);
      dv.setUint32(7, bytes.length, true);
      pkt.set(bytes, 11);
      return await this.emitBinary(pkt);
    }

    // Background 32 KiB chunk streaming over darpan.files without touching FileTransfer history
    let offset = 0;
    while (offset < bytes.length) {
      await this.waitForBackpressure();
      const end = Math.min(offset + CHUNK_SIZE_BYTES, bytes.length);
      const slice = bytes.subarray(offset, end);

      // [0x01, 0x41, kind: u8, id: u32, total: u64, offset: u64, len: u32, data]
      const chunkPkt = new Uint8Array(27 + slice.length);
      const dv = new DataView(chunkPkt.buffer);
      dv.setUint8(0, CLIPBOARD_PROTOCOL_VERSION);
      dv.setUint8(1, ClipboardMessageType.CHUNK);
      dv.setUint8(2, kind);
      dv.setUint32(3, clipId, true);
      dv.setUint32(7, bytes.length & 0xffffffff, true);
      dv.setUint32(11, Math.floor(bytes.length / 0x100000000), true);
      dv.setUint32(15, offset & 0xffffffff, true);
      dv.setUint32(19, Math.floor(offset / 0x100000000), true);
      dv.setUint32(23, slice.length, true);
      chunkPkt.set(slice, 27);

      const ok = await this.emitBinary(chunkPkt);
      if (!ok) return false;
      offset = end;
      await new Promise((r) => setTimeout(r, 2));
    }

    // [0x01, 0x42, kind: u8, id: u32, total: u64, sha256: 32]
    const donePkt = new Uint8Array(47);
    const doneView = new DataView(donePkt.buffer);
    doneView.setUint8(0, CLIPBOARD_PROTOCOL_VERSION);
    doneView.setUint8(1, ClipboardMessageType.COMPLETE);
    doneView.setUint8(2, kind);
    doneView.setUint32(3, clipId, true);
    doneView.setUint32(7, bytes.length & 0xffffffff, true);
    doneView.setUint32(11, Math.floor(bytes.length / 0x100000000), true);
    donePkt.set(sha, 15);
    return await this.emitBinary(donePkt);
  }

  handleIncomingBinary(data: Uint8Array) {
    if (!this.enabled || data.length < 2 || data[0] !== CLIPBOARD_PROTOCOL_VERSION) return;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const type = view.getUint8(1);

    if (type === ClipboardMessageType.INLINE && data.length >= 11) {
      const kind = view.getUint8(2) as ClipboardKind;
      const len = view.getUint32(7, true);
      if (len > MAX_CLIPBOARD_BYTES || data.length < 11 + len) return;
      this.applyRemote(kind, data.subarray(11, 11 + len));
      return;
    }

    if (type === ClipboardMessageType.CHUNK && data.length >= 27) {
      const kind = view.getUint8(2) as ClipboardKind;
      const clipId = view.getUint32(3, true);
      const total = view.getUint32(11, true) * 0x100000000 + view.getUint32(7, true);
      const offset = view.getUint32(19, true) * 0x100000000 + view.getUint32(15, true);
      const len = view.getUint32(23, true);
      if (total > MAX_CLIPBOARD_BYTES || data.length < 27 + len) return;

      let entry = this.incoming.get(clipId);
      if (!entry) {
        entry = { kind, totalSize: total, chunks: [], receivedBytes: 0 };
        this.incoming.set(clipId, entry);
      }
      if (offset === entry.receivedBytes) {
        const slice = new Uint8Array(data.subarray(27, 27 + len));
        entry.chunks.push(slice);
        entry.receivedBytes += slice.length;
      }
      return;
    }

    if (type === ClipboardMessageType.COMPLETE && data.length >= 47) {
      const clipId = view.getUint32(3, true);
      const total = view.getUint32(11, true) * 0x100000000 + view.getUint32(7, true);
      const expectedSha = data.subarray(15, 47);
      const entry = this.incoming.get(clipId);
      this.incoming.delete(clipId);
      if (!entry || entry.receivedBytes !== total) return;

      const full = new Uint8Array(entry.receivedBytes);
      let pos = 0;
      for (const c of entry.chunks) {
        full.set(c, pos);
        pos += c.length;
      }
      const actualSha = sha256Bytes(full);
      if (!bytesEqual(actualSha, expectedSha)) return;
      this.applyRemote(entry.kind, full);
    }
  }

  private applyRemote(kind: ClipboardKind, bytes: Uint8Array) {
    if (bytes.length === 0) return;
    const sha = sha256Bytes(bytes);
    if (this.lastRemoteSha && bytesEqual(sha, this.lastRemoteSha)) return;
    this.lastRemoteSha = sha;
    this.lastLocalSha = sha;

    if (kind === ClipboardKind.TEXT) {
      const text = new TextDecoder().decode(bytes);
      this.applyHandler?.onApplyText(text);
    } else if (kind === ClipboardKind.IMAGE) {
      this.applyHandler?.onApplyImageBase64(uint8ArrayToBase64(bytes));
    }
  }
}
