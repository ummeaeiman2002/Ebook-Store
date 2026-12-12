import { POST as handler } from '@/backend/http/admin/downloads';

// Admin reissue can trigger personalized PDF generation.
export const maxDuration = 60;

export const POST = handler;
