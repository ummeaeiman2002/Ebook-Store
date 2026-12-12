'use client';

import { Download } from 'lucide-react';

import { Button } from '@/components/ui/button';

/**
 * The only download control a buyer ever sees. It POSTs the
 * purchase id to /api/downloads; the one-time token travels in an
 * httpOnly cookie, so no copyable download URL exists in the page.
 */
export function DownloadPdfButton({ purchaseId }: { purchaseId: string }) {
  return (
    <form method="post" action="/api/downloads">
      <input type="hidden" name="purchaseId" value={purchaseId} />
      <Button type="submit">
        <Download aria-hidden="true" />
        Download PDF
      </Button>
    </form>
  );
}
