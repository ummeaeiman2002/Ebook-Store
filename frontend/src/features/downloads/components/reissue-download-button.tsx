'use client';

import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Link2,
  Loader2,
} from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type ReissueState =
  | { status: 'idle' }
  | { status: 'error'; message: string }
  | { status: 'success'; url: string; expiresAt: string };

type ReissueDownloadButtonProps = {
  purchaseId: string;
  disabledReason?: string;
};

export function ReissueDownloadButton({
  purchaseId,
  disabledReason,
}: ReissueDownloadButtonProps) {
  const [state, setState] = useState<ReissueState>({ status: 'idle' });
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);

  async function handleReissue(): Promise<void> {
    if (disabledReason) {
      return;
    }

    setPending(true);
    setConfirming(false);
    setState({ status: 'idle' });
    setCopied(false);

    try {
      const response = await fetch('/api/admin/downloads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ purchaseId }),
      });
      const body = (await response.json().catch(() => null)) as {
        url?: string;
        expiresAt?: string;
        error?: string;
      } | null;

      if (!response.ok || !body?.url || !body.expiresAt) {
        setState({
          status: 'error',
          message: body?.error ?? 'Could not issue a download link.',
        });
        return;
      }

      setState({
        status: 'success',
        url: body.url,
        expiresAt: body.expiresAt,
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

  async function handleCopy(): Promise<void> {
    if (state.status !== 'success') {
      return;
    }

    try {
      await navigator.clipboard.writeText(state.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setState({
        status: 'error',
        message: 'Could not copy the link. Select and copy it manually.',
      });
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
            <Link2 aria-hidden="true" />
          )}
          {pending ? 'Issuing link...' : 'Reissue 10-minute link'}
        </Button>
      )}

      {confirming && (
        <Alert>
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Reissue this download link?</AlertTitle>
          <AlertDescription>
            The previous link will be revoked immediately and a new link valid
            for 10 minutes will be created. This action is recorded in the
            audit log.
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
                <Link2 aria-hidden="true" />
              )}
              {pending ? 'Issuing link...' : 'Confirm reissue'}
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

      <div aria-live="polite" className="space-y-3">
        {state.status === 'error' && (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" />
            <AlertTitle>Could not issue link</AlertTitle>
            <AlertDescription>{state.message}</AlertDescription>
          </Alert>
        )}

        {state.status === 'success' && (
          <>
            <Alert>
              <CheckCircle2 aria-hidden="true" />
              <AlertTitle>New download link issued</AlertTitle>
              <AlertDescription>
                Expires on {new Date(state.expiresAt).toLocaleString()}. The
                previous link was revoked.
              </AlertDescription>
            </Alert>
            <div className="space-y-1.5">
              <Label htmlFor={`download-url-${purchaseId}`}>
                Download URL
              </Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id={`download-url-${purchaseId}`}
                  readOnly
                  value={state.url}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleCopy}
                  className="shrink-0"
                >
                  <Copy aria-hidden="true" />
                  {copied ? 'Copied' : 'Copy'}
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
