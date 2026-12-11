'use client';

import { useActionState, useId } from 'react';
import { Download, ShieldCheck } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  requestLibraryDownloadAction,
  unlockLibraryDownloadAction,
  type LibraryDownloadState,
} from '@/backend/actions/library';

const initialState: LibraryDownloadState = { status: 'idle' };

type LibraryItemActionsProps = {
  orderId: string;
  ebookId: string;
  /** unlock = first one-time issuance; reissue = fresh link, old revoked. */
  mode: 'unlock' | 'reissue';
};

/**
 * Library unlock / new-link form. Both modes collect the same
 * watermark acknowledgement as the guest order page before any PDF
 * is generated or link issued.
 */
export function LibraryItemActions({
  orderId,
  ebookId,
  mode,
}: LibraryItemActionsProps) {
  const [state, formAction, pending] = useActionState(
    mode === 'unlock'
      ? unlockLibraryDownloadAction
      : requestLibraryDownloadAction,
    initialState,
  );
  const acknowledgedInputId = useId();

  if (state.status === 'success') {
    return (
      <div className="space-y-3">
        <Alert>
          <ShieldCheck aria-hidden="true" />
          <AlertTitle>Your ebook is ready</AlertTitle>
          <AlertDescription>
            Your personalized copy is ready. Your download link expires on{' '}
            {new Date(state.expiresAt).toLocaleString()}. Save the file
            before the link expires.
          </AlertDescription>
        </Alert>
        <Button render={<a href={state.downloadUrl} />}>
          <Download aria-hidden="true" />
          Download PDF
        </Button>
        <p className="text-xs text-muted-foreground">
          This link works once and expires in 10 minutes. If it expires,
          request a new link here anytime.
        </p>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="orderId" value={orderId} />
      <input type="hidden" name="ebookId" value={ebookId} />

      {state.status === 'error' && (
        <Alert variant="destructive">
          <AlertTitle>Could not prepare your copy</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3">
        <p className="text-sm font-medium">Watermark notice</p>
        <p className="text-xs text-muted-foreground">
          Your mobile number and email address will be printed as a
          watermark on every page of your personalized copy. This helps
          protect the ebook from unauthorized sharing.
        </p>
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
      </div>

      <Button type="submit" size="sm" disabled={pending}>
        {pending
          ? 'Preparing your copy...'
          : mode === 'unlock'
            ? 'Unlock & download'
            : 'Request new download link'}
      </Button>
      {mode === 'reissue' ? (
        <p className="text-xs text-muted-foreground">
          Requesting a new link cancels the previous one. The new link
          works once and expires in 10 minutes.
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Preparing your PDF can take up to a minute.
        </p>
      )}
    </form>
  );
}
