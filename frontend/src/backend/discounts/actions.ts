'use server';

import { revalidatePath } from 'next/cache';

import { checkAdminApi } from '@/backend/auth/admin';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';
import { isUuid } from '@/backend/lib/uuid';
import {
  createDiscountCode,
  deleteDiscountCode,
  discountCodeInputSchema,
  setDiscountCodeActive,
} from './service';

export type DiscountFormState =
  | { status: 'idle' }
  | { status: 'error'; message: string }
  | { status: 'success'; message: string };

async function requireAdmin() {
  const auth = await checkAdminApi();
  if (!auth.ok) {
    return null;
  }
  return createSupabaseServiceRoleClient();
}

export async function createDiscountCodeAction(
  _prevState: DiscountFormState,
  formData: FormData,
): Promise<DiscountFormState> {
  const supabase = await requireAdmin();
  if (!supabase) {
    return { status: 'error', message: 'You are not authorized to manage discount codes.' };
  }

  const ebookIdRaw = formData.get('ebookId');
  const expiresRaw = formData.get('expiresAt');
  const maxUsesRaw = formData.get('maxUses');

  const parsed = discountCodeInputSchema.safeParse({
    code: formData.get('code'),
    percentOff: formData.get('percentOff'),
    ebookId:
      typeof ebookIdRaw === 'string' && ebookIdRaw.trim() ? ebookIdRaw : null,
    expiresAt:
      typeof expiresRaw === 'string' && expiresRaw.trim() ? expiresRaw : null,
    maxUses:
      typeof maxUsesRaw === 'string' && maxUsesRaw.trim() ? maxUsesRaw : null,
    active: formData.get('active') === 'on',
  });

  if (!parsed.success) {
    return {
      status: 'error',
      message: parsed.error.issues[0]?.message ?? 'Check the form and try again.',
    };
  }

  if (parsed.data.expiresAt) {
    const expiry = new Date(parsed.data.expiresAt).getTime();
    if (!Number.isFinite(expiry) || expiry <= Date.now()) {
      return { status: 'error', message: 'Expiry date must be in the future.' };
    }
  }

  const result = await createDiscountCode(supabase, parsed.data);

  if (result.status === 'duplicate') {
    return { status: 'error', message: 'A discount code with this text already exists.' };
  }

  if (result.status !== 'ok') {
    return { status: 'error', message: 'Could not create the discount code. Please try again.' };
  }

  revalidatePath('/admin/discounts');
  return {
    status: 'success',
    message: `Code ${result.discount.code} created (${result.discount.percent_off}% off).`,
  };
}

export async function toggleDiscountCodeAction(formData: FormData): Promise<void> {
  const supabase = await requireAdmin();
  if (!supabase) {
    return;
  }

  const id = formData.get('id');
  const active = formData.get('active') === 'true';
  if (!isUuid(id)) {
    return;
  }

  await setDiscountCodeActive(supabase, id, active);
  revalidatePath('/admin/discounts');
}

export async function deleteDiscountCodeAction(formData: FormData): Promise<void> {
  const supabase = await requireAdmin();
  if (!supabase) {
    return;
  }

  const id = formData.get('id');
  if (!isUuid(id)) {
    return;
  }

  await deleteDiscountCode(supabase, id);
  revalidatePath('/admin/discounts');
}
