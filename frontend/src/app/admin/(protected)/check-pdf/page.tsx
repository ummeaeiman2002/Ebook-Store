import type { Metadata } from 'next';

import { CheckPdfForm } from '@/features/pdf-check/components/check-pdf-form';

export const metadata: Metadata = {
  title: 'Check PDF',
};

export default function AdminCheckPdfPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Check PDF</h1>
        <p className="text-sm text-muted-foreground">
          Trace a leaked or shared ebook PDF back to the order it came from.
        </p>
      </div>
      <CheckPdfForm />
    </div>
  );
}
