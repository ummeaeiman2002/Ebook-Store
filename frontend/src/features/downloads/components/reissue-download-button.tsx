'use client';

import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RotateCcw,
} from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

type ReissueState =
  | { status: 'idle' }
  | { status: 'error'; message: string }
  | { status: 'success'; message: string };

type ReissueDownloadButtonProps = {
  purchaseId: string;
  disabledReason?: string;
};

/**
 * Admin download reset. No copyable link is created or shown: the
 * previous download is cancelled and the buyer unlocks again from
 * their order page or library, where only a Download PDF button
 * appears.
 */
export function ReissueDownloadButton({
  purchaseId,
  disabledReason,
}: ReissueDownloadButtonProps) {
  const [state, setState] = useState<ReissueState>({ status: 'idle' });
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function handleReissue(): Promise<void> {
    if (disabledReason) {
      return;
    }

    setPending(true);
    setConfirming(false);
    setState({ status: 'idle' });

    try {
      const response = await fetch('/api/admin/downloads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ purchaseId }),
      });
      const body = (await response.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
        error?: string;
      } | null;

      if (!response.ok || !body?.ok) {
        setState({
          status: 'error',
          message: body?.error ?? 'Could not reset the buyer download.',
        });
        return;
      }

      setState({
        status: 'success',
        message:
          body.message ??
          'Done. Ask the buyer to unlock the ebook again from their order page or library.',
      });
    } catch {
      setState({
        status: 'error',
        message: 'Network error. Please try again.',
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-3">
      {disabledReason && (
        <p className="text-sm text-muted-foreground">{disabledReason}</p>
      )}

      {!confirming && (
        <Button
          type="button"
          onClick={() => setConfirming(true)}
          disabled={pending || Boolean(disabledReason)}
        >
          {pending ? (
            <Loader2 aria-hidden="true" className="animate-spin" />
          ) : (
            <RotateCcw aria-hidden="true" />
          )}
          {pending ? 'Resetting...' : 'Reset buyer download'}
        </Button>
      )}

      {confirming && (
        <Alert>
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Reset this buyer download?</AlertTitle>
          <AlertDescription>
            The previous download will be cancelled immediately. The buyer
            can then unlock the ebook again from their order page or
            library. No download link is created or shown. This action is
            recorded in the audit log.
          </AlertDescription>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="destructive"
              onClick={handleReissue}
              disabled={pending}
            >
              {pending ? (
                <Loader2 aria-hidden="true" className="animate-spin" />
              ) : (
                <RotateCcw aria-hidden="true" />
              )}
              {pending ? 'Resetting...' : 'Yes, reset download'}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirming(false)}
              disabled={pending}
            >
              Cancel
            </Button>
          </div>
        </Alert>
      )}

      {state.status === 'error' && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Could not reset</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}

      {state.status === 'success' && (
        <Alert>
          <CheckCircle2 aria-hidden="true" />
          <AlertTitle>Download reset</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}
