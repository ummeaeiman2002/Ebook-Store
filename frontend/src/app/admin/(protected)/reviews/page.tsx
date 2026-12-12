import type { Metadata } from 'next';
import Link from 'next/link';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { moderateReviewAction } from '@/backend/reviews/actions';
import { listAdminReviews } from '@/backend/reviews/service';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';
import { RatingStars } from '@/features/reviews/components/rating-stars';
import { formatDate } from '@/features/ebooks/format';
import type { ReviewStatus } from '@/types/domain';

export const metadata: Metadata = {
  title: 'Reviews',
};

type AdminReviewsPageProps = {
  searchParams: Promise<{ status?: string }>;
};

const statusFilters: { value: ReviewStatus | 'all'; label: string }[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'hidden', label: 'Hidden' },
  { value: 'all', label: 'All' },
];

function parseStatus(value: string | undefined): ReviewStatus | undefined {
  return value === 'pending' || value === 'approved' || value === 'hidden'
    ? value
    : value === 'all'
      ? undefined
      : 'pending';
}

export default async function AdminReviewsPage({
  searchParams,
}: AdminReviewsPageProps) {
  const params = await searchParams;
  const activeStatus = parseStatus(params.status);
  const supabase = createSupabaseServiceRoleClient();
  const reviewsResult = supabase
    ? await listAdminReviews(supabase, activeStatus)
    : { status: 'error' as const };
  const reviews = reviewsResult.status === 'ok' ? reviewsResult.reviews : [];

  return (
    <main className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Reviews</h1>
        <p className="text-sm text-muted-foreground">
          Only verified buyers can review. New reviews wait here until you
          approve them.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {statusFilters.map((filter) => {
          const isActive =
            (filter.value === 'all' && activeStatus === undefined) ||
            filter.value === activeStatus;
          return (
            <Button
              key={filter.value}
              variant={isActive ? 'default' : 'secondary'}
              size="sm"
              render={<Link href={`/admin/reviews?status=${filter.value}`} />}
            >
              {filter.label}
            </Button>
          );
        })}
      </div>

      {reviewsResult.status === 'error' ? (
        <Card>
          <CardHeader>
            <CardTitle>Could not load reviews</CardTitle>
            <CardDescription>
              This is a database error, not an empty list. Please refresh,
              and check the server logs if it continues.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : reviews.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No reviews here</CardTitle>
            <CardDescription>
              {activeStatus === 'pending'
                ? 'No reviews are waiting for approval.'
                : 'Nothing to show for this filter.'}
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="space-y-3">
          {reviews.map((review) => (
            <Card key={review.id}>
              <CardContent className="space-y-3 pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <RatingStars rating={review.rating} />
                  <span className="font-medium">{review.display_name}</span>
                  <Badge
                    variant={review.status === 'approved' ? 'default' : 'outline'}
                  >
                    {review.status}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    {formatDate(review.created_at)}
                  </span>
                </div>
                {review.body ? (
                  <p className="text-sm leading-6">{review.body}</p>
                ) : (
                  <p className="text-sm text-muted-foreground">(No text)</p>
                )}
                <p className="text-xs text-muted-foreground">
                  {review.ebook_title ?? 'Ebook'}
                  {review.order_number ? ` · Order ${review.order_number}` : ''}
                  {review.buyer_email ? ` · ${review.buyer_email}` : ''}
                </p>
                <div className="flex gap-2">
                  {review.status !== 'approved' && (
                    <form action={moderateReviewAction}>
                      <input type="hidden" name="id" value={review.id} />
                      <input type="hidden" name="status" value="approved" />
                      <Button type="submit" size="sm">
                        Approve
                      </Button>
                    </form>
                  )}
                  {review.status !== 'hidden' && (
                    <form action={moderateReviewAction}>
                      <input type="hidden" name="id" value={review.id} />
                      <input type="hidden" name="status" value="hidden" />
                      <Button type="submit" variant="secondary" size="sm">
                        Hide
                      </Button>
                    </form>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </main>
  );
}
