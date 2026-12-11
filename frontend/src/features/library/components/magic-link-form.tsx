'use client';

import { useActionState } from 'react';
import { MailCheck } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  requestMagicLinkAction,
  type MagicLinkState,
} from '@/backend/actions/library';

const initialState: MagicLinkState = { status: 'idle' };

export function MagicLinkForm() {
  const [state, formAction, pending] = useActionState(
    requestMagicLinkAction,
    initialState,
  );

  if (state.status === 'sent') {
    return (
      <div className="space-y-4">
        <Alert>
          <MailCheck aria-hidden="true" />
          <AlertTitle>Check your email</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
        <p className="text-xs text-muted-foreground">
          The link signs you in without a password. If it does not arrive
          within a few minutes, request a new one below.
        </p>
        <form action={formAction} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="library-email">Email</Label>
            <Input
              id="library-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              placeholder="you@example.com"
            />
          </div>
          <Button type="submit" variant="secondary" className="w-full" disabled={pending}>
            {pending ? 'Sending...' : 'Send a new link'}
          </Button>
        </form>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      {state.status === 'error' && (
        <Alert variant="destructive">
          <AlertTitle>Could not send the link</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-2">
        <Label htmlFor="library-email">Email</Label>
        <Input
          id="library-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
          placeholder="you@example.com"
        />
        <p className="text-xs text-muted-foreground">
          Use the email address you used at checkout. We will email you a
          sign-in link — no password needed.
        </p>
      </div>

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? 'Sending...' : 'Email me a sign-in link'}
      </Button>
    </form>
  );
}
