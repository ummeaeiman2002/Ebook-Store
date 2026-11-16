// Whop is disabled while the store uses manual payment review. The handler in
// src/backend/http/whop.ts keeps the original webhook code commented and now
// responds with 410 Gone so no external webhook can confirm an order.
import { POST as handler } from '@/backend/http/whop';

export const runtime = 'nodejs';

export const POST = handler;
