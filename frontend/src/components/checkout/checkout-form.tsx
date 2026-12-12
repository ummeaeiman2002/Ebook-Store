'use client';

import { useActionState, useState, useTransition } from 'react';
import Link from 'next/link';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  createBundleOrderAction,
  createOrderAction,
  validateDiscountAction,
  type DiscountPreviewState,
  type OrderFormState,
} from '@/backend/actions/checkout';
import { formatStorePrice } from '@/features/ebooks/format';

const initialState: OrderFormState = { status: 'idle' };

type CheckoutFormProps = {
  ebookId?: string;
  /** Set for bundle checkout instead of ebookId. */
  bundleId?: string;
  isPreorder?: boolean;
};

export function CheckoutForm({
  ebookId,
  bundleId,
  isPreorder = false,
}: CheckoutFormProps) {
  const [state, formAction, pending] = useActionState(
    bundleId ? createBundleOrderAction : createOrderAction,
    initialState,
  );
  const [codeInput, setCodeInput] = useState('');
  const [discount, setDiscount] = useState<DiscountPreviewState>({ status: 'idle' });
  const [checking, startChecking] = useTransition();

  function applyCode() {
    const formData = new FormData();
    if (bundleId) {
      formData.set('bundleId', bundleId);
    } else if (ebookId) {
      formData.set('ebookId', ebookId);
    }
    formData.set('discountCode', codeInput);
    startChecking(async () => {
      setDiscount(await validateDiscountAction({ status: 'idle' }, formData));
    });
  }

  function removeCode() {
    setDiscount({ status: 'idle' });
    setCodeInput('');
  }

  if (state.status === 'success') {
    return (
      <div className="space-y-4">
        <Alert>
          <AlertTitle>Order created</AlertTitle>
          <AlertDescription>
            Your order {state.orderNumber} has been created. Continue to your
            order page to see payment instructions and submit your transaction
            reference.
            {state.libraryLinkSent
              ? ' We have also emailed you a library sign-in link — open it anytime to find all your ebooks in one place.'
              : ''}
          </AlertDescription>
        </Alert>
        <Button render={<Link href={`/orders/${state.orderNumber}`} />}>
          Continue to payment
        </Button>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>Fill in your name, email and mobile number below.</li>
        <li>Press the big button to create your order.</li>
        <li>
          On the next page, pay using the bank or wallet details shown,
          then upload your payment screenshot.
        </li>
        <li>
          We check your payment, usually within a few hours, and your
          ebook unlocks.
        </li>
      </ol>
      {bundleId ? (
        <input type="hidden" name="bundleId" value={bundleId} />
      ) : (
        <input type="hidden" name="ebookId" value={ebookId ?? ''} />
      )}

      {state.status === 'error' && state.message && (
        <Alert variant="destructive">
          <AlertTitle>Could not create order</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-2">
        <Label htmlFor="name">Full name</Label>
        <Input
          id="name"
          name="name"
          autoComplete="name"
          required
          maxLength={200}
          aria-invalid={Boolean(
            state.status === 'field-error' && state.fieldErrors.name,
          )}
          aria-describedby={
            state.status === 'field-error' && state.fieldErrors.name
              ? 'name-error'
              : undefined
          }
        />
        {state.status === 'field-error' && state.fieldErrors.name && (
          <p id="name-error" className="text-xs text-destructive">
            {state.fieldErrors.name}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
          aria-invalid={Boolean(
            state.status === 'field-error' && state.fieldErrors.email,
          )}
          aria-describedby={
            state.status === 'field-error' && state.fieldErrors.email
              ? 'email-error'
              : undefined
          }
        />
        {state.status === 'field-error' && state.fieldErrors.email && (
          <p id="email-error" className="text-xs text-destructive">
            {state.fieldErrors.email}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="mobile">Mobile number</Label>
        <Input
          id="mobile"
          name="mobile"
          autoComplete="tel"
          required
          maxLength={20}
          placeholder="e.g. 03001234567"
          aria-invalid={Boolean(
            state.status === 'field-error' && state.fieldErrors.mobile,
          )}
          aria-describedby={
            state.status === 'field-error' && state.fieldErrors.mobile
              ? 'mobile-error'
              : 'mobile-hint'
          }
        />
        {state.status === 'field-error' && state.fieldErrors.mobile ? (
          <p id="mobile-error" className="text-xs text-destructive">
            {state.fieldErrors.mobile}
          </p>
        ) : (
          <p id="mobile-hint" className="text-xs text-muted-foreground">
            Include the country or local code, e.g. 03001234567.
          </p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="discountCode">Discount code (optional)</Label>
        {discount.status === 'applied' ? (
          <div className="space-y-2 rounded-md border border-border bg-muted/40 p-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <p className="font-medium">
                {discount.code} applied ({discount.percentOff}% off)
              </p>
              <Button type="button" variant="ghost" size="sm" onClick={removeCode}>
                Remove
              </Button>
            </div>
            <dl className="space-y-1 text-muted-foreground">
              <div className="flex justify-between">
                <dt>Price</dt>
                <dd>{formatStorePrice(discount.currency, discount.amountBefore)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Discount</dt>
                <dd>- {formatStorePrice(discount.currency, discount.discountAmount)}</dd>
              </div>
              <div className="flex justify-between font-medium text-foreground">
                <dt>Total to pay</dt>
                <dd>{formatStorePrice(discount.currency, discount.total)}</dd>
              </div>
            </dl>
          </div>
        ) : (
          <div className="flex gap-2">
            <Input
              id="discountCode"
              value={codeInput}
              onChange={(event) => setCodeInput(event.target.value)}
              placeholder="e.g. EID20"
              maxLength={32}
              autoComplete="off"
              aria-describedby={
                discount.status === 'error' ? 'discount-error' : undefined
              }
            />
            <Button
              type="button"
              variant="secondary"
              onClick={applyCode}
              disabled={checking || !codeInput.trim()}
            >
              {checking ? 'Checking...' : 'Apply'}
            </Button>
          </div>
        )}
        {discount.status === 'error' && (
          <p id="discount-error" className="text-xs text-destructive">
            {discount.message}
          </p>
        )}
        <input
          type="hidden"
          name="discountCode"
          value={discount.status === 'applied' ? discount.code : ''}
        />
      </div>

      <div className="flex items-start gap-2 rounded-md border border-border bg-muted/40 p-3">
        <input
          id="createLibraryAccount"
          name="createLibraryAccount"
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 accent-primary"
        />
        <div className="space-y-1">
          <Label
            htmlFor="createLibraryAccount"
            className="font-normal leading-snug"
          >
            Create my library account (email me a sign-in link)
          </Label>
          <p className="text-xs text-muted-foreground">
            Your library keeps all your ebooks in one place, so you can
            come back anytime to unlock them or get a fresh download
            link — no password needed. You can also keep using your
            order page as before.
          </p>
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        Your mobile number and email address will be printed as a watermark on every page of your personalized copy after purchase is confirmed.
      </p>

      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending
          ? 'Creating order...'
          : isPreorder
            ? 'Pre-Order Now'
            : 'Create order'}
      </Button>
    </form>
  );
}

