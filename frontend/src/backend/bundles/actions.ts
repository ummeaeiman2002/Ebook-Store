'use server';

import { revalidatePath } from 'next/cache';

import { checkAdminApi } from '@/backend/auth/admin';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';
import { normalizeOptionalPath } from '@/backend/ebooks/validation';
import { isUuid } from '@/backend/lib/uuid';
import { bundleInputSchema, deleteBundle, saveBundle } from './service';

export type BundleFormState =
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

function revalidateBundlePaths(slug?: string) {
  revalidatePath('/admin/bundles');
  revalidatePath('/ebooks');
  if (slug) {
    revalidatePath(`/bundles/${slug}`);
  }
}

export async function saveBundleAction(
  _prevState: BundleFormState,
  formData: FormData,
): Promise<BundleFormState> {
  const supabase = await requireAdmin();
  if (!supabase) {
    return { status: 'error', message: 'You are not authorized to manage bundles.' };
  }

  const bundleIdRaw = formData.get('bundleId');
  const bundleId =
    typeof bundleIdRaw === 'string' && bundleIdRaw.trim()
      ? bundleIdRaw.trim()
      : undefined;

  if (bundleId !== undefined && !isUuid(bundleId)) {
    return { status: 'error', message: 'This bundle no longer exists.' };
  }

  const parsed = bundleInputSchema.safeParse({
    name: formData.get('name'),
    slug: formData.get('slug'),
    description: formData.get('description') ?? '',
    price_pkr: formData.get('price_pkr'),
    price_usd: formData.get('price_usd') ?? '',
    status: formData.get('status'),
    cover_path: normalizeOptionalPath(formData.get('cover_path')),
    ebookIds: formData.getAll('ebookIds'),
  });

  if (!parsed.success) {
    return {
      status: 'error',
      message: parsed.error.issues[0]?.message ?? 'Check the form and try again.',
    };
  }

  const result = await saveBundle(supabase, parsed.data, bundleId);

  if (result.status === 'duplicate-slug') {
    return {
      status: 'error',
      message: 'A bundle with this slug already exists. Choose another slug.',
    };
  }

  if (result.status === 'invalid') {
    return { status: 'error', message: result.message };
  }

  if (result.status === 'not-found') {
    return { status: 'error', message: 'This bundle no longer exists.' };
  }

  if (result.status !== 'ok') {
    return { status: 'error', message: 'Could not save the bundle. Please try again.' };
  }

  revalidateBundlePaths(result.bundle.slug);
  return {
    status: 'success',
    message: bundleId
      ? `Bundle "${result.bundle.name}" saved.`
      : `Bundle "${result.bundle.name}" created.`,
  };
}

export async function deleteBundleAction(formData: FormData): Promise<void> {
  const supabase = await requireAdmin();
  if (!supabase) {
    return;
  }

  const id = formData.get('id');
  if (!isUuid(id)) {
    return;
  }

  await deleteBundle(supabase, id);
  revalidateBundlePaths();
}
