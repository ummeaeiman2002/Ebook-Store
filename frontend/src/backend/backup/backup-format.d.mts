export const BACKUP_MAGIC: string;
export const BACKUP_FORMAT_VERSION: number;
export const MIN_PASSPHRASE_LENGTH: number;
export const STORAGE_INCLUDE_CAP_BYTES: number;
export const BACKUP_RETENTION_DAYS: number;
export const BACKUP_TABLES: string[];
export const BACKUP_BUCKETS: string[];

export function isUsablePassphrase(
  passphrase: string | null | undefined,
): boolean;
export function encryptBackup(plaintext: Buffer, passphrase: string): Buffer;
export function decryptBackup(fileBytes: Buffer, passphrase: string): Buffer;
export function sha256Hex(data: Buffer | string): string;
export function stableStringify(value: unknown): string;
export function tableChecksum(rows: unknown[]): string;
export function crc32(buf: Buffer): number;
export function buildZip(
  entries: { name: string; data: Buffer }[],
): Buffer;
export function readZip(buf: Buffer): { name: string; data: Buffer }[];

export type BackupStorageManifestItem = {
  bucket: string;
  path: string;
  size: number;
};

export type BackupDocument = {
  format: string;
  version: number;
  createdAt: string;
  source: string;
  tables: Record<
    string,
    { count: number; sha256: string; rows: Record<string, unknown>[] }
  >;
  storage: {
    manifest: BackupStorageManifestItem[];
    filesIncluded: boolean;
    totalBytes: number;
    note: string;
  };
  notes: string[];
};

export function buildBackupDocument(input: {
  tables: Record<string, Record<string, unknown>[]>;
  storage?: {
    manifest: BackupStorageManifestItem[];
    filesIncluded: boolean;
    note?: string;
  };
  source?: string;
}): BackupDocument;

export function verifyBackupDocument(doc: BackupDocument): {
  ok: boolean;
  problems: string[];
  tables: { name: string; count: number; checksumOk: boolean }[];
};

export function openBackup(
  fileBytes: Buffer,
  passphrase: string,
): {
  doc: BackupDocument;
  files: { name: string; data: Buffer }[];
  verification: ReturnType<typeof verifyBackupDocument>;
};

export function backupFilename(date?: Date): string;
export function expiredBackupNames(
  objects: { name: string; createdAt: string }[],
  now?: Date,
  retentionDays?: number,
): string[];
