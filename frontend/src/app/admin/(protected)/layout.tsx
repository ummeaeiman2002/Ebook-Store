import type { Metadata } from "next";

import { AdminShell } from "@/components/layout/admin-shell";
import { requireAdminPage } from "@/backend/auth/admin";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

// Admin pages read live orders/payments behind auth; never prerender.
export const dynamic = "force-dynamic";

export default async function ProtectedAdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await requireAdminPage();

  return <AdminShell>{children}</AdminShell>;
}
