import { POST as handler } from '@/backend/http/downloads';

// Download issuance can trigger personalized PDF generation.
export const maxDuration = 60;

export const POST = handler;
