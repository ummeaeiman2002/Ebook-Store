import { GET as handler } from '@/backend/http/ebook-sample';

export const runtime = 'nodejs';
// First request may generate the sample PDF server-side.
export const maxDuration = 60;

export const GET = handler;
