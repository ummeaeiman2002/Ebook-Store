import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getHealth, resetHealthCache } from '@/backend/health/service';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

vi.mock('@/backend/supabase/service-role', () => ({
  createSupabaseServiceRoleClient: vi.fn(),
}));

function fakeDbClient(error: { code: string } | null) {
  return {
    from() {
      return {
        select() {
          return {
            limit() {
              return Promise.resolve({ error });
            },
          };
        },
      };
    },
  };
}

const originalEnv = { ...process.env };

beforeEach(() => {
  resetHealthCache();
  delete process.env.MANUAL_PAYMENT_ENABLED;
  delete process.env.MANUAL_PAYMENT_ACCOUNT_NAME;
  delete process.env.MANUAL_PAYMENT_ACCOUNT_NUMBER;
  delete process.env.MANUAL_PAYMENT_JAZZCASH_NUMBER;
  delete process.env.MANUAL_PAYMENT_EASYPAISA_NUMBER;
  delete process.env.NEXT_PUBLIC_APP_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.CARD_PAYMENTS_ENABLED;
  delete process.env.BANK_ACCOUNT_TITLE;
  delete process.env.BANK_IBAN;
  delete process.env.MANUAL_PAYMENT_INTL_ENABLED;
  delete process.env.TRUSTED_EDGE;
});

afterEach(() => {
  for (const key of Object.keys(originalEnv)) {
    process.env[key] = originalEnv[key];
  }
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) {
      delete process.env[key];
    }
  }
  vi.mocked(createSupabaseServiceRoleClient).mockReset();
});

describe('getHealth', () => {
  it('reports degraded when Supabase is unconfigured', async () => {
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(null);

    const result = await getHealth();

    expect(result.status).toBe('degraded');
    expect(result.checks.database).toBe('unconfigured');
    expect(result.checks.payments).toBe('unconfigured');
  });

  it('reports degraded when the database is unreachable', async () => {
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(
      fakeDbClient({ code: 'ECONNREFUSED' }) as never,
    );

    const result = await getHealth();

    expect(result.status).toBe('degraded');
    expect(result.checks.database).toBe('unreachable');
  });

  it('reports degraded when the database works but payments are unconfigured', async () => {
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(
      fakeDbClient(null) as never,
    );

    const result = await getHealth();

    expect(result.status).toBe('degraded');
    expect(result.checks.database).toBe('ok');
    expect(result.checks.payments).toBe('unconfigured');
  });

  it('reports ok in manual-only mode when PKR and USD manual routes are configured', async () => {
    process.env.MANUAL_PAYMENT_ACCOUNT_NAME = 'Store Owner';
    process.env.MANUAL_PAYMENT_ACCOUNT_NUMBER = '03001234567';
    process.env.BANK_ACCOUNT_TITLE = 'Store Owner';
    process.env.BANK_IBAN = 'PK00TEST0000000000000000';
    process.env.NEXT_PUBLIC_APP_URL = 'https://example.com';
    process.env.POLAR_ACCESS_TOKEN = 'polar_test_token';
    process.env.POLAR_WEBHOOK_SECRET = 'whsec_test';

    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(
      fakeDbClient(null) as never,
    );

    const result = await getHealth();

    expect(result.status).toBe('ok');
    expect(result.checks.database).toBe('ok');
    expect(result.checks.payments).toBe('configured');
    expect(typeof result.checkedAt).toBe('string');
  });

  it('warns and degrades in production when TRUSTED_EDGE is unset', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    process.env.MANUAL_PAYMENT_ACCOUNT_NAME = 'Store Owner';
    process.env.MANUAL_PAYMENT_ACCOUNT_NUMBER = '03001234567';
    process.env.BANK_ACCOUNT_TITLE = 'Store Owner';
    process.env.BANK_IBAN = 'PK00TEST0000000000000000';
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(
      fakeDbClient(null) as never,
    );

    const result = await getHealth();

    expect(result.checks.payments).toBe('configured');
    expect(result.warnings).toContain('trusted_edge_unset');
    expect(result.status).toBe('degraded');
    vi.unstubAllEnvs();
  });

  it('caches the result for ~30s instead of re-checking the database', async () => {
    const client = fakeDbClient(null);
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(client as never);

    const first = await getHealth();
    // Even if the database would now fail, the cached result is served.
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(
      fakeDbClient({ code: 'ECONNREFUSED' }) as never,
    );
    const second = await getHealth();

    expect(second).toBe(first);
    expect(createSupabaseServiceRoleClient).toHaveBeenCalledTimes(1);
  });
});
