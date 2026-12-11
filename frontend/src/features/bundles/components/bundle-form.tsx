'use client';

import type { ChangeEvent } from 'react';
import { useActionState, useMemo, useState } from 'react';
import Link from 'next/link';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  saveBundleAction,
  type BundleFormState,
} from '@/backend/bundles/actions';
import { slugify } from '@/backend/ebooks/validation';
import { UploadField } from '@/features/ebooks/components/admin/upload-field';
import { formatStorePrice } from '@/features/ebooks/format';
import { computeBundleSavings } from '../price';
import type { AdminBundle, BundleEbookOption } from '@/backend/bundles/service';

const initialState: BundleFormState = { status: 'idle' };

type BundleFormProps = {
  bundle?: AdminBundle;
  ebooks: BundleEbookOption[];
};

export function BundleForm({ bundle, ebooks }: BundleFormProps) {
  const [state, formAction, pending] = useActionState(
    saveBundleAction,
    initialState,
  );
  const [name, setName] = useState(bundle?.name ?? '');
  const [slug, setSlug] = useState(bundle?.slug ?? '');
  const [slugEdited, setSlugEdited] = useState(Boolean(bundle));
  const [pricePkr, setPricePkr] = useState(
    bundle ? String(bundle.price_pkr) : '',
  );
  const [priceUsd, setPriceUsd] = useState(
    bundle?.price_usd_cents != null
      ? (bundle.price_usd_cents / 100).toFixed(2)
      : '',
  );
  const [coverPath, setCoverPath] = useState<string | null>(
    bundle?.cover_path ?? null,
  );
  const [selected, setSelected] = useState<Set<string>>(
    new Set(bundle?.ebookIds ?? []),
  );

  function handleNameChange(event: ChangeEvent<HTMLInputElement>): void {
    const value = event.target.value;
    setName(value);
    if (!slugEdited) {
      setSlug(slugify(value));
    }
  }

  function toggleEbook(ebookId: string, checked: boolean): void {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) {
        next.add(ebookId);
      } else {
        next.delete(ebookId);
      }
      return next;
    });
  }

  const selectedEbooks = useMemo(
    () => ebooks.filter((ebook) => selected.has(ebook.id)),
    [ebooks, selected],
  );

  const savings = useMemo(() => {
    const pkr = Number(pricePkr);
    const usd = priceUsd.trim() === '' ? null : Math.round(Number(priceUsd) * 100);
    return computeBundleSavings(
      {
        price_pkr: Number.isFinite(pkr) ? pkr : 0,
        price_usd_cents: usd !== null && Number.isFinite(usd) ? usd : null,
      },
      selectedEbooks,
    );
  }, [pricePkr, priceUsd, selectedEbooks]);

  return (
    <form action={formAction} className="space-y-6">
      {bundle ? <input type="hidden" name="bundleId" value={bundle.id} /> : null}
      <input type="hidden" name="cover_path" value={coverPath ?? ''} />

      {state.status === 'error' && (
        <Alert variant="destructive">
          <AlertTitle>Could not save bundle</AlertTitle>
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
          <Label htmlFor="name">Bundle name</Label>
          <Input
            id="name"
            name="name"
            required
            maxLength={200}
            value={name}
            onChange={handleNameChange}
            placeholder="e.g. Complete Romance Collection"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="slug">Slug</Label>
          <Input
            id="slug"
            name="slug"
            required
            maxLength={120}
            value={slug}
            onChange={(event) => {
              setSlugEdited(true);
              setSlug(event.target.value);
            }}
          />
          <p className="text-xs text-muted-foreground">
            /bundles/{slug || 'your-bundle'}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="description">Description</Label>
        <Textarea
          id="description"
          name="description"
          maxLength={5000}
          rows={4}
          defaultValue={bundle?.description ?? ''}
          placeholder="What is in this bundle, and why should readers buy it together?"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor="price_pkr">Bundle price (PKR)</Label>
          <Input
            id="price_pkr"
            name="price_pkr"
            type="number"
            required
            min={0}
            value={pricePkr}
            onChange={(event) => setPricePkr(event.target.value)}
            placeholder="e.g. 999"
          />
          <p className="text-xs text-muted-foreground">
            Must be lower than the total of the selected ebooks.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="price_usd">Bundle price (USD, optional)</Label>
          <Input
            id="price_usd"
            name="price_usd"
            inputMode="decimal"
            value={priceUsd}
            onChange={(event) => setPriceUsd(event.target.value)}
            placeholder="e.g. 9.99"
          />
          <p className="text-xs text-muted-foreground">
            Leave empty for Pakistan-only (PKR) bundles.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="status">Status</Label>
          <Select id="status" name="status" defaultValue={bundle?.status ?? 'draft'}>
            <option value="draft">Draft</option>
            <option value="published">Published</option>
            <option value="archived">Archived</option>
          </Select>
          <p className="text-xs text-muted-foreground">
            Published bundles appear in the catalog.
          </p>
        </div>
      </div>

      <div className="space-y-3">
        <div className="space-y-1">
          <p className="text-sm font-medium">Included ebooks</p>
          <p className="text-xs text-muted-foreground">
            Choose at least two. A published bundle can only include
            published ebooks.
          </p>
        </div>
        <div className="space-y-2">
          {ebooks.map((ebook) => (
            <label
              key={ebook.id}
              className="flex items-center gap-3 rounded-md border border-border p-3 text-sm"
            >
              <input
                type="checkbox"
                name="ebookIds"
                value={ebook.id}
                checked={selected.has(ebook.id)}
                onChange={(event) => toggleEbook(ebook.id, event.target.checked)}
                className="size-4 shrink-0 accent-primary"
              />
              <span className="flex-1 font-medium">{ebook.title}</span>
              {ebook.status !== 'published' ? (
                <Badge variant="outline">{ebook.status}</Badge>
              ) : null}
              <span className="text-muted-foreground">
                {formatStorePrice('PKR', ebook.price_pkr)}
                {ebook.price_usd_cents !== null
                  ? ` · ${formatStorePrice('USD', ebook.price_usd_cents)}`
                  : ''}
              </span>
            </label>
          ))}
          {ebooks.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No ebooks yet. Add ebooks first, then build a bundle.
            </p>
          ) : null}
        </div>
        <div className="rounded-md border border-border bg-muted/40 p-3 text-sm">
          {selectedEbooks.length < 2 ? (
            <p className="text-muted-foreground">
              Select at least two ebooks to see the saving.
            </p>
          ) : (
            <dl className="space-y-1">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Bought separately (PKR)</dt>
                <dd>{formatStorePrice('PKR', savings.pkr.sum)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Bundle saving (PKR)</dt>
                <dd
                  className={
                    savings.pkr.savings > 0 ? 'font-medium' : 'font-medium text-destructive'
                  }
                >
                  {savings.pkr.savings > 0
                    ? `${formatStorePrice('PKR', savings.pkr.savings)} (Save ${savings.pkr.percent}%)`
                    : 'Not cheaper than buying separately'}
                </dd>
              </div>
              {savings.usd ? (
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Bundle saving (USD)</dt>
                  <dd
                    className={
                      savings.usd.savings > 0 ? 'font-medium' : 'font-medium text-destructive'
                    }
                  >
                    {savings.usd.savings > 0
                      ? `${formatStorePrice('USD', savings.usd.savings)} (Save ${savings.usd.percent}%)`
                      : 'Not cheaper than buying separately'}
                  </dd>
                </div>
              ) : null}
            </dl>
          )}
        </div>
      </div>

      <UploadField
        kind="cover"
        label="Bundle cover (optional)"
        description="Shown on the bundle card. Without one, the first ebook's cover is used."
        path={coverPath}
        onPathChange={setCoverPath}
      />

      <div className="flex gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving...' : bundle ? 'Save bundle' : 'Create bundle'}
        </Button>
        <Button variant="outline" render={<Link href="/admin/bundles" />}>
          Back to bundles
        </Button>
      </div>
    </form>
  );
}
