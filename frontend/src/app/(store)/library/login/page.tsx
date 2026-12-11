import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { LibraryBig } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { getAuthUser } from '@/backend/auth/admin';
import { MagicLinkForm } from '@/features/library/components/magic-link-form';

export const metadata: Metadata = {
  title: 'My Library sign in',
  robots: { index: false, follow: false },
};

type LibraryLoginPageProps = {
  searchParams: Promise<{ error?: string }>;
};

export default async function LibraryLoginPage({
  searchParams,
}: LibraryLoginPageProps) {
  if (await getAuthUser()) {
    redirect('/library');
  }

  const params = await searchParams;

  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6"
    >
      <div className="mx-auto w-full max-w-sm space-y-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <LibraryBig className="size-5" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              My Library
            </h1>
            <p className="text-sm text-muted-foreground">
              All your ebooks in one place. Sign in with a link sent to
              your email — no password needed.
            </p>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Sign in to your library</CardTitle>
            <CardDescription>
              Enter the email address you used at checkout and we will
              email you a sign-in link.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {params.error === 'link' && (
              <Alert variant="destructive">
                <AlertTitle>That sign-in link did not work</AlertTitle>
                <AlertDescription>
                  The link may have expired or already been used. Request
                  a new one below.
                </AlertDescription>
              </Alert>
            )}
            {params.error === 'config' && (
              <Alert variant="destructive">
                <AlertTitle>Sign-in is not available right now</AlertTitle>
                <AlertDescription>
                  Please try again later, or use your order page link to
                  reach your ebook.
                </AlertDescription>
              </Alert>
            )}
            <MagicLinkForm />
            <Button
              variant="ghost"
              size="sm"
              className="w-full"
              render={<Link href="/ebooks" />}
            >
              Browse ebooks
            </Button>
          </CardContent>
        </Card>

        <p className="text-center text-xs text-muted-foreground">
          Bought as a guest? Your order page still works exactly as
          before — the library is simply a faster way back to your
          ebooks.
        </p>
      </div>
    </main>
  );
}
