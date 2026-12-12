'use client';

import { useActionState, useState } from 'react';
import { AlertCircle, CheckCircle2, Undo2 } from 'lucide-react';

import {
  markRefundReturnedAction,
  type AdminMessageState,
} from '@/backend/actions/admin-message';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

const initialState: AdminMessageState = { status: 'idle' };

/**
 * "Refund wapis kar diya" for a refund-pending note: the owner
 * first returns the money from her bank/wallet, then confirms here
 * to clear the note (audited with the amount).
 */
export function RefundPendingButton({ orderId }: { orderId: string }) {
  const [state, action, pending] = useActionState(
    markRefundReturnedAction,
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
          Refund wapis kar diya (mark returned)
        </Button>
      ) : (
        <div className="space-y-2 rounded-lg border border-destructive/40 p-3">
          <p className="text-sm">
            Sirf tab confirm karein jab paisay waqai buyer ko wapis bhej
            diye hon. Is se refund pending note hat jayega.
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
                {pending ? 'Mark ho raha hai...' : 'Haan, paisay wapis kar diye'}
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
          <AlertTitle>Mark nahi hua</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
      {state.status === 'success' && (
        <Alert>
          <CheckCircle2 aria-hidden="true" />
          <AlertTitle>Ho gaya</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}
