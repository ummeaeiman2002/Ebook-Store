import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BookOpen, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getAdminSession } from "@/backend/auth/admin";
import { isSupabaseAdminConfigured } from "@/backend/supabase/admin";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Admin login",
  robots: { index: false, follow: false },
};

type AdminLoginPageProps = {
  searchParams: Promise<{ error?: string; next?: string }>;
};

export default async function AdminLoginPage({ searchParams }: AdminLoginPageProps) {
  if (await getAdminSession()) {
    redirect("/admin/dashboard");
  }

  const params = await searchParams;
  const configured = isSupabaseAdminConfigured();
  const nextPath =
    params.next && params.next.startsWith("/admin/") && !params.next.startsWith("//")
      ? params.next
      : "/admin/dashboard";

  return (
    <main id="main-content" className="flex min-h-screen items-center justify-center bg-muted/30 px-4 py-10">
      <div className="w-full max-w-sm space-y-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <BookOpen className="size-5" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">Admin sign in</h1>
            <p className="text-sm text-muted-foreground">
              Authorized store administrators only.
            </p>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="size-4" aria-hidden="true" />
              Secure access
            </CardTitle>
            <CardDescription>
              {params.error === "config"
                ? "Supabase authentication must be configured before admin access is available."
                : "Use the email and password for your admin account."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <LoginForm configured={configured} nextPath={nextPath} />
            <Button
              variant="ghost"
              size="sm"
              className="w-full"
              render={<Link href="/" />}
            >
              Back to store
            </Button>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
