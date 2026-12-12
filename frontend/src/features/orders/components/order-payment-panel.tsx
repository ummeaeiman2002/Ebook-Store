'use client';

import { useActionState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Wallet } from 'lucide-react';

import {
  submitManualPaymentAction,
  type ManualPaymentFormState,
} from '@/backend/actions/manual-payment';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { formatStorePrice } from '@/features/ebooks/format';
import { CopyValueButton } from './copy-value-button';
import type { PublicManualPayment } from '@/backend/orders/queries';
import type { ManualPaymentConfig, StoreCurrency } from '@/types/domain';

const initialState: ManualPaymentFormState = { status: 'idle' };

type OrderPaymentPanelProps = {
  orderNumber: string;
  currency: StoreCurrency;
  /** Amount in the stored unit for the currency: PKR rupees or USD cents. */
  amount: number;
  config: ManualPaymentConfig | null;
  submission: PublicManualPayment | null;
};

function formatSubmittedAt(value: string): string {
  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export function OrderPaymentPanel({
  orderNumber,
  currency,
  amount,
  config,
  submission,
}: OrderPaymentPanelProps) {
  const [state, formAction, pending] = useActionState(
    submitManualPaymentAction,
    initialState,
  );

  const amountLabel = formatStorePrice(currency, amount);

  if (!config) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-muted-foreground">Amount due</span>
          <span className="text-lg font-semibold">{amountLabel}</span>
        </div>
        <p className="text-sm text-muted-foreground">
          Online payment is temporarily unavailable. Please try again later.
        </p>
      </div>
    );
  }

  if (state.status === 'success') {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-muted-foreground">Amount due</span>
          <span className="text-lg font-semibold">{amountLabel}</span>
        </div>
        <Alert>
          <CheckCircle2 aria-hidden="true" />
          <AlertTitle>Payment Under Review</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
        <p className="text-xs text-muted-foreground">
          Refresh this page after a few minutes to see the updated status. You
          can contact the store owner if verification takes longer than expected.
        </p>
      </div>
    );
  }

  if (submission?.status === 'pending_review') {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-muted-foreground">Amount due</span>
          <span className="text-lg font-semibold">{amountLabel}</span>
        </div>
        <Alert>
          <Clock aria-hidden="true" />
          <AlertTitle>Payment Under Review</AlertTitle>
          <AlertDescription>
            We are checking your payment. This usually takes a few hours.
            We will unlock your ebook after checking your payment screenshot.
            Reference <span className="font-mono">{submission.reference}</span>{' '}
            submitted {formatSubmittedAt(submission.submittedAt)}. Refresh
            this page to check the status.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-muted-foreground">Amount due</span>
        <span className="text-lg font-semibold">{amountLabel}</span>
      </div>

      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>
          Send exactly{' '}
          <span className="font-semibold text-foreground">{amountLabel}</span>{' '}
          using the details below.
          {currency === 'USD'
            ? ' Bank fees are paid by the sender, so please send the full amount.'
            : ''}
        </li>
        <li>Take a screenshot of your payment.</li>
        <li>Upload the screenshot in the form below and press the button.</li>
        <li>
          We check your payment, usually within a few hours, then your
          ebook unlocks on this page.
        </li>
      </ol>

      <div className="space-y-3">
        <p className="text-sm font-medium">Pay using any method below</p>
        <ul className="space-y-2">
          {config.methods.map((method) => (
            <li
              key={method.id}
              className="rounded-lg border border-border p-3 text-sm"
            >
              <div className="flex items-center gap-2">
                <Wallet className="size-4 text-muted-foreground" aria-hidden="true" />
                <span className="font-medium">{method.label}</span>
              </div>
              <dl className="mt-2 space-y-1 text-xs text-muted-foreground">
                {method.bankName && (
                  <div className="flex justify-between gap-3">
                    <dt>Bank</dt>
                    <dd className="text-right">{method.bankName}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <dt>Account title</dt>
                  <dd className="text-right">{method.accountName}</dd>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <dt>Account number</dt>
                  <dd className="flex min-w-0 flex-1 items-center justify-end gap-2">
                    <span className="min-w-0 text-right font-mono break-all">
                      {method.accountNumber}
                    </span>
                    <CopyValueButton
                      value={method.accountNumber}
                      label="account number"
                    />
                  </dd>
                </div>
                {method.iban && (
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <dt>IBAN</dt>
                    <dd className="flex min-w-0 flex-1 items-center justify-end gap-2">
                      <span className="min-w-0 text-right font-mono break-all">
                        {method.iban}
                      </span>
                      <CopyValueButton value={method.iban} label="IBAN" />
                    </dd>
                  </div>
                )}
                {method.swift && (
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <dt>SWIFT</dt>
                    <dd className="flex min-w-0 flex-1 items-center justify-end gap-2">
                      <span className="min-w-0 text-right font-mono break-all">
                        {method.swift}
                      </span>
                      <CopyValueButton value={method.swift} label="SWIFT code" />
                    </dd>
                  </div>
                )}
              </dl>
            </li>
          ))}
        </ul>
      </div>

      {config.instructions && (
        <p className="whitespace-pre-line text-sm text-muted-foreground">
          {config.instructions}
        </p>
      )}

      <p className="text-sm text-muted-foreground">
        Send exactly{' '}
        <span className="font-semibold text-foreground">{amountLabel}</span>.
        After paying, enter the transaction ID from your bank or wallet
        receipt below. The transaction ID is the number your payment app
        gives you; it is not your order number.
      </p>

      {submission?.status === 'rejected' && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Previous proof was rejected</AlertTitle>
          <AlertDescription>
            {submission.rejectionReason ??
              'The store owner could not verify your payment.'}{' '}
            Check your transaction details and submit again.
          </AlertDescription>
        </Alert>
      )}

      {state.status === 'error' && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Could not submit payment proof</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}

      <form action={formAction} className="space-y-4">
        <input type="hidden" name="orderNumber" value={orderNumber} />

        <div className="space-y-2">
          <Label htmlFor="buyerEmail">Your checkout email</Label>
          <Input
            id="buyerEmail"
            name="buyerEmail"
            type="email"
            required
            maxLength={254}
            placeholder="you@example.com"
            aria-invalid={Boolean(
              state.status === 'field-error' && state.fieldErrors.buyerEmail,
            )}
            aria-describedby="buyerEmail-description"
          />
          {state.status === 'field-error' && state.fieldErrors.buyerEmail ? (
            <p id="buyerEmail-description" className="text-xs text-destructive">
              {state.fieldErrors.buyerEmail}
            </p>
          ) : (
            <p id="buyerEmail-description" className="text-xs text-muted-foreground">
              Enter the email address you used at checkout. This confirms the
              order is yours.
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="paymentMethod">Payment method</Label>
          <Select
            id="paymentMethod"
            name="paymentMethod"
            defaultValue={config.methods[0]?.id}
            aria-invalid={Boolean(
              state.status === 'field-error' &&
                state.fieldErrors.paymentMethod,
            )}
            aria-describedby={
              state.status === 'field-error' && state.fieldErrors.paymentMethod
                ? 'paymentMethod-description'
                : undefined
            }
          >
            {config.methods.map((method) => (
              <option key={method.id} value={method.id}>
                {method.label}
              </option>
            ))}
          </Select>
          {state.status === 'field-error' && state.fieldErrors.paymentMethod && (
            <p id="paymentMethod-description" className="text-xs text-destructive">
              {state.fieldErrors.paymentMethod}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="reference">Transaction ID / reference</Label>
          <Input
            id="reference"
            name="reference"
            required
            maxLength={200}
            placeholder="e.g. 1234567890"
            aria-invalid={Boolean(
              state.status === 'field-error' && state.fieldErrors.reference,
            )}
            aria-describedby="reference-description"
          />
          {state.status === 'field-error' && state.fieldErrors.reference ? (
            <p id="reference-description" className="text-xs text-destructive">
              {state.fieldErrors.reference}
            </p>
          ) : (
            <p id="reference-description" className="text-xs text-muted-foreground">
              Copy the transaction ID from your bank or wallet receipt.
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="statedAmount">
            Amount you sent ({currency === 'USD' ? 'USD' : 'PKR'})
          </Label>
          <Input
            id="statedAmount"
            name={currency === 'USD' ? 'statedAmountUsd' : 'statedAmountPkr'}
            type="number"
            inputMode={currency === 'USD' ? 'decimal' : 'numeric'}
            step={currency === 'USD' ? '0.01' : undefined}
            min={currency === 'USD' ? '0.01' : 1}
            required
            placeholder={
              currency === 'USD' ? (amount / 100).toFixed(2) : String(amount)
            }
            aria-invalid={Boolean(
              state.status === 'field-error' &&
                (state.fieldErrors.statedAmountPkr ||
                  state.fieldErrors.statedAmountUsd),
            )}
            aria-describedby="statedAmount-description"
          />
          {state.status === 'field-error' &&
          (state.fieldErrors.statedAmountPkr ||
            state.fieldErrors.statedAmountUsd) ? (
            <p id="statedAmount-description" className="text-xs text-destructive">
              {state.fieldErrors.statedAmountPkr ??
                state.fieldErrors.statedAmountUsd}
            </p>
          ) : (
            <p id="statedAmount-description" className="text-xs text-muted-foreground">
              Enter the exact amount you sent
              {currency === 'USD' ? ', in dollars.' : ', in rupees.'}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="screenshot">Payment screenshot</Label>
          <Input
            id="screenshot"
            name="screenshot"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            required
            aria-invalid={Boolean(
              state.status === 'field-error' && state.fieldErrors.screenshot,
            )}
            aria-describedby="screenshot-description"
          />
          {state.status === 'field-error' && state.fieldErrors.screenshot ? (
            <p id="screenshot-description" className="text-xs text-destructive">
              {state.fieldErrors.screenshot}
            </p>
          ) : (
            <p id="screenshot-description" className="text-xs text-muted-foreground">
              After sending the payment from your bank or wallet app, upload
              the payment screenshot here. JPG, PNG, or WebP, up to 5 MB.
              Only the store owner can see it.
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="note">Note (optional)</Label>
          <Textarea
            id="note"
            name="note"
            maxLength={1000}
            placeholder="Anything the store owner should know about this payment."
            aria-invalid={Boolean(
              state.status === 'field-error' && state.fieldErrors.note,
            )}
            aria-describedby={
              state.status === 'field-error' && state.fieldErrors.note
                ? 'note-description'
                : undefined
            }
          />
          {state.status === 'field-error' && state.fieldErrors.note && (
            <p id="note-description" className="text-xs text-destructive">{state.fieldErrors.note}</p>
          )}
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          <Wallet aria-hidden="true" />
          {pending ? 'Submitting proof...' : 'I have paid — submit proof'}
        </Button>

        <p className="text-xs text-muted-foreground">
          Your order is not marked paid automatically. The store owner checks
          your screenshot and transaction, then approves it before your
          personalized download is unlocked.
        </p>
      </form>

      {config.whatsapp && (
        <p className="text-xs text-muted-foreground">
          Need help? Contact the store on WhatsApp: {config.whatsapp}
        </p>
      )}
    </div>
  );
}
