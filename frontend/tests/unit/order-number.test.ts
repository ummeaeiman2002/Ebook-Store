import { describe, expect, it } from 'vitest';

import { generateOrderNumber } from '@/backend/orders/format';

describe('order numbers', () => {
  it('matches the expected non-guessable format', () => {
    expect(generateOrderNumber()).toMatch(/^ES-[0-9A-F]{16}$/);
  });

  it('does not repeat across a sample', () => {
    const numbers = new Set(
      Array.from({ length: 500 }, () => generateOrderNumber()),
    );

    expect(numbers.size).toBe(500);
  });
});
