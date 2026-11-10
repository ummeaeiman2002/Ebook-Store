'use client';

import { useEffect } from 'react';
import { AlertCircle } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function AppError({ reset }: { reset: () => void }) {
  useEffect(() => {
    console.error('Unexpected route error');
  }, []);

  return (
    <main
      id="main-content"
      className="mx-auto flex min-h-[70vh] w-full max-w-xl items-center px-4 py-16 sm:px-6"
    >
      <Card className="w-full">
        <CardHeader>
          <CardTitle>Something went wrong</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" />
            <AlertTitle>This page could not be loaded</AlertTitle>
            <AlertDescription>
              Please try again. If the problem continues, contact the store
              owner and include the page you were trying to open.
            </AlertDescription>
          </Alert>
          <Button onClick={reset}>Try again</Button>
        </CardContent>
      </Card>
    </main>
  );
}
