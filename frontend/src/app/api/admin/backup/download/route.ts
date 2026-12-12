import { POST as handler } from '@/backend/http/admin/backup-download';

export const runtime = 'nodejs';
// Exporting every table + storage files can take a while on a big store.
export const maxDuration = 300;

export const POST = handler;
