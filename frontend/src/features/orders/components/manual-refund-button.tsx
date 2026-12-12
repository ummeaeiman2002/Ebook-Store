'use client';

import { useActionState, useState } from 'react';
import { AlertCircle, CheckCircle2, Undo2 } from 'lucide-react';

import {
  markManualRefundAction,
  type ReviewPaymentState,
} from '@/backend/actions/admin-payment';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

const initialState: ReviewPaymentState = { status: 'idle' };

/**
 * "Mark refunded (manual)" for JazzCash/bank-paid orders, with an
 * inline two-step confirmation: the owner first sends the money
 * back from their wallet/bank, then confirms here to revoke the
 * buyer's download access.
 */
export function ManualRefundButton({ orderId }: { orderId: string }) {
  const [state, action, pending] = useActionState(
    markManualRefundAction,
    initialState,
  );
  const [confirming, setConfirming] = useState(false);

  return (
    <div className="space-y-2">
      {!confirming ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setConfirming(true)}
        >
          <Undo2 aria-hidden="true" />
          Mark refunded (manual)
        </Button>
      ) : (
        <div className="space-y-2 rounded-lg border border-destructive/40 p-3">
          <p className="text-sm">
            Only confirm after you have sent the refund back to the buyer
            from your JazzCash/bank account. This revokes their download
            access and cannot be undone.
          </p>
          <div className="flex gap-2">
            <form action={action}>
              <input type="hidden" name="orderId" value={orderId} />
              <Button
                type="submit"
                size="sm"
                variant="destructive"
                disabled={pending}
              >
                {pending ? 'Marking refunded...' : 'Yes, I refunded the buyer'}
              </Button>
            </form>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      {state.status === 'error' && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Could not mark refunded</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
      {state.status === 'success' && (
        <Alert>
          <CheckCircle2 aria-hidden="true" />
          <AlertTitle>Refunded</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}
