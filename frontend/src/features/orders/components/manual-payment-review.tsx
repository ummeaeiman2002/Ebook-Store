'use client';

import { useActionState } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';

import {
  approveManualPaymentAction,
  rejectManualPaymentAction,
  type ReviewPaymentState,
} from '@/backend/actions/admin-payment';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

const initialState: ReviewPaymentState = { status: 'idle' };

type ManualPaymentReviewProps = {
  submissionId: string;
  orderId: string;
};

export function ManualPaymentReview({
  submissionId,
  orderId,
}: ManualPaymentReviewProps) {
  const [approveState, approveAction, approving] = useActionState(
    approveManualPaymentAction,
    initialState,
  );
  const [rejectState, rejectAction, rejecting] = useActionState(
    rejectManualPaymentAction,
    initialState,
  );

  const busy = approving || rejecting;

  return (
    <div className="space-y-3 rounded-lg border border-border p-3">
      <p className="text-sm font-medium">Verify this payment</p>
      <p className="text-xs text-muted-foreground">
        Check your bank or wallet statement before approving. Approving marks
        the order paid and unlocks the buyer&apos;s download flow.
      </p>

      {approveState.status === 'error' && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Could not approve</AlertTitle>
          <AlertDescription>{approveState.message}</AlertDescription>
        </Alert>
      )}

      {approveState.status === 'success' && (
        <Alert>
          <CheckCircle2 aria-hidden="true" />
          <AlertTitle>Approved</AlertTitle>
          <AlertDescription>{approveState.message}</AlertDescription>
        </Alert>
      )}

      {rejectState.status === 'error' && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Could not reject</AlertTitle>
          <AlertDescription>{rejectState.message}</AlertDescription>
        </Alert>
      )}

      {rejectState.status === 'success' && (
        <Alert>
          <CheckCircle2 aria-hidden="true" />
          <AlertTitle>Rejected</AlertTitle>
          <AlertDescription>{rejectState.message}</AlertDescription>
        </Alert>
      )}

      <form action={approveAction}>
        <input type="hidden" name="submissionId" value={submissionId} />
        <input type="hidden" name="orderId" value={orderId} />
        <Button type="submit" size="sm" disabled={busy}>
          {approving ? 'Approving...' : 'Approve payment'}
        </Button>
      </form>

      <form action={rejectAction} className="space-y-2">
        <input type="hidden" name="submissionId" value={submissionId} />
        <input type="hidden" name="orderId" value={orderId} />
        <Textarea
          name="reason"
          required
          maxLength={500}
          rows={2}
          placeholder="Reason shown to the buyer, e.g. transaction ID not found."
        />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={busy}
        >
          {rejecting ? 'Rejecting...' : 'Reject proof'}
        </Button>
      </form>
    </div>
  );
}
