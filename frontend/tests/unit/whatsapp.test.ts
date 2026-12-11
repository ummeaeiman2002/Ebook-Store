import { afterEach, describe, expect, it } from 'vitest';

import {
  getWhatsAppSupportNumber,
  normalizeWhatsAppNumber,
} from '@/backend/config/env';

describe('WhatsApp number normalization', () => {
  it('converts Pakistani local format to international', () => {
    expect(normalizeWhatsAppNumber('03001234567')).toBe('923001234567');
    expect(normalizeWhatsAppNumber('0300 1234567')).toBe('923001234567');
  });

  it('keeps international format and strips symbols', () => {
    expect(normalizeWhatsAppNumber('+92 300 1234567')).toBe('923001234567');
    expect(normalizeWhatsAppNumber('+44 7700 900123')).toBe('447700900123');
  });

  it('rejects empty or implausible numbers', () => {
    expect(normalizeWhatsAppNumber(null)).toBeNull();
    expect(normalizeWhatsAppNumber('')).toBeNull();
    expect(normalizeWhatsAppNumber('12345')).toBeNull();
  });
});

describe('WhatsApp support number env fallback', () => {
  const originalSupport = process.env.WHATSAPP_SUPPORT_NUMBER;
  const originalManual = process.env.MANUAL_PAYMENT_WHATSAPP;

  afterEach(() => {
    if (originalSupport === undefined) delete process.env.WHATSAPP_SUPPORT_NUMBER;
    else process.env.WHATSAPP_SUPPORT_NUMBER = originalSupport;
    if (originalManual === undefined) delete process.env.MANUAL_PAYMENT_WHATSAPP;
    else process.env.MANUAL_PAYMENT_WHATSAPP = originalManual;
  });

  it('prefers WHATSAPP_SUPPORT_NUMBER', () => {
    process.env.WHATSAPP_SUPPORT_NUMBER = '03219876543';
    process.env.MANUAL_PAYMENT_WHATSAPP = '03001234567';
    expect(getWhatsAppSupportNumber()).toBe('923219876543');
  });

  it('falls back to MANUAL_PAYMENT_WHATSAPP', () => {
    delete process.env.WHATSAPP_SUPPORT_NUMBER;
    process.env.MANUAL_PAYMENT_WHATSAPP = '03001234567';
    expect(getWhatsAppSupportNumber()).toBe('923001234567');
  });

  it('returns null when neither is set (button hidden)', () => {
    delete process.env.WHATSAPP_SUPPORT_NUMBER;
    delete process.env.MANUAL_PAYMENT_WHATSAPP;
    expect(getWhatsAppSupportNumber()).toBeNull();
  });
});
