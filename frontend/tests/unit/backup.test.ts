import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  BACKUP_TABLES,
  buildBackupDocument,
  buildZip,
  decryptBackup,
  encryptBackup,
  expiredBackupNames,
  isUsablePassphrase,
  openBackup,
  readZip,
  verifyBackupDocument,
} from '@/backend/backup/backup-format.mjs';
import { POST as cronBackup } from '@/backend/http/cron-backup';

const PASSPHRASE = 'correct horse battery staple 2026';

function sampleTables(): Record<string, Record<string, unknown>[]> {
  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const name of BACKUP_TABLES) tables[name] = [];
  tables.ebooks = [{ id: 'e1', title: 'Test Novel' }];
  tables.buyers = [{ id: 'b1', email: 'buyer@example.com' }];
  tables.orders = [{ id: 'o1', buyer_id: 'b1', amount_pkr: 500 }];
  return tables;
}

function sampleBackupBytes(): Buffer {
  const doc = buildBackupDocument({
    tables: sampleTables(),
    storage: {
      manifest: [{ bucket: 'ebooks', path: 'novel.pdf', size: 5 }],
      filesIncluded: true,
      note: 'Storage files are embedded in this backup.',
    },
    source: 'admin-download',
  });
  const zip = buildZip([
    { name: 'backup.json', data: Buffer.from(JSON.stringify(doc)) },
    { name: 'files/ebooks/novel.pdf', data: Buffer.from('hello') },
  ]);
  return encryptBackup(zip, PASSPHRASE);
}

describe('backup encryption', () => {
  it('round-trips encrypt/decrypt', () => {
    const plaintext = Buffer.from('secret store data');
    const encrypted = encryptBackup(plaintext, PASSPHRASE);
    expect(encrypted.includes(plaintext)).toBe(false);
    expect(decryptBackup(encrypted, PASSPHRASE).equals(plaintext)).toBe(true);
  });

  it('uses a random salt/IV: same input encrypts differently', () => {
    const a = encryptBackup(Buffer.from('x'), PASSPHRASE);
    const b = encryptBackup(Buffer.from('x'), PASSPHRASE);
    expect(a.equals(b)).toBe(false);
  });

  it('rejects a wrong passphrase', () => {
    const encrypted = encryptBackup(Buffer.from('data'), PASSPHRASE);
    expect(() =>
      decryptBackup(encrypted, 'wrong passphrase entirely!!'),
    ).toThrow(/Decryption failed/);
  });

  it('rejects tampered ciphertext (GCM authentication)', () => {
    const encrypted = Buffer.from(sampleBackupBytes());
    encrypted[encrypted.length - 20] ^= 0xff;
    expect(() => decryptBackup(encrypted, PASSPHRASE)).toThrow(
      /Decryption failed/,
    );
  });

  it('rejects a tampered header (AAD covers the prefix)', () => {
    const encrypted = Buffer.from(sampleBackupBytes());
    encrypted[20] ^= 0x01;
    expect(() => decryptBackup(encrypted, PASSPHRASE)).toThrow();
  });

  it('rejects non-backup files and short passphrases', () => {
    expect(() => decryptBackup(Buffer.from('not a backup'), PASSPHRASE)).toThrow(
      /Not a Huma Qureshi Ebooks backup/,
    );
    expect(isUsablePassphrase('short')).toBe(false);
    expect(isUsablePassphrase(undefined)).toBe(false);
    expect(isUsablePassphrase(PASSPHRASE)).toBe(true);
    expect(() => encryptBackup(Buffer.from('x'), 'short')).toThrow(
      /at least 16/,
    );
  });
});

describe('backup document + archive', () => {
  it('opens a full backup and verifies counts/checksums/manifest', () => {
    const { doc, files, verification } = openBackup(
      sampleBackupBytes(),
      PASSPHRASE,
    );
    expect(verification.ok).toBe(true);
    expect(doc.tables.orders.count).toBe(1);
    expect(doc.storage.manifest).toEqual([
      { bucket: 'ebooks', path: 'novel.pdf', size: 5 },
    ]);
    expect(files).toHaveLength(1);
    expect(files[0].data.toString()).toBe('hello');
  });

  it('detects row tampering via checksum mismatch', () => {
    const doc = buildBackupDocument({ tables: sampleTables() });
    doc.tables.orders.rows[0].amount_pkr = 1;
    const verification = verifyBackupDocument(doc);
    expect(verification.ok).toBe(false);
    expect(verification.problems.join(' ')).toMatch(/orders checksum/);
  });

  it('detects count mismatch and missing tables', () => {
    const doc = buildBackupDocument({ tables: sampleTables() });
    doc.tables.buyers.count = 99;
    delete (doc.tables as Record<string, unknown>).reviews;
    const verification = verifyBackupDocument(doc);
    expect(verification.ok).toBe(false);
    expect(verification.problems.join(' ')).toMatch(/buyers count/);
    expect(verification.problems.join(' ')).toMatch(/reviews is missing/);
  });

  it('zip entries are CRC-verified on read', () => {
    const zip = Buffer.from(
      buildZip([{ name: 'a.txt', data: Buffer.from('hello world') }]),
    );
    expect(readZip(zip)[0].data.toString()).toBe('hello world');
    zip[35] ^= 0xff; // first data byte of a.txt
    expect(() => readZip(zip)).toThrow(/corrupt/);
  });
});

describe('backup retention', () => {
  it('expires backups older than 14 days, keeps recent ones', () => {
    const now = new Date('2026-12-20T00:00:00Z');
    const expired = expiredBackupNames(
      [
        { name: 'daily/old.enc', createdAt: '2026-12-01T00:00:00Z' },
        { name: 'daily/edge.enc', createdAt: '2026-12-06T00:00:01Z' },
        { name: 'daily/new.enc', createdAt: '2026-12-19T00:00:00Z' },
        { name: 'daily/bad.enc', createdAt: 'not-a-date' },
      ],
      now,
    );
    expect(expired).toEqual(['daily/old.enc']);
  });
});

describe('cron backup endpoint auth', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function request(headers: Record<string, string> = {}): Request {
    return new Request('http://localhost/api/cron/backup', {
      method: 'POST',
      headers,
    });
  }

  it('returns 503 when backup is not configured', async () => {
    vi.stubEnv('BACKUP_PASSPHRASE', '');
    vi.stubEnv('BACKUP_CRON_SECRET', '');
    vi.stubEnv('CRON_SECRET', '');
    const response = await cronBackup(request());
    expect(response.status).toBe(503);
  });

  it('returns generic 401 with no secret', async () => {
    vi.stubEnv('BACKUP_PASSPHRASE', PASSPHRASE);
    vi.stubEnv('BACKUP_CRON_SECRET', 'cron-secret-value-0123456789');
    const response = await cronBackup(request());
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Unauthorized' });
  });

  it('returns generic 401 with a wrong secret', async () => {
    vi.stubEnv('BACKUP_PASSPHRASE', PASSPHRASE);
    vi.stubEnv('BACKUP_CRON_SECRET', 'cron-secret-value-0123456789');
    const response = await cronBackup(
      request({ authorization: 'Bearer wrong-secret-value-0123456789' }),
    );
    expect(response.status).toBe(401);
  });

  it('accepts the shared CRON_SECRET as fallback (auth passes, store unconfigured)', async () => {
    vi.stubEnv('BACKUP_PASSPHRASE', PASSPHRASE);
    vi.stubEnv('BACKUP_CRON_SECRET', '');
    vi.stubEnv('CRON_SECRET', 'shared-cron-secret-0123456789');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    const response = await cronBackup(
      request({ authorization: 'Bearer shared-cron-secret-0123456789' }),
    );
    // Auth passed; 503 because no Supabase service client in tests.
    expect(response.status).toBe(503);
  });
});
