import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Owner rule (12 Dec 2026): while CARD_PAYMENTS_ENABLED is off, Polar
 * and card wording must appear nowhere buyer-facing. Policy pages and
 * the secure-payment note already branch on the effective card state;
 * these guards keep it that way. There is also never a card-details
 * form in this codebase: card entry was always on Polar's hosted
 * checkout.
 */

const SRC = join(process.cwd(), 'src');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

describe('no Polar/card wording while card switch is off', () => {
  it('policy pages and secure note branch on the card switch', () => {
    for (const rel of [
      'app/(store)/privacy/page.tsx',
      'app/(store)/terms/page.tsx',
      'app/(store)/refund-policy/page.tsx',
      'components/checkout/secure-payment-note.tsx',
    ]) {
      const text = readFileSync(join(SRC, rel), 'utf8');
      expect(text, rel).toContain('isCardPaymentsEffectivelyEnabled');
    }
  });

  it('privacy off-branch describes manual payments only, no card mention', () => {
    const text = readFileSync(join(SRC, 'app/(store)/privacy/page.tsx'), 'utf8');
    expect(text).not.toContain('Card payments are not currently offered');
    expect(text).toContain(
      'Buyers in Pakistan pay by JazzCash, Easypaisa, or bank transfer in PKR',
    );
  });

  it('receipt Polar tax note is gated on the card switch', () => {
    const text = readFileSync(join(SRC, 'backend/email/receipt.ts'), 'utf8');
    const polarLines = text
      .split('\n')
      .filter((line) => line.includes('Polar'));
    expect(polarLines.length).toBeGreaterThan(0);
    // Both occurrences sit under a card-switch condition nearby.
    expect(text.match(/data\.cardEnabled === true/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('there is no card-details form anywhere in the codebase', () => {
    const cardField =
      /cardNumber|card_number|cc-number|cc-exp|cc-csc|\bcvc\b|\bcvv\b/i;
    for (const file of walk(SRC).filter((path) => /\.(tsx|ts)$/.test(path))) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(cardField);
    }
  });
});
