import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const authState = vi.hoisted(() => ({ ok: true }));
const auditCalls = vi.hoisted(() => [] as Record<string, unknown>[]);
const settingsRow = vi.hoisted(() => ({
  card_payments_enabled: false as boolean,
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/backend/auth/admin', () => ({
  checkAdminApi: async () =>
    authState.ok
      ? { ok: true, user: { id: 'admin-1' } }
      : { ok: false, status: 401 },
}));
vi.mock('@/backend/audit/service', () => ({
  recordAdminAudit: async (input: Record<string, unknown>) => {
    auditCalls.push(input);
    return { ok: true };
  },
}));
vi.mock('@/backend/supabase/server', () => ({
  createSupabaseServerClient: async () => ({}),
}));
vi.mock('@/backend/supabase/service-role', () => ({
  createSupabaseServiceRoleClient: () => fakeSettingsClient(),
}));

function fakeSettingsClient() {
  return {
    from() {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { card_payments_enabled: settingsRow.card_payments_enabled },
              error: null,
            }),
          }),
        }),
        upsert: async (values: { card_payments_enabled: boolean }) => {
          settingsRow.card_payments_enabled = values.card_payments_enabled;
          return { error: null };
        },
      };
    },
  };
}

import { toggleCardPaymentsAction } from '@/backend/actions/admin-settings';
import {
  getCardPaymentsState,
  isCardPaymentsEffectivelyEnabled,
  resolveCardPaymentsState,
} from '@/backend/settings/service';

function toggleForm(enabled: boolean, confirm = true): FormData {
  const form = new FormData();
  form.set('enabled', String(enabled));
  if (confirm) form.set('confirm', 'yes');
  return form;
}

describe('card payments two-switch state', () => {
  beforeEach(() => {
    delete process.env.CARD_PAYMENTS_ENABLED;
    settingsRow.card_payments_enabled = false;
    authState.ok = true;
    auditCalls.length = 0;
  });

  afterEach(() => {
    delete process.env.CARD_PAYMENTS_ENABLED;
  });

  it('defaults off: both switches off means manual-only', async () => {
    expect(resolveCardPaymentsState(false, false).effective).toBe(false);
    const state = await getCardPaymentsState(fakeSettingsClient() as never);
    expect(state).toEqual({
      serverEnabled: false,
      toggleEnabled: false,
      effective: false,
    });
    expect(
      await isCardPaymentsEffectivelyEnabled(fakeSettingsClient() as never),
    ).toBe(false);
  });

  it('admin toggle on but server setting off stays off', async () => {
    settingsRow.card_payments_enabled = true;
    const state = await getCardPaymentsState(fakeSettingsClient() as never);
    expect(state.toggleEnabled).toBe(true);
    expect(state.serverEnabled).toBe(false);
    expect(state.effective).toBe(false);
    expect(
      await isCardPaymentsEffectivelyEnabled(fakeSettingsClient() as never),
    ).toBe(false);
  });

  it('server setting on but admin toggle off stays off', async () => {
    process.env.CARD_PAYMENTS_ENABLED = 'true';
    expect(
      await isCardPaymentsEffectivelyEnabled(fakeSettingsClient() as never),
    ).toBe(false);
  });

  it('both switches on enables card payments', async () => {
    process.env.CARD_PAYMENTS_ENABLED = 'true';
    settingsRow.card_payments_enabled = true;
    const state = await getCardPaymentsState(fakeSettingsClient() as never);
    expect(state.effective).toBe(true);
    expect(
      await isCardPaymentsEffectivelyEnabled(fakeSettingsClient() as never),
    ).toBe(true);
  });

  it('fails closed when the settings row cannot be read', async () => {
    process.env.CARD_PAYMENTS_ENABLED = 'true';
    const broken = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: null,
              error: { code: '42P01' },
            }),
          }),
        }),
      }),
    };
    expect(
      await isCardPaymentsEffectivelyEnabled(broken as never),
    ).toBe(false);
  });
});

describe('admin card toggle action', () => {
  beforeEach(() => {
    delete process.env.CARD_PAYMENTS_ENABLED;
    settingsRow.card_payments_enabled = false;
    authState.ok = true;
    auditCalls.length = 0;
  });

  afterEach(() => {
    delete process.env.CARD_PAYMENTS_ENABLED;
  });

  it('rejects unauthorized toggling', async () => {
    authState.ok = false;
    const result = await toggleCardPaymentsAction(
      { status: 'idle' },
      toggleForm(true),
    );
    expect(result.status).toBe('error');
    expect(settingsRow.card_payments_enabled).toBe(false);
    expect(auditCalls).toHaveLength(0);
  });

  it('requires the confirmation checkbox', async () => {
    const result = await toggleCardPaymentsAction(
      { status: 'idle' },
      toggleForm(true, false),
    );
    expect(result.status).toBe('error');
    expect(settingsRow.card_payments_enabled).toBe(false);
  });

  it('saves the toggle, audit-logs it, and warns server setting is off', async () => {
    const result = await toggleCardPaymentsAction(
      { status: 'idle' },
      toggleForm(true),
    );
    expect(result.status).toBe('success');
    if (result.status === 'success') {
      expect(result.message).toContain('server setting abhi band hai');
    }
    expect(settingsRow.card_payments_enabled).toBe(true);
    expect(auditCalls).toHaveLength(1);
    expect(auditCalls[0].action).toBe('card_payments_toggle_on');
    expect(auditCalls[0].adminUserId).toBe('admin-1');
  });

  it('turning off audit-logs and reports manual-only', async () => {
    settingsRow.card_payments_enabled = true;
    const result = await toggleCardPaymentsAction(
      { status: 'idle' },
      toggleForm(false),
    );
    expect(result.status).toBe('success');
    expect(settingsRow.card_payments_enabled).toBe(false);
    expect(auditCalls[0].action).toBe('card_payments_toggle_off');
  });
});
