import { randomBytes } from 'crypto';

export function generateOrderNumber(): string {
  const bytes = randomBytes(12);
  const hex = bytes.toString('hex').toUpperCase();
  return 'ES-' + hex.slice(0, 16);
}

