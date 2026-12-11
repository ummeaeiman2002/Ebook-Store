'use client';

import { useActionState, useState } from 'react';
import { Star } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  submitReviewAction,
  type ReviewFormState,
} from '@/backend/reviews/actions';

const initialState: ReviewFormState = { status: 'idle' };

type ReviewFormProps = {
  ebookId: string;
  ebookSlug: string;
};

export function ReviewForm({ ebookId, ebookSlug }: ReviewFormProps) {
  const [state, formAction, pending] = useActionState(
    submitReviewAction,
    initialState,
  );
  const [rating, setRating] = useState(5);

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="ebookId" value={ebookId} />
      <input type="hidden" name="ebookSlug" value={ebookSlug} />
      <input type="hidden" name="rating" value={rating} />

      {state.status === 'error' && (
        <Alert variant="destructive">
          <AlertTitle>Could not save review</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
      {state.status === 'success' && (
        <Alert>
          <AlertTitle>Review sent</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-2">
        <Label>Your rating</Label>
        <div className="flex gap-1" role="radiogroup" aria-label="Star rating">
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              type="button"
              role="radio"
              aria-checked={rating === star}
              aria-label={`${star} star${star === 1 ? '' : 's'}`}
              onClick={() => setRating(star)}
              className="rounded p-0.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <Star
                className={cn(
                  'size-7',
                  star <= rating
                    ? 'fill-amber-500 text-amber-500'
                    : 'text-muted-foreground/40',
                )}
              />
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="review-order">Order number</Label>
          <Input
            id="review-order"
            name="orderNumber"
            required
            maxLength={32}
            placeholder="e.g. ES-XXXX"
            autoComplete="off"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="review-email">Checkout email</Label>
          <Input
            id="review-email"
            name="buyerEmail"
            type="email"
            required
            maxLength={254}
            autoComplete="email"
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="review-name">Display name (optional)</Label>
        <Input
          id="review-name"
          name="displayName"
          maxLength={80}
          placeholder="Shown with your review"
          autoComplete="name"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="review-body">Your review</Label>
        <Textarea
          id="review-body"
          name="body"
          maxLength={500}
          rows={4}
          placeholder="What did you think of this ebook?"
        />
        <p className="text-xs text-muted-foreground">
          Only buyers with a confirmed payment can review. Your review
          appears after the store owner approves it.
        </p>
      </div>

      <Button type="submit" disabled={pending}>
        {pending ? 'Sending...' : 'Send review'}
      </Button>
    </form>
  );
}
