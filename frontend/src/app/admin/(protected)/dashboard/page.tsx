import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  BookOpen,
  Download,
  ReceiptText,
  ShieldCheck,
  Users,
} from "lucide-react";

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
import { getLastBackup, isBackupStale } from "@/backend/backup/service";
import { createSupabaseServiceRoleClient } from "@/backend/supabase/service-role";
import { getSalesSummary, type SalesPeriod } from "@/backend/admin/sales";
import { formatDate, formatPkr, formatUsdCents } from "@/features/ebooks/format";
import { formatOrderAmount } from "@/features/orders/format";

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

function PeriodCard({
  title,
  period,
}: {
  title: string;
  period: SalesPeriod;
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          {period.orders} paid {period.orders === 1 ? "order" : "orders"}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-1 text-sm">
        <p className="font-medium">{formatPkr(period.pkr)}</p>
        <p className="font-medium">{formatUsdCents(period.usdCents)}</p>
      </CardContent>
    </Card>
  );
}

export default async function AdminDashboardPage() {
  const serviceClient = createSupabaseServiceRoleClient();
  const [overview, sales, lastBackup] = await Promise.all([
    getAdminOverview(),
    getSalesSummary(),
    serviceClient ? getLastBackup(serviceClient) : Promise.resolve(null),
  ]);
  const backupStale = isBackupStale(lastBackup);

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

      {backupStale || !lastBackup ? (
        <Alert variant="destructive">
          <AlertTriangle aria-hidden="true" />
          <AlertTitle>
            {lastBackup
              ? `Aakhri backup ${formatDate(lastBackup.createdAt)} ko bana tha (7 din se purana)`
              : "Abhi tak koi backup nahi bana"}
          </AlertTitle>
          <AlertDescription>
            Store ka data mehfooz rakhne ke liye aaj hi encrypted backup
            download karein.{" "}
            <Link href="/admin/backup" className="font-medium underline">
              Backup page kholein
            </Link>
          </AlertDescription>
        </Alert>
      ) : (
        <p className="text-sm text-muted-foreground">
          Aakhri backup: {formatDate(lastBackup.createdAt)} (
          {lastBackup.source === "cron" ? "daily automatic" : "manual"}) —{" "}
          <Link href="/admin/backup" className="underline">
            Backup page
          </Link>
        </p>
      )}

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

      {sales ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold tracking-tight">
              Sales summary
            </h2>
            <p className="text-xs text-muted-foreground">
              Pakistan time. PKR and USD shown separately.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <PeriodCard title="Today" period={sales.today} />
            <PeriodCard title="Last 7 days" period={sales.last7Days} />
            <PeriodCard title="This month" period={sales.thisMonth} />
            <PeriodCard title="All time" period={sales.allTime} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Card size="sm">
              <CardHeader>
                <CardTitle>Pending approvals</CardTitle>
                <CardDescription>
                  JazzCash payments waiting for your review.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-2xl font-semibold">
                  {sales.pendingApprovals}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  render={<Link href="/admin/orders" />}
                >
                  Review orders
                </Button>
              </CardContent>
            </Card>

            <Card size="sm">
              <CardHeader>
                <CardTitle>Pre-orders</CardTitle>
                <CardDescription>
                  {sales.preorderOrders} paid pre-order
                  {sales.preorderOrders === 1 ? "" : "s"} in total.
                </CardDescription>
              </CardHeader>
              <CardContent className="text-sm">
                {sales.upcomingReleases.length === 0 ? (
                  <p className="text-muted-foreground">
                    No upcoming releases.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {sales.upcomingReleases.map((release) => (
                      <li
                        key={`${release.title}-${release.releaseAt}`}
                        className="flex items-start justify-between gap-3"
                      >
                        <span className="font-medium">{release.title}</span>
                        <span className="text-right text-muted-foreground">
                          {formatDate(release.releaseAt)} ·{" "}
                          {release.preorderCount} booked
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card size="sm">
              <CardHeader>
                <CardTitle>Refunds this month</CardTitle>
                <CardDescription>
                  {sales.refundsThisMonth.orders} refunded{" "}
                  {sales.refundsThisMonth.orders === 1 ? "order" : "orders"}
                  .
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                <p className="font-medium">
                  {formatPkr(sales.refundsThisMonth.pkr)}
                </p>
                <p className="font-medium">
                  {formatUsdCents(sales.refundsThisMonth.usdCents)}
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Top ebooks</CardTitle>
                <CardDescription>By paid orders, all time.</CardDescription>
              </CardHeader>
              <CardContent className="text-sm">
                {sales.topEbooks.length === 0 ? (
                  <p className="text-muted-foreground">No sales yet.</p>
                ) : (
                  <ol className="space-y-2">
                    {sales.topEbooks.map((ebook, index) => (
                      <li
                        key={ebook.ebookId}
                        className="flex items-start justify-between gap-3"
                      >
                        <span>
                          {index + 1}. {ebook.title}
                        </span>
                        <span className="text-muted-foreground">
                          {ebook.orders}{" "}
                          {ebook.orders === 1 ? "order" : "orders"}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Recent paid orders</CardTitle>
                <CardDescription>Latest payments first.</CardDescription>
              </CardHeader>
              <CardContent className="text-sm">
                {sales.recentPaid.length === 0 ? (
                  <p className="text-muted-foreground">No paid orders yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {sales.recentPaid.map((order) => (
                      <li
                        key={order.id}
                        className="flex items-start justify-between gap-3"
                      >
                        <span>
                          <Link
                            href={`/admin/orders/${order.id}`}
                            className="font-medium underline-offset-4 hover:underline"
                          >
                            {order.orderNumber}
                          </Link>
                          <span className="block text-muted-foreground">
                            {order.productName} · {formatDate(order.paidAt)}
                          </span>
                        </span>
                        <span className="font-medium">
                          {formatOrderAmount({
                            amount_pkr: order.amountPkr,
                            amount_usd_cents: order.amountUsdCents,
                            currency: order.currency,
                          })}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </section>
      ) : null}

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
