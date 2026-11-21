export const FILE_PROTOCOL_VERSION = 0x01;

export enum FileMessageType {
  OFFER = 0x30,
  ACCEPT = 0x31,
  REJECT = 0x32,
  CHUNK = 0x33,
  COMPLETE = 0x34,
  CANCEL = 0x35,
}

export interface FileTransferProgress {
  id: number;
  name: string;
  size: number;
  transferredBytes: number;
  progressPercent: number;
  speedBps: number;
  isOutgoing: boolean;
  status: 'pending' | 'in_progress' | 'completed' | 'rejected' | 'cancelled' | 'error';
  error?: string;
}

export interface IncomingFileOffer {
  id: number;
  name: string;
  size: number;
  sha256Hex: string;
}
