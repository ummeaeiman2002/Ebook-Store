import { POST as handler } from '@/backend/http/cron-backup';

export const runtime = 'nodejs';
export const maxDuration = 300;

export const POST = handler;
