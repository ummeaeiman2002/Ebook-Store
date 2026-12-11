'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertCircle, CheckCircle2, FileSearch, Loader2 } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type CheckedOrder = {
  orderId: string;
  orderNumber: string;
  status: string;
  ebookTitle: string;
  buyerEmail: string;
  buyerMobile: string;
  purchaseDate: string;
  downloads: Array<{
    downloadedAt: string | null;
    ip: string | null;
    userAgent: string | null;
  }>;
};

type Identity = {
  orderNumbers: string[];
  emails: string[];
  mobiles: string[];
  foundInMetadata: boolean;
  foundInPageText: boolean;
  pageCount: number;
};

type CheckResult =
  | { status: 'matched'; identity: Identity; order: CheckedOrder; matchedBy: string }
  | { status: 'no-identity'; identity: Identity }
  | { status: 'no-match'; identity: Identity };

type FormState =
  | { status: 'idle' }
  | { status: 'error'; message: string }
  | { status: 'done'; result: CheckResult };

function formatDateTime(value: string | null): string {
  if (!value) {
    return '—';
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString();
}

function IdentitySummary({ identity }: { identity: Identity }) {
  const sources = [
    identity.foundInMetadata ? 'hidden PDF metadata' : null,
    identity.foundInPageText ? 'page text (license page / watermark)' : null,
  ].filter(Boolean);

  return (
    <div className="space-y-1 text-sm">
      {identity.orderNumbers.length > 0 && (
        <p>
          <span className="font-medium">Order number found:</span>{' '}
          {identity.orderNumbers.join(', ')}
        </p>
      )}
      {identity.emails.length > 0 && (
        <p>
          <span className="font-medium">Email found:</span>{' '}
          {identity.emails.join(', ')}
        </p>
      )}
      {identity.mobiles.length > 0 && (
        <p>
          <span className="font-medium">Mobile found:</span>{' '}
          {identity.mobiles.join(', ')}
        </p>
      )}
      {sources.length > 0 && (
        <p className="text-muted-foreground">Found in: {sources.join(' and ')}</p>
      )}
    </div>
  );
}

export function CheckPdfForm() {
  const [state, setState] = useState<FormState>({ status: 'idle' });
  const [pending, setPending] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = form.elements.namedItem('pdf') as HTMLInputElement | null;
    const file = input?.files?.[0];

    if (!file) {
      setState({ status: 'error', message: 'Choose a PDF file first.' });
      return;
    }

    setPending(true);
    setState({ status: 'idle' });

    try {
      const formData = new FormData();
      formData.set('pdf', file);

      const response = await fetch('/api/admin/check-pdf', {
        method: 'POST',
        cache: 'no-store',
        body: formData,
      });
      const body = (await response.json().catch(() => null)) as {
        result?: CheckResult;
        error?: string;
      } | null;

      if (!response.ok || !body?.result) {
        setState({
          status: 'error',
          message: body?.error ?? 'The check could not be completed.',
        });
        return;
      }

      setState({ status: 'done', result: body.result });
    } catch {
      setState({
        status: 'error',
        message: 'The check could not be completed. Please try again.',
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Check a PDF</CardTitle>
          <CardDescription>
            Upload a suspect PDF to find which order it came from. The file is
            read in memory only and is not stored.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="pdf">PDF file</Label>
              <Input
                id="pdf"
                name="pdf"
                type="file"
                accept="application/pdf,.pdf"
                onChange={(event) =>
                  setFileName(event.currentTarget.files?.[0]?.name ?? null)
                }
              />
              {fileName && (
                <p className="text-xs text-muted-foreground">{fileName}</p>
              )}
            </div>
            <Button type="submit" disabled={pending}>
              {pending ? (
                <Loader2 className="animate-spin" aria-hidden />
              ) : (
                <FileSearch aria-hidden />
              )}
              Check PDF
            </Button>
          </form>
        </CardContent>
      </Card>

      {state.status === 'error' && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden />
          <AlertTitle>Check failed</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}

      {state.status === 'done' && state.result.status === 'no-identity' && (
        <Alert>
          <AlertCircle aria-hidden />
          <AlertTitle>No identity found in this PDF</AlertTitle>
          <AlertDescription>
            This file carries no store order number or buyer email in its
            metadata or page text. It is probably not a personalized copy
            from this store, or its identity marks were fully removed.
          </AlertDescription>
        </Alert>
      )}

      {state.status === 'done' && state.result.status === 'no-match' && (
        <Card>
          <CardHeader>
            <CardTitle>Identity found, but no matching order</CardTitle>
            <CardDescription>
              The PDF carries store identity marks, but they do not match any
              order in this store.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <IdentitySummary identity={state.result.identity} />
          </CardContent>
        </Card>
      )}

      {state.status === 'done' && state.result.status === 'matched' && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckCircle2 aria-hidden />
              This PDF came from order {state.result.order.orderNumber}
            </CardTitle>
            <CardDescription>
              Matched by{' '}
              {state.result.matchedBy === 'order-number'
                ? 'order number'
                : 'buyer email'}
              .
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <IdentitySummary identity={state.result.identity} />
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="font-medium">Ebook</dt>
                <dd>{state.result.order.ebookTitle}</dd>
              </div>
              <div>
                <dt className="font-medium">Order status</dt>
                <dd>{state.result.order.status}</dd>
              </div>
              <div>
                <dt className="font-medium">Buyer email</dt>
                <dd>{state.result.order.buyerEmail}</dd>
              </div>
              <div>
                <dt className="font-medium">Buyer mobile</dt>
                <dd>{state.result.order.buyerMobile}</dd>
              </div>
              <div>
                <dt className="font-medium">Purchase date</dt>
                <dd>{formatDateTime(state.result.order.purchaseDate)}</dd>
              </div>
            </dl>

            <div className="space-y-2">
              <h3 className="text-sm font-medium">Download history</h3>
              {state.result.order.downloads.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No completed downloads recorded for this order yet.
                </p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {state.result.order.downloads.map((download, index) => (
                    <li key={index}>
                      {formatDateTime(download.downloadedAt)} · IP{' '}
                      {download.ip ?? 'unknown'}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <Button render={<Link href={`/admin/orders/${state.result.order.orderId}`} />}>
              Open order
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
