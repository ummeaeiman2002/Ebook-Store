import type { Metadata } from 'next';
import { Percent } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  deleteDiscountCodeAction,
  toggleDiscountCodeAction,
} from '@/backend/discounts/actions';
import {
  isDiscountExpired,
  listDiscountCodes,
} from '@/backend/discounts/service';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';
import { DiscountCodeForm } from '@/features/discounts/components/discount-code-form';
import { formatDate } from '@/features/ebooks/format';

export const metadata: Metadata = {
  title: 'Discount codes',
};

export default async function AdminDiscountsPage() {
  const supabase = createSupabaseServiceRoleClient();

  const [codesResult, ebookResult] = supabase
    ? await Promise.all([
        listDiscountCodes(supabase),
        supabase
          .from('ebooks')
          .select('id,title')
          .order('title', { ascending: true }),
      ])
    : [{ status: 'error' as const }, { data: [], error: null }];
  const codes = codesResult.status === 'ok' ? codesResult.codes : [];
  const loadFailed =
    codesResult.status === 'error' || Boolean(ebookResult.error);

  const ebooks = (ebookResult.data ?? []) as { id: string; title: string }[];
  const ebookTitle = new Map(ebooks.map((ebook) => [ebook.id, ebook.title]));

  return (
    <main className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Discount codes</h1>
        <p className="text-sm text-muted-foreground">
          Create percent-off codes for offers. Buyers enter the code at
          checkout; a use is counted only when the order is paid.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Percent aria-hidden="true" className="size-5" />
            New discount code
          </CardTitle>
          <CardDescription>
            Example: code EID20 with 20 percent off.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DiscountCodeForm ebooks={ebooks} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Your codes</CardTitle>
          <CardDescription>
            {loadFailed
              ? 'Could not load discount codes. This is a database error, not an empty list — please refresh, and check the server logs if it continues.'
              : codes.length === 0
                ? 'No discount codes yet.'
                : `${codes.length} code${codes.length === 1 ? '' : 's'}`}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {codes.map((code) => {
            const expired = isDiscountExpired(code);
            const exhausted =
              code.max_uses !== null && code.uses_count >= code.max_uses;

            return (
              <div
                key={code.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3"
              >
                <div className="space-y-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {code.code}
                    <Badge variant="secondary">{code.percent_off}% off</Badge>
                    {code.active && !expired && !exhausted ? (
                      <Badge>Active</Badge>
                    ) : (
                      <Badge variant="outline">
                        {expired ? 'Expired' : exhausted ? 'Used up' : 'Inactive'}
                      </Badge>
                    )}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {code.ebook_id
                      ? `Only for ${ebookTitle.get(code.ebook_id) ?? 'one ebook'}`
                      : 'All ebooks'}
                    {' · '}Uses: {code.uses_count}
                    {code.max_uses !== null ? ` of ${code.max_uses}` : ''}
                    {code.expires_at
                      ? ` · Expires ${formatDate(code.expires_at)}`
                      : ''}
                  </p>
                </div>
                <div className="flex gap-2">
                  <form action={toggleDiscountCodeAction}>
                    <input type="hidden" name="id" value={code.id} />
                    <input
                      type="hidden"
                      name="active"
                      value={code.active ? 'false' : 'true'}
                    />
                    <Button type="submit" variant="secondary" size="sm">
                      {code.active ? 'Deactivate' : 'Activate'}
                    </Button>
                  </form>
                  <form action={deleteDiscountCodeAction}>
                    <input type="hidden" name="id" value={code.id} />
                    <Button type="submit" variant="ghost" size="sm">
                      Delete
                    </Button>
                  </form>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>
    </main>
  );
}
