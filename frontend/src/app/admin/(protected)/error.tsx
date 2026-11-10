'use client';

import { useEffect } from 'react';
import { AlertCircle } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function AdminError({ reset }: { reset: () => void }) {
  useEffect(() => {
    console.error('Unexpected admin route error');
  }, []);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Could not load this page</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Something went wrong</AlertTitle>
          <AlertDescription>
            The admin page could not be loaded. Try again, then check the
            server logs if the problem continues.
          </AlertDescription>
        </Alert>
        <Button onClick={reset}>Try again</Button>
      </CardContent>
    </Card>
  );
}
