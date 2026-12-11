import { describe, expect, it } from 'vitest';

import { ORDER_STATUSES } from '@/features/orders/constants';
import {
  acknowledgeDeliverySchema,
  createOrderSchema,
  orderNumberSchema,
  orderStatusSchema,
} from '@/backend/orders/validation';

const validOrder = {
  ebookId: '3f2504e0-4f89-41d3-9a0c-0305e82c3301',
  name: '  Test Buyer  ',
  email: '  Buyer@Example.com ',
  mobile: '03001234567',
};

describe('checkout validation', () => {
  it('accepts and trims valid buyer input', () => {
    const parsed = createOrderSchema.parse(validOrder);

    expect(parsed.name).toBe('Test Buyer');
    expect(parsed.email).toBe('Buyer@Example.com');
  });

  it('rejects invalid email, mobile, and ebook id', () => {
    expect(
      createOrderSchema.safeParse({ ...validOrder, email: 'not-an-email' })
        .success,
    ).toBe(false);
    expect(
      createOrderSchema.safeParse({ ...validOrder, mobile: 'abc' }).success,
    ).toBe(false);
    expect(
      createOrderSchema.safeParse({ ...validOrder, ebookId: 'not-a-uuid' })
        .success,
    ).toBe(false);
  });

  it('rejects overlong names and emails', () => {
    expect(
      createOrderSchema.safeParse({ ...validOrder, name: 'a'.repeat(201) })
        .success,
    ).toBe(false);
    expect(
      createOrderSchema.safeParse({
        ...validOrder,
        email: `${'a'.repeat(250)}@example.com`,
      }).success,
    ).toBe(false);
  });
});

describe('order number validation', () => {
  it('accepts generated order numbers case-insensitively', () => {
    expect(orderNumberSchema.safeParse('ES-0123456789ABCDEF').success).toBe(
      true,
    );
    expect(orderNumberSchema.safeParse('es-0123456789abcdef').success).toBe(
      true,
    );
  });

  it('rejects malformed and path-like order numbers', () => {
    expect(orderNumberSchema.safeParse('ES-123').success).toBe(false);
    expect(orderNumberSchema.safeParse('ES-0123456789ABCDEG').success).toBe(
      false,
    );
    expect(orderNumberSchema.safeParse('../orders').success).toBe(false);
  });
});

describe('delivery acknowledgement validation', () => {
  it('requires an explicit acknowledgement', () => {
    expect(
      acknowledgeDeliverySchema.safeParse({
        orderNumber: 'ES-0123456789ABCDEF',
        buyerEmail: 'buyer@example.com',
        acknowledged: 'on',
      }).success,
    ).toBe(true);

    expect(
      acknowledgeDeliverySchema.safeParse({
        orderNumber: 'ES-0123456789ABCDEF',
        buyerEmail: 'buyer@example.com',
        acknowledged: 'off',
      }).success,
    ).toBe(false);

    // The checkout email is the second factor for delivery issuance.
    expect(
      acknowledgeDeliverySchema.safeParse({
        orderNumber: 'ES-0123456789ABCDEF',
        acknowledged: 'on',
      }).success,
    ).toBe(false);
  });
});

describe('order status filter validation', () => {
  it('accepts only known statuses', () => {
    for (const status of ORDER_STATUSES) {
      expect(orderStatusSchema.safeParse(status).success).toBe(true);
    }

    expect(orderStatusSchema.safeParse('unknown').success).toBe(false);
  });
});
