'use client';

import { useActionState } from 'react';
import { AlertCircle, CreditCard } from 'lucide-react';

import {
  startPaymentAction,
  type OrderPaymentState,
} from '@/backend/actions/payment';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { formatPkr } from '@/features/ebooks/format';

const initialState: OrderPaymentState = { status: 'idle' };

type OrderPaymentPanelProps = {
  orderNumber: string;
  amountPkr: number;
  paymentConfigured: boolean;
};

export function OrderPaymentPanel({
  orderNumber,
  amountPkr,
  paymentConfigured,
}: OrderPaymentPanelProps) {
  const [state, formAction, pending] = useActionState(
    startPaymentAction,
    initialState,
  );

  if (!paymentConfigured) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-muted-foreground">Amount due</span>
          <span className="text-lg font-semibold">{formatPkr(amountPkr)}</span>
        </div>
        <p className="text-sm text-muted-foreground">
          Online payment is temporarily unavailable. Please try again later.
        </p>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="orderNumber" value={orderNumber} />

      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-muted-foreground">Amount due</span>
        <span className="text-lg font-semibold">{formatPkr(amountPkr)}</span>
      </div>

      {state.status === 'error' && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Could not start checkout</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}

      <Button type="submit" className="w-full" disabled={pending}>
        <CreditCard aria-hidden="true" />
        {pending ? 'Opening secure checkout...' : 'Pay securely with Whop'}
      </Button>

      <p className="text-xs text-muted-foreground">
        You will be redirected to Whop to complete payment. This order is only
        marked paid after Whop confirms the payment with a signed server
        notification. Your download access is not granted before then.
      </p>
      <p className="text-xs text-muted-foreground">
        Already paid? Refresh this page after a few seconds to see the
        confirmed status.
      </p>
    </form>
  );
}
