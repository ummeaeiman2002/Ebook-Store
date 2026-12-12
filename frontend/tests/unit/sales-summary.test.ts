import { describe, expect, it } from 'vitest';

import {
  computeSalesSummary,
  salesBoundaries,
  type SalesItemRow,
  type SalesOrderRow,
} from '@/backend/admin/sales';

function order(overrides: Partial<SalesOrderRow> = {}): SalesOrderRow {
  return {
    id: 'o1',
    order_number: 'ES-1',
    status: 'paid',
    currency: 'PKR',
    amount_pkr: 1500,
    amount_usd_cents: null,
    paid_at: '2026-12-12T06:00:00.000Z',
    refunded_at: null,
    is_preorder: false,
    release_at_snapshot: null,
    ebook_id: 'e1',
    bundle_id: null,
    ebook_title: 'Haraa Junoon',
    ebook_release_at: null,
    bundle_name: null,
    ...overrides,
  };
}

// 12 Dec 2026, 12:00 PKT = 07:00 UTC.
const NOW = new Date('2026-12-12T07:00:00.000Z');

describe('salesBoundaries', () => {
  it('uses Asia/Karachi day and month boundaries', () => {
    const bounds = salesBoundaries(NOW);

    // 12 Dec 00:00 PKT = 11 Dec 19:00 UTC.
    expect(new Date(bounds.todayStart).toISOString()).toBe(
      '2026-12-11T19:00:00.000Z',
    );
    // 1 Dec 00:00 PKT = 30 Nov 19:00 UTC.
    expect(new Date(bounds.monthStart).toISOString()).toBe(
      '2026-11-30T19:00:00.000Z',
    );
    expect(bounds.last7DaysStart).toBe(bounds.todayStart - 6 * 86400000);
  });

  it('an order paid late evening PKT counts as today, not tomorrow', () => {
    // 12 Dec 23:30 PKT = 12 Dec 18:30 UTC, still "today" in PKT even
    // though the UTC date has not rolled over the same way.
    const summary = computeSalesSummary(
      [order({ paid_at: '2026-12-12T18:30:00.000Z' })],
      [],
      0,
      new Date('2026-12-12T18:45:00.000Z'),
    );

    expect(summary.today.orders).toBe(1);
  });

  it('an order paid just after midnight PKT is not in yesterday', () => {
    // 12 Dec 00:30 PKT = 11 Dec 19:30 UTC.
    const summary = computeSalesSummary(
      [order({ paid_at: '2026-12-11T19:30:00.000Z' })],
      [],
      0,
      NOW,
    );

    expect(summary.today.orders).toBe(1);
    expect(summary.thisMonth.orders).toBe(1);
  });
});

describe('computeSalesSummary', () => {
  it('splits PKR and USD revenue and buckets by period', () => {
    const orders = [
      order({ id: 'today-pkr' }),
      order({
        id: 'today-usd',
        currency: 'USD',
        amount_pkr: null,
        amount_usd_cents: 599,
      }),
      // 8 Dec PKT: inside last 7 days and this month, not today.
      order({ id: 'week', paid_at: '2026-12-08T06:00:00.000Z' }),
      // 2 Dec PKT: this month, outside last 7 days.
      order({ id: 'month', paid_at: '2026-12-02T06:00:00.000Z' }),
      // November: all time only.
      order({ id: 'old', paid_at: '2026-11-15T06:00:00.000Z' }),
    ];

    const summary = computeSalesSummary(orders, [], 3, NOW);

    expect(summary.today).toEqual({ orders: 2, pkr: 1500, usdCents: 599 });
    expect(summary.last7Days).toEqual({
      orders: 3,
      pkr: 3000,
      usdCents: 599,
    });
    expect(summary.thisMonth).toEqual({
      orders: 4,
      pkr: 4500,
      usdCents: 599,
    });
    expect(summary.allTime).toEqual({ orders: 5, pkr: 6000, usdCents: 599 });
    expect(summary.pendingApprovals).toBe(3);
  });

  it('excludes refunded orders from revenue and counts refunds separately', () => {
    const orders = [
      order({ id: 'paid' }),
      order({
        id: 'refunded',
        status: 'refunded',
        currency: 'USD',
        amount_pkr: null,
        amount_usd_cents: 599,
        refunded_at: '2026-12-10T06:00:00.000Z',
      }),
      order({
        id: 'refunded-old',
        status: 'refunded',
        refunded_at: '2026-11-20T06:00:00.000Z',
      }),
      order({ id: 'pending', status: 'pending_payment', paid_at: null }),
    ];

    const summary = computeSalesSummary(orders, [], 0, NOW);

    expect(summary.allTime).toEqual({ orders: 1, pkr: 1500, usdCents: 0 });
    expect(summary.refundsThisMonth).toEqual({
      orders: 1,
      pkr: 0,
      usdCents: 599,
    });
    expect(summary.recentPaid).toHaveLength(1);
  });

  it('counts bundle items toward top ebooks and preorders', () => {
    const orders = [
      order({ id: 'single' }),
      order({
        id: 'bundle-order',
        ebook_id: null,
        bundle_id: 'b1',
        ebook_title: null,
        bundle_name: 'Romance Bundle',
        amount_pkr: 2500,
      }),
      order({
        id: 'pre',
        is_preorder: true,
        ebook_release_at: '2027-01-10T00:00:00.000Z',
      }),
    ];
    const items: SalesItemRow[] = [
      {
        order_id: 'bundle-order',
        ebook_id: 'e1',
        ebook_title: 'Haraa Junoon',
        is_preorder: false,
        release_at_snapshot: null,
        ebook_release_at: null,
      },
      {
        order_id: 'bundle-order',
        ebook_id: 'e2',
        ebook_title: 'Do Pal',
        is_preorder: true,
        release_at_snapshot: '2027-01-10T00:00:00.000Z',
        ebook_release_at: '2027-01-10T00:00:00.000Z',
      },
    ];

    const summary = computeSalesSummary(orders, items, 0, NOW);

    expect(summary.topEbooks[0]).toEqual({
      ebookId: 'e1',
      title: 'Haraa Junoon',
      orders: 3,
    });
    expect(summary.preorderOrders).toBe(2);
    expect(summary.upcomingReleases).toHaveLength(2);
    expect(summary.recentPaid[0].productName).toBeDefined();
  });
});
