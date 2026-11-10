import { GET as handler } from '@/backend/http/cron-cleanup';

export const runtime = 'nodejs';

export const GET = handler;
