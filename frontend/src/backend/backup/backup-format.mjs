// Shared backup file format: used by the Next.js app (admin download +
// daily cron) and by scripts/verify-backup.mjs + scripts/restore-backup.mjs.
// Plain .mjs on purpose so plain `node` can import it without a build step.
//
// Encrypted file layout (version 1):
//   [8 bytes magic "HQEBK001"][uint32 BE header length][header JSON]
//   [AES-256-GCM ciphertext][16 byte GCM auth tag]
// The header JSON carries the KDF parameters, random salt and IV. The whole
// prefix (magic + length + header) is the GCM additional authenticated data,
// so tampering with the header also fails decryption. The key is derived
// from the passphrase with scrypt; the passphrase itself is never stored.
//
// Plaintext is a ZIP (stored, no compression) containing:
//   backup.json                 table rows + counts + SHA-256 checksums
//                               + storage manifest
//   files/<bucket>/<path>       storage objects, when included (size cap)
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
} from 'node:crypto';

export const BACKUP_MAGIC = 'HQEBK001';
export const BACKUP_FORMAT_VERSION = 1;
export const MIN_PASSPHRASE_LENGTH = 16;
/** Storage files are embedded only when their total size fits this cap. */
export const STORAGE_INCLUDE_CAP_BYTES = 100 * 1024 * 1024;
export const BACKUP_RETENTION_DAYS = 14;

/**
 * Tables included in every backup, in FK-safe restore order (parents
 * before children). download_links is deliberately excluded: it only
 * holds expiring token hashes that are reissued after a restore.
 */
export const BACKUP_TABLES = [
  'ebooks',
  'bundles',
  'bundle_ebooks',
  'buyers',
  'discount_codes',
  'orders',
  'order_items',
  'purchases',
  'manual_payment_submissions',
  'reviews',
  'payment_webhook_events',
  'admin_users',
  'admin_audit_logs',
  'store_settings',
];

/** Storage buckets covered by the manifest / embedded files. */
export const BACKUP_BUCKETS = ['ebooks', 'purchases', 'covers', 'payment-proofs'];

const SCRYPT_PARAMS = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };

export function isUsablePassphrase(passphrase) {
  return (
    typeof passphrase === 'string' &&
    passphrase.trim().length >= MIN_PASSPHRASE_LENGTH
  );
}

function deriveKey(passphrase, salt, params) {
  return scryptSync(passphrase, salt, 32, {
    N: params.N,
    r: params.r,
    p: params.p,
    maxmem: SCRYPT_PARAMS.maxmem,
  });
}

export function encryptBackup(plaintext, passphrase) {
  if (!isUsablePassphrase(passphrase)) {
    throw new Error(
      `Backup passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`,
    );
  }
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const header = {
    version: BACKUP_FORMAT_VERSION,
    kdf: 'scrypt',
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    cipher: 'aes-256-gcm',
    createdAt: new Date().toISOString(),
  };
  const headerBytes = Buffer.from(JSON.stringify(header), 'utf8');
  const prefix = Buffer.alloc(8 + 4 + headerBytes.length);
  prefix.write(BACKUP_MAGIC, 0, 'ascii');
  prefix.writeUInt32BE(headerBytes.length, 8);
  headerBytes.copy(prefix, 12);

  const key = deriveKey(passphrase, salt, SCRYPT_PARAMS);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(prefix);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext),
    cipher.final(),
  ]);
  return Buffer.concat([prefix, ciphertext, cipher.getAuthTag()]);
}

/**
 * Decrypts a backup file. Throws on a wrong passphrase, a tampered file,
 * or an unrecognised format — GCM authentication makes all three fail the
 * same way, which is intentional (no oracle about which one happened).
 */
export function decryptBackup(fileBytes, passphrase) {
  const buf = Buffer.isBuffer(fileBytes) ? fileBytes : Buffer.from(fileBytes);
  if (buf.length < 12 + 16 || buf.toString('ascii', 0, 8) !== BACKUP_MAGIC) {
    throw new Error('Not a Huma Qureshi Ebooks backup file (bad header).');
  }
  const headerLength = buf.readUInt32BE(8);
  if (headerLength <= 0 || headerLength > 65536 || 12 + headerLength + 16 > buf.length) {
    throw new Error('Backup file header is corrupt.');
  }
  let header;
  try {
    header = JSON.parse(buf.toString('utf8', 12, 12 + headerLength));
  } catch {
    throw new Error('Backup file header is corrupt.');
  }
  if (header.version !== BACKUP_FORMAT_VERSION || header.kdf !== 'scrypt') {
    throw new Error(`Unsupported backup version: ${header.version}`);
  }
  const prefix = buf.subarray(0, 12 + headerLength);
  const ciphertext = buf.subarray(12 + headerLength, buf.length - 16);
  const tag = buf.subarray(buf.length - 16);
  const key = deriveKey(
    passphrase,
    Buffer.from(header.salt, 'base64'),
    header,
  );
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(header.iv, 'base64'),
  );
  decipher.setAAD(prefix);
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new Error(
      'Decryption failed: wrong passphrase or the backup file was modified/corrupted.',
    );
  }
}

export function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex');
}

/** Deterministic JSON (sorted keys) so checksums are stable. */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
    .join(',')}}`;
}

export function tableChecksum(rows) {
  return sha256Hex(stableStringify(rows));
}

// ---------------------------------------------------------------- ZIP ----
// Minimal ZIP writer/reader (stored entries only, CRC-32 verified). Enough
// for our own backup payloads; no external dependency. PDFs/images barely
// compress anyway, and encryption happens over the whole archive.

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c;
  }
  return table;
})();

export function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** entries: [{ name: string, data: Buffer }] -> ZIP Buffer */
export function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = Buffer.isBuffer(entry.data)
      ? entry.data
      : Buffer.from(entry.data);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    localParts.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += 30 + name.length + data.length;
  }
  const centralSize = centralParts.reduce((sum, b) => sum + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, ...centralParts, end]);
}

/** ZIP Buffer -> [{ name, data }] with CRC verification. Throws if corrupt. */
export function readZip(buf) {
  const entries = [];
  let pos = 0;
  while (pos + 30 <= buf.length && buf.readUInt32LE(pos) === 0x04034b50) {
    const method = buf.readUInt16LE(pos + 8);
    const crc = buf.readUInt32LE(pos + 14);
    const size = buf.readUInt32LE(pos + 18);
    const nameLength = buf.readUInt16LE(pos + 26);
    const extraLength = buf.readUInt16LE(pos + 28);
    const nameStart = pos + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const name = buf.toString('utf8', nameStart, nameStart + nameLength);
    if (method !== 0) {
      throw new Error(`Unsupported ZIP compression method ${method} for ${name}`);
    }
    const data = buf.subarray(dataStart, dataStart + size);
    if (data.length !== size || crc32(data) !== crc) {
      throw new Error(`Backup archive entry is corrupt: ${name}`);
    }
    entries.push({ name, data: Buffer.from(data) });
    pos = dataStart + size;
  }
  if (entries.length === 0) {
    throw new Error('Backup archive is empty or corrupt.');
  }
  return entries;
}

// ------------------------------------------------------------- payload ----

/**
 * Builds the backup.json document. tables: { name: rows[] }.
 * storage: { manifest: [{bucket,path,size}], filesIncluded, note }
 */
export function buildBackupDocument({ tables, storage, source }) {
  const tableDocs = {};
  for (const name of BACKUP_TABLES) {
    const rows = tables[name] ?? [];
    tableDocs[name] = {
      count: rows.length,
      sha256: tableChecksum(rows),
      rows,
    };
  }
  return {
    format: 'huma-qureshi-ebooks-backup',
    version: BACKUP_FORMAT_VERSION,
    createdAt: new Date().toISOString(),
    source: source ?? 'admin-download',
    tables: tableDocs,
    storage: {
      manifest: storage?.manifest ?? [],
      filesIncluded: Boolean(storage?.filesIncluded),
      totalBytes: (storage?.manifest ?? []).reduce(
        (sum, item) => sum + (item.size ?? 0),
        0,
      ),
      note: storage?.note ?? '',
    },
    notes: [
      'Auth users and their passwords are NOT included. Recreate the admin user manually after restore, then add the new user id to admin_users.',
      'download_links are not included; buyers get fresh links after restore.',
    ],
  };
}

/**
 * Verifies a parsed backup.json: every expected table present, counts and
 * SHA-256 checksums match the rows. Returns { ok, problems, tables }.
 */
export function verifyBackupDocument(doc) {
  const problems = [];
  const tables = [];
  if (!doc || doc.format !== 'huma-qureshi-ebooks-backup') {
    return { ok: false, problems: ['Not a recognised backup document.'], tables };
  }
  for (const name of BACKUP_TABLES) {
    const entry = doc.tables?.[name];
    if (!entry || !Array.isArray(entry.rows)) {
      problems.push(`Table ${name} is missing.`);
      tables.push({ name, count: 0, checksumOk: false });
      continue;
    }
    const checksumOk = tableChecksum(entry.rows) === entry.sha256;
    if (!checksumOk) {
      problems.push(`Table ${name} checksum mismatch (tampered or corrupt).`);
    }
    if (entry.count !== entry.rows.length) {
      problems.push(
        `Table ${name} count mismatch: header ${entry.count}, actual ${entry.rows.length}.`,
      );
    }
    tables.push({ name, count: entry.rows.length, checksumOk });
  }
  return { ok: problems.length === 0, problems, tables };
}

/** Decrypt + unzip + parse + verify in one step (scripts + tests). */
export function openBackup(fileBytes, passphrase) {
  const plaintext = decryptBackup(fileBytes, passphrase);
  const entries = readZip(plaintext);
  const docEntry = entries.find((e) => e.name === 'backup.json');
  if (!docEntry) {
    throw new Error('Backup archive has no backup.json.');
  }
  const doc = JSON.parse(docEntry.data.toString('utf8'));
  const files = entries.filter((e) => e.name.startsWith('files/'));
  return { doc, files, verification: verifyBackupDocument(doc) };
}

export function backupFilename(date = new Date()) {
  const day = date.toISOString().slice(0, 10);
  return `huma-qureshi-ebooks-backup-${day}.enc`;
}

/**
 * Retention: given backup objects [{ name, createdAt }], returns the names
 * older than the retention window (to delete). Pure, so it is unit-tested.
 */
export function expiredBackupNames(objects, now = new Date(), retentionDays = BACKUP_RETENTION_DAYS) {
  const cutoff = now.getTime() - retentionDays * 24 * 60 * 60 * 1000;
  return objects
    .filter((object) => {
      const created = new Date(object.createdAt).getTime();
      return Number.isFinite(created) && created < cutoff;
    })
    .map((object) => object.name);
}
