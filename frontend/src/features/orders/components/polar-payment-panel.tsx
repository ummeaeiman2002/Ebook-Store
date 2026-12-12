'use client';

import { useActionState } from 'react';
import { AlertCircle, CreditCard, ShieldCheck } from 'lucide-react';

import {
  startPolarPaymentAction,
  type PolarPaymentState,
} from '@/backend/actions/polar-payment';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { formatStorePrice } from '@/features/ebooks/format';

const initialState: PolarPaymentState = { status: 'idle' };

type PolarPaymentPanelProps = {
  orderNumber: string;
  /** USD cents. */
  amount: number;
  configured: boolean;
};

export function PolarPaymentPanel({
  orderNumber,
  amount,
  configured,
}: PolarPaymentPanelProps) {
  const [state, formAction, pending] = useActionState(
    startPolarPaymentAction,
    initialState,
  );

  const amountLabel = formatStorePrice('USD', amount);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-muted-foreground">Amount due</span>
        <span className="text-right">
          <span className="text-lg font-semibold">{amountLabel}</span>
          <span className="block text-xs text-muted-foreground">
            + applicable tax calculated by Polar at checkout
          </span>
        </span>
      </div>

      <p className="text-sm text-muted-foreground">
        Pay securely by card. You will be redirected to our payment
        provider&apos;s checkout page, and your personalized download unlocks
        as soon as the payment is confirmed.
      </p>

      {state.status === 'error' && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Could not start card payment</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}

      {configured ? (
        <form action={formAction}>
          <input type="hidden" name="orderNumber" value={orderNumber} />
          <Button type="submit" className="w-full" disabled={pending}>
            <CreditCard aria-hidden="true" />
            {pending ? 'Opening secure checkout...' : `Pay ${amountLabel} by card`}
          </Button>
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">
          Card payment is temporarily unavailable. Please try again later.
        </p>
      )}

      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <ShieldCheck aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        Your card details are entered on the payment provider&apos;s secure
        page and are never stored on this store.
      </p>
    </div>
  );
}
