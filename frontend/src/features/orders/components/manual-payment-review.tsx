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
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

const initialState: ReviewPaymentState = { status: 'idle' };

type ManualPaymentReviewProps = {
  submissionId: string;
  orderId: string;
  /** Fraud-check warnings; approval then needs explicit confirmation. */
  mismatchReasons?: string[];
};

export function ManualPaymentReview({
  submissionId,
  orderId,
  mismatchReasons = [],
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
        Always compare the screenshot, amount, and transaction reference
        with your own bank or wallet statement before approving. No
        warning above does not mean the payment is verified; the
        automatic check only compares what the buyer typed with the
        order. Approving marks the order paid and unlocks the
        buyer&apos;s download flow.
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

      <form action={approveAction} className="space-y-3">
        <input type="hidden" name="submissionId" value={submissionId} />
        <input type="hidden" name="orderId" value={orderId} />
        {mismatchReasons.length > 0 && (
          <label className="flex items-start gap-2 rounded-lg border border-destructive/50 bg-destructive/5 p-3 text-sm">
            <input
              type="checkbox"
              name="confirmMismatch"
              value="yes"
              required
              className="mt-1 size-4 shrink-0"
            />
            <span>
              I have checked my own bank or wallet statement and this
              payment is genuine, even though it does not match the
              order country, method, or amount shown above.
            </span>
          </label>
        )}
        <Button type="submit" size="sm" disabled={busy}>
          {approving ? 'Approving...' : 'Approve payment'}
        </Button>
      </form>

      <form action={rejectAction} className="space-y-2">
        <input type="hidden" name="submissionId" value={submissionId} />
        <input type="hidden" name="orderId" value={orderId} />
        <Label htmlFor={`reject-reason-${submissionId}`}>
          Reason for rejecting this proof
        </Label>
        <Textarea
          id={`reject-reason-${submissionId}`}
          name="reason"
          required
          maxLength={500}
          rows={2}
          aria-describedby={`reject-reason-hint-${submissionId}`}
          placeholder="Reason shown to the buyer, e.g. transaction ID not found."
        />
        <p
          id={`reject-reason-hint-${submissionId}`}
          className="text-xs text-muted-foreground"
        >
          This reason is shown to the buyer so they can fix and resubmit
          their payment proof.
        </p>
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
