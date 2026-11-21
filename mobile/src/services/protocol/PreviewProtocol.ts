/**
 * DPJ1 frame encoder and decoder for darpan.preview channel
 *
 * Header:
 * 0..3: "DPJ1" (Magic 4 bytes)
 * 4..5: width (u16 little-endian)
 * 6..7: height (u16 little-endian)
 * 8..N: JPEG image bytes
 */

export interface PreviewFrame {
  width: number;
  height: number;
  jpegBytes: Uint8Array;
}

export class PreviewProtocol {
  private static readonly MAGIC = [0x44, 0x50, 0x4a, 0x31]; // "DPJ1"

  static isDpj1Frame(data: Uint8Array): boolean {
    if (data.length < 8) return false;
    return (
      data[0] === this.MAGIC[0] &&
      data[1] === this.MAGIC[1] &&
      data[2] === this.MAGIC[2] &&
      data[3] === this.MAGIC[3]
    );
  }

  static unpackPreview(data: Uint8Array): PreviewFrame | null {
    if (!this.isDpj1Frame(data)) return null;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const width = view.getUint16(4, true);
    const height = view.getUint16(6, true);
    const jpegBytes = data.subarray(8);
    return { width, height, jpegBytes };
  }

  static packPreview(width: number, height: number, jpegBytes: Uint8Array): Uint8Array {
    const total = 8 + jpegBytes.length;
    const out = new Uint8Array(total);
    out.set(this.MAGIC, 0);
    const view = new DataView(out.buffer);
    view.setUint16(4, width, true);
    view.setUint16(6, height, true);
    out.set(jpegBytes, 8);
    return out;
  }
}
