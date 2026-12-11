'use client';

import { useActionState, useId } from 'react';
import { AlertCircle, Download, ShieldCheck } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  prepareDeliveryAction,
  type DeliveryActionState,
} from '@/backend/actions/delivery';

const initialState: DeliveryActionState = { status: 'idle' };

type OrderDeliveryPanelProps = {
  orderNumber: string;
  buyerName: string;
  buyerMobile: string;
  buyerEmail: string;
  alreadyAcknowledged: boolean;
  /** Set on bundle orders: which included ebook this panel unlocks. */
  ebookId?: string;
  /** Title shown in the unlock button on bundle orders. */
  ebookTitle?: string;
};

export function OrderDeliveryPanel({
  orderNumber,
  buyerName,
  buyerMobile,
  buyerEmail,
  alreadyAcknowledged,
  ebookId,
  ebookTitle,
}: OrderDeliveryPanelProps) {
  const [state, formAction, pending] = useActionState(
    prepareDeliveryAction,
    initialState,
  );
  // Bundle order pages render one panel per ebook; ids must stay unique.
  const emailInputId = useId();
  const acknowledgedInputId = useId();

  if (state.status === 'success') {
    return (
      <div className="space-y-4">
        <Alert>
          <ShieldCheck aria-hidden="true" />
          <AlertTitle>Your ebook is unlocked</AlertTitle>
          <AlertDescription>
            Your personalized copy is ready. Your download link expires on{' '}
            {new Date(state.expiresAt).toLocaleString()}. Save the file before
            the link expires.
          </AlertDescription>
        </Alert>
        <Button render={<a href={state.downloadUrl} />}>
          <Download aria-hidden="true" />
          Download PDF
        </Button>
        <p className="text-xs text-muted-foreground">
          This link works once and expires in 10 minutes. It will not be
          shown again. If it expires, contact the store owner to request a
          new one.
        </p>
      </div>
    );
  }

  if (state.status === 'link-issued') {
    return (
      <Alert>
        <AlertCircle aria-hidden="true" />
        <AlertTitle>Download link already issued</AlertTitle>
        <AlertDescription>{state.message}</AlertDescription>
      </Alert>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="orderNumber" value={orderNumber} />
      {ebookId ? (
        <input type="hidden" name="ebookId" value={ebookId} />
      ) : null}

      {state.status === 'error' && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Could not prepare your copy</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-4">
        <p className="font-medium">Watermark notice</p>
        <p className="text-sm text-muted-foreground">
          Your mobile number and email address will be printed as a
          watermark on every page of your personalized copy. This helps
          protect the ebook from unauthorized sharing.
        </p>
        <dl className="grid gap-1 text-sm">
          <div className="flex gap-2">
            <dt className="text-muted-foreground">Name:</dt>
            <dd className="font-medium">{buyerName}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-muted-foreground">Mobile:</dt>
            <dd className="font-medium">{buyerMobile}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-muted-foreground">Email:</dt>
            <dd className="font-medium">{buyerEmail}</dd>
          </div>
        </dl>
      </div>

      <div className="space-y-2">
        <Label htmlFor={emailInputId}>Your checkout email</Label>
        <Input
          id={emailInputId}
          name="buyerEmail"
          type="email"
          required
          maxLength={254}
          placeholder="you@example.com"
        />
        <p className="text-xs text-muted-foreground">
          Enter the email address you used at checkout. This confirms the
          order is yours before your download is prepared.
        </p>
      </div>

      {alreadyAcknowledged ? (
        <input type="hidden" name="acknowledged" value="on" />
      ) : (
        <div className="flex items-start gap-2">
          <input
            id={acknowledgedInputId}
            name="acknowledged"
            type="checkbox"
            required
            className="mt-0.5 size-4 shrink-0 accent-primary"
          />
          <Label
            htmlFor={acknowledgedInputId}
            className="font-normal leading-snug text-muted-foreground"
          >
            I understand and agree that my mobile number and email
            address will be watermarked on every page.
          </Label>
        </div>
      )}

      <Button type="submit" disabled={pending}>
        {pending
          ? 'Unlocking your ebook...'
          : ebookTitle
            ? `Unlock ${ebookTitle}`
            : 'Unlock Your Ebook'}
      </Button>
      <p className="text-xs text-muted-foreground">
        Confirm your mobile number and email address above first. They
        will be printed as a watermark on every page of your personalized
        copy.
        Preparing your PDF can take up to a minute.
      </p>
    </form>
  );
}
