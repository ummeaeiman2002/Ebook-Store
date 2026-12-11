'use client';

import { useActionState } from 'react';
import Link from 'next/link';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { createOrderAction, type OrderFormState } from '@/backend/actions/checkout';

const initialState: OrderFormState = { status: 'idle' };

type CheckoutFormProps = {
  ebookId: string;
  isPreorder?: boolean;
};

export function CheckoutForm({ ebookId, isPreorder = false }: CheckoutFormProps) {
  const [state, formAction, pending] = useActionState(createOrderAction, initialState);

  if (state.status === 'success') {
    return (
      <div className="space-y-4">
        <Alert>
          <AlertTitle>Order created</AlertTitle>
          <AlertDescription>
            Your order {state.orderNumber} has been created. Continue to your
            order page to see payment instructions and submit your transaction
            reference.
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
      <input type="hidden" name="ebookId" value={ebookId} />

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

      <p className="text-xs text-muted-foreground">
        Your mobile number and email address will be printed as a watermark on every page of your personalized copy after purchase is confirmed.
      </p>

      <Button type="submit" className="w-full" disabled={pending}>
        {pending
          ? 'Creating order...'
          : isPreorder
            ? 'Pre-Order Now'
            : 'Create order'}
      </Button>
    </form>
  );
}

