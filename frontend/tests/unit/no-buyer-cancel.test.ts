import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Owner rule (12 Dec 2026): buyers must never see a cancel option,
 * before or after payment, and policy/contact wording must not invite
 * cancellation or refund requests. Admin reject of unpaid/mismatched
 * orders stays admin-only (covered in admin-messages.test.ts, which
 * also proves a paid order can never be cancelled).
 */

const SRC = join(process.cwd(), 'src');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

function buyerFacingFiles(): string[] {
  const roots = [
    join(SRC, 'app', '(store)'),
    join(SRC, 'components'),
    join(SRC, 'features'),
  ];
  return roots
    .flatMap(walk)
    .filter((path) => /\.(tsx|ts)$/.test(path))
    .filter((path) => !path.includes('/admin/') && !path.includes('admin-'));
}

describe('no buyer-facing cancel option', () => {
  it('no buyer page invites cancellation or refund requests', () => {
    const inviting =
      /cancel your order|cancel this order|request a refund|refund requests|how to request a refund/i;
    for (const file of buyerFacingFiles()) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(inviting);
    }
  });

  it('buyer order page and library render no cancel action', () => {
    for (const rel of [
      'app/(store)/orders/[orderNumber]/page.tsx',
      'app/(store)/library/page.tsx',
    ]) {
      const text = readFileSync(join(SRC, rel), 'utf8');
      expect(text, rel).not.toMatch(/>\s*Cancel\b|Cancel order|rejectOrder/i);
    }
  });

  it('refund policy states completed purchases cannot be cancelled by the buyer', () => {
    const text = readFileSync(
      join(SRC, 'app/(store)/refund-policy/page.tsx'),
      'utf8',
    );
    expect(text).toContain(
      'Completed purchases cannot be cancelled by the buyer.',
    );
    // Legal rules stay: defective, wrong file, non-delivery, pre-order.
    expect(text).toMatch(/defective or unreadable/);
    expect(text).toMatch(/wrong ebook/);
    expect(text).toMatch(/never delivered/);
    expect(text).toMatch(/Pre-orders can be refunded/);
  });
});
