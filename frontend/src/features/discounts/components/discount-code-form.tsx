'use client';

import { useActionState } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import {
  createDiscountCodeAction,
  type DiscountFormState,
} from '@/backend/discounts/actions';

const initialState: DiscountFormState = { status: 'idle' };

type DiscountCodeFormProps = {
  ebooks: { id: string; title: string }[];
};

export function DiscountCodeForm({ ebooks }: DiscountCodeFormProps) {
  const [state, formAction, pending] = useActionState(
    createDiscountCodeAction,
    initialState,
  );

  return (
    <form action={formAction} className="space-y-4">
      {state.status === 'error' && (
        <Alert variant="destructive">
          <AlertTitle>Could not create code</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
      {state.status === 'success' && (
        <Alert>
          <AlertTitle>Done</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="code">Code</Label>
          <Input
            id="code"
            name="code"
            required
            maxLength={32}
            placeholder="e.g. EID20"
            autoComplete="off"
          />
          <p className="text-xs text-muted-foreground">
            Buyers type this at checkout. Letters, numbers, dashes.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="percentOff">Percent off</Label>
          <Input
            id="percentOff"
            name="percentOff"
            type="number"
            required
            min={1}
            max={90}
            placeholder="20"
          />
          <p className="text-xs text-muted-foreground">Between 1 and 90.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="ebookId">Applies to</Label>
          <Select id="ebookId" name="ebookId" defaultValue="">
            <option value="">All ebooks</option>
            {ebooks.map((ebook) => (
              <option key={ebook.id} value={ebook.id}>
                {ebook.title}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="maxUses">Maximum uses (optional)</Label>
          <Input id="maxUses" name="maxUses" type="number" min={1} placeholder="e.g. 50" />
          <p className="text-xs text-muted-foreground">
            Counted when an order is paid. Leave empty for unlimited.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="expiresAt">Expiry date (optional)</Label>
          <Input id="expiresAt" name="expiresAt" type="datetime-local" />
        </div>
        <div className="flex items-end gap-2 pb-1">
          <input
            id="active"
            name="active"
            type="checkbox"
            defaultChecked
            className="size-4 accent-emerald-700"
          />
          <Label htmlFor="active">Active now</Label>
        </div>
      </div>

      <Button type="submit" disabled={pending}>
        {pending ? 'Creating...' : 'Create discount code'}
      </Button>
    </form>
  );
}
