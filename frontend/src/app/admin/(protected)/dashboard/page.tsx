import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, Download, ReceiptText, ShieldCheck, Users } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getAdminOverview } from "@/backend/admin/queries";

export const metadata: Metadata = {
  title: "Admin dashboard",
};

const sections = [
  {
    title: "Ebooks",
    description: "Manage the catalog and publication status.",
    href: "/admin/ebooks",
    icon: BookOpen,
  },
  {
    title: "Orders",
    description: "Review orders and payment status.",
    href: "/admin/orders",
    icon: ReceiptText,
  },
  {
    title: "Buyers",
    description: "View buyer records needed for fulfilment.",
    href: "/admin/buyers",
    icon: Users,
  },
  {
    title: "Downloads",
    description: "Track issued links and reissue requests.",
    href: "/admin/downloads",
    icon: Download,
  },
];

export default async function AdminDashboardPage() {
  const overview = await getAdminOverview();

  const stats = overview
    ? [
        { label: "Ebooks", value: overview.ebooks, icon: BookOpen },
        { label: "Orders", value: overview.orders, icon: ReceiptText },
        { label: "Buyers", value: overview.buyers, icon: Users },
        {
          label: "Active download links",
          value: overview.activeDownloads,
          icon: Download,
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Admin dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Store operations at a glance.
          </p>
        </div>
        <Badge variant="secondary">Admin only</Badge>
      </div>

      <Alert>
        <ShieldCheck aria-hidden="true" />
        <AlertTitle>Admin access is protected</AlertTitle>
        <AlertDescription>
          Every admin page and API requires a signed-in Supabase user listed in
          the admin_users table. Database policies are defined in
          supabase/migrations.
        </AlertDescription>
      </Alert>

      {overview ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {stats.map((stat) => {
            const Icon = stat.icon;
            return (
              <Card key={stat.label} size="sm">
                <CardHeader>
                  <span className="mb-1 flex size-8 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <CardTitle>{stat.value}</CardTitle>
                  <CardDescription>{stat.label}</CardDescription>
                </CardHeader>
              </Card>
            );
          })}
        </div>
      ) : (
        <Alert variant="destructive">
          <ShieldCheck aria-hidden="true" />
          <AlertTitle>Stats unavailable</AlertTitle>
          <AlertDescription>
            Store counts could not be loaded right now.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {sections.map((section) => {
          const Icon = section.icon;
          return (
            <Card key={section.title}>
              <CardHeader>
                <span className="mb-2 flex size-9 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <CardTitle>{section.title}</CardTitle>
                <CardDescription>{section.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <Button
                  variant="outline"
                  size="sm"
                  render={<Link href={section.href} />}
                >
                  Open {section.title.toLowerCase()}
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
