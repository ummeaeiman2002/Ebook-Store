import { Star } from 'lucide-react';

import { cn } from '@/lib/utils';

type RatingStarsProps = {
  rating: number;
  count?: number;
  className?: string;
};

/** Read-only star display for approved-review averages. */
export function RatingStars({ rating, count, className }: RatingStarsProps) {
  const rounded = Math.round(rating);

  return (
    <span
      className={cn('inline-flex items-center gap-1.5 text-sm', className)}
      aria-label={
        count !== undefined
          ? `Rated ${rating} out of 5 from ${count} review${count === 1 ? '' : 's'}`
          : `Rated ${rating} out of 5`
      }
    >
      <span className="inline-flex" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((star) => (
          <Star
            key={star}
            className={cn(
              'size-4',
              star <= rounded
                ? 'fill-amber-500 text-amber-500'
                : 'text-muted-foreground/40',
            )}
          />
        ))}
      </span>
      <span className="font-medium">{rating.toFixed(1)}</span>
      {count !== undefined ? (
        <span className="text-muted-foreground">
          ({count} review{count === 1 ? '' : 's'})
        </span>
      ) : null}
    </span>
  );
}
