'use client';

import { useActionState } from 'react';
import { AlertCircle, CheckCircle2, Mail } from 'lucide-react';

import {
  resendReceiptAction,
  type ResendReceiptState,
} from '@/backend/actions/admin-receipt';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

const initialState: ResendReceiptState = { status: 'idle' };

export function ResendReceiptButton({ orderId }: { orderId: string }) {
  const [state, action, pending] = useActionState(
    resendReceiptAction,
    initialState,
  );

  return (
    <div className="space-y-2">
      <form action={action}>
        <input type="hidden" name="orderId" value={orderId} />
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          <Mail aria-hidden="true" />
          {pending ? 'Sending...' : 'Resend receipt'}
        </Button>
      </form>
      {state.status === 'error' && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Could not send</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
      {state.status === 'success' && (
        <Alert>
          <CheckCircle2 aria-hidden="true" />
          <AlertTitle>Sent</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}
