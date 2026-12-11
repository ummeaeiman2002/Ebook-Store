import { createHmac } from 'crypto';

import { describe, expect, it } from 'vitest';

import { verifyPolarSignature } from '@/backend/payments/polar/webhook';

const KEY_BYTES = Buffer.from('polar-test-signing-key-0123456789');
const SECRET = `whsec_${KEY_BYTES.toString('base64')}`;
const NOW = 1_800_000_000;

function sign(args: {
  webhookId: string;
  timestamp: number;
  body: string;
  key?: Buffer;
}): string {
  const signature = createHmac('sha256', args.key ?? KEY_BYTES)
    .update(`${args.webhookId}.${args.timestamp}.${args.body}`)
    .digest('base64');
  return `v1,${signature}`;
}

function headersFor(args: {
  webhookId: string;
  timestamp: number;
  signature: string;
}): Headers {
  return new Headers({
    'webhook-id': args.webhookId,
    'webhook-timestamp': String(args.timestamp),
    'webhook-signature': args.signature,
  });
}

describe('verifyPolarSignature', () => {
  const body = JSON.stringify({ type: 'order.paid', data: { id: 'ord_1' } });

  it('accepts a valid Standard Webhooks signature', () => {
    const signature = sign({ webhookId: 'msg_1', timestamp: NOW, body });

    expect(
      verifyPolarSignature({
        rawBody: body,
        headers: headersFor({
          webhookId: 'msg_1',
          timestamp: NOW,
          signature,
        }),
        secret: SECRET,
        nowSeconds: NOW,
      }),
    ).toBe(true);
  });

  it('accepts one valid signature among several', () => {
    const valid = sign({ webhookId: 'msg_2', timestamp: NOW, body });

    expect(
      verifyPolarSignature({
        rawBody: body,
        headers: headersFor({
          webhookId: 'msg_2',
          timestamp: NOW,
          signature: `v1,invalidsignature ${valid}`,
        }),
        secret: SECRET,
        nowSeconds: NOW,
      }),
    ).toBe(true);
  });

  it('rejects a tampered body', () => {
    const signature = sign({ webhookId: 'msg_3', timestamp: NOW, body });

    expect(
      verifyPolarSignature({
        rawBody: `${body} `,
        headers: headersFor({
          webhookId: 'msg_3',
          timestamp: NOW,
          signature,
        }),
        secret: SECRET,
        nowSeconds: NOW,
      }),
    ).toBe(false);
  });

  it('rejects a signature made with the wrong key', () => {
    const signature = sign({
      webhookId: 'msg_4',
      timestamp: NOW,
      body,
      key: Buffer.from('another-key'),
    });

    expect(
      verifyPolarSignature({
        rawBody: body,
        headers: headersFor({
          webhookId: 'msg_4',
          timestamp: NOW,
          signature,
        }),
        secret: SECRET,
        nowSeconds: NOW,
      }),
    ).toBe(false);
  });

  it('rejects stale and future timestamps outside the tolerance', () => {
    const stale = sign({ webhookId: 'msg_5', timestamp: NOW - 301, body });
    const future = sign({ webhookId: 'msg_6', timestamp: NOW + 301, body });

    expect(
      verifyPolarSignature({
        rawBody: body,
        headers: headersFor({
          webhookId: 'msg_5',
          timestamp: NOW - 301,
          signature: stale,
        }),
        secret: SECRET,
        nowSeconds: NOW,
      }),
    ).toBe(false);
    expect(
      verifyPolarSignature({
        rawBody: body,
        headers: headersFor({
          webhookId: 'msg_6',
          timestamp: NOW + 301,
          signature: future,
        }),
        secret: SECRET,
        nowSeconds: NOW,
      }),
    ).toBe(false);
  });

  it('rejects missing headers', () => {
    expect(
      verifyPolarSignature({
        rawBody: body,
        headers: new Headers(),
        secret: SECRET,
        nowSeconds: NOW,
      }),
    ).toBe(false);
  });
});
