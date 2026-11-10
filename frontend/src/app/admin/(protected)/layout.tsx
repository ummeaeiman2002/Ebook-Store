import type { Metadata } from "next";

import { AdminShell } from "@/components/layout/admin-shell";
import { requireAdminPage } from "@/backend/auth/admin";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function ProtectedAdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await requireAdminPage();

  return <AdminShell>{children}</AdminShell>;
}
