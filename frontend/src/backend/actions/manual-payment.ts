'use server';

import { headers } from 'next/headers';

import { getClientKey } from '@/backend/http/client-ip';
import { submitManualPayment } from '@/backend/payments/manual/service';
import {
  submitManualPaymentSchema,
  type SubmitManualPaymentInput,
} from '@/backend/payments/manual/validation';
import { rateLimit } from '@/backend/rate-limit/memory';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

export type ManualPaymentFormState =
  | { status: 'idle' }
  | {
      status: 'field-error';
      fieldErrors: Partial<
        Record<'paymentMethod' | 'reference' | 'note', string>
      >;
    }
  | { status: 'error'; message: string }
  | { status: 'success'; message: string };

function extractFieldErrors(
  issues: { path: PropertyKey[]; message: string }[],
): Partial<Record<'paymentMethod' | 'reference' | 'note', string>> {
  const fieldErrors: Partial<
    Record<'paymentMethod' | 'reference' | 'note', string>
  > = {};

  for (const issue of issues) {
    const field = issue.path[0];

    if (
      (field === 'paymentMethod' || field === 'reference' || field === 'note') &&
      !fieldErrors[field]
    ) {
      fieldErrors[field] = issue.message;
    }
  }

  return fieldErrors;
}

export async function submitManualPaymentAction(
  _prevState: ManualPaymentFormState,
  formData: FormData,
): Promise<ManualPaymentFormState> {
  const parsed = submitManualPaymentSchema.safeParse({
    orderNumber: formData.get('orderNumber'),
    paymentMethod: formData.get('paymentMethod'),
    reference: formData.get('reference'),
    note: formData.get('note') ?? undefined,
  });

  if (!parsed.success) {
    return {
      status: 'field-error',
      fieldErrors: extractFieldErrors(
        parsed.error.issues as { path: PropertyKey[]; message: string }[],
      ),
    };
  }

  const input: SubmitManualPaymentInput = parsed.data;

  const orderNumber = input.orderNumber.toUpperCase();
  const requestHeaders = await headers();
  const clientKey = getClientKey(requestHeaders);

  const ipLimit = rateLimit(
    `manual-pay:ip:${clientKey}`,
    10,
    10 * 60 * 1000,
  );

  if (!ipLimit.ok) {
    return {
      status: 'error',
      message: 'Too many attempts. Please try again in a few minutes.',
    };
  }

  const orderLimit = rateLimit(
    `manual-pay:order:${orderNumber}`,
    5,
    10 * 60 * 1000,
  );

  if (!orderLimit.ok) {
    return {
      status: 'error',
      message: 'Too many attempts for this order. Please try again later.',
    };
  }

  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return {
      status: 'error',
      message: 'Payment is not configured. Please try again later.',
    };
  }

  const result = await submitManualPayment(supabase, {
    orderNumber,
    paymentMethod: input.paymentMethod,
    reference: input.reference,
    note: input.note,
  });

  switch (result.status) {
    case 'ok':
      return {
        status: 'success',
        message:
          'Payment proof submitted. The store owner will verify your payment and unlock your download.',
      };
    case 'already-pending':
      return {
        status: 'error',
        message:
          'You already submitted a payment proof for this order. Please wait for the store owner to review it.',
      };
    case 'not-found':
      return {
        status: 'error',
        message: 'We could not find this order.',
      };
    case 'not-payable':
      return {
        status: 'error',
        message:
          'This order is not awaiting payment. If you already paid, refresh the order page.',
      };
    case 'invalid-method':
      return {
        status: 'field-error',
        fieldErrors: {
          paymentMethod: 'Choose one of the available payment methods.',
        },
      };
    case 'not-configured':
      return {
        status: 'error',
        message:
          'Manual payment is not configured for this order currency. Please contact the store owner.',
      };
    default:
      return {
        status: 'error',
        message: 'Could not submit your payment proof. Please try again.',
      };
  }
}
