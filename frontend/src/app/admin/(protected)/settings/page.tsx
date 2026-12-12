import type { Metadata } from "next";
import { AlertTriangle, CreditCard, ShieldCheck } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CardPaymentsToggleForm } from "@/components/admin/card-payments-toggle-form";
import { getCardPaymentsState } from "@/backend/settings/service";

export const metadata: Metadata = {
  title: "Settings",
};

export default async function AdminSettingsPage() {
  const state = await getCardPaymentsState();

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Store ki aham settings. Card payments ka switch yahin se
          control hota hai.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CreditCard aria-hidden="true" className="size-5" />
            Card payments
            <Badge variant={state.effective ? "default" : "secondary"}>
              {state.effective ? "ON" : "OFF"}
            </Badge>
          </CardTitle>
          <CardDescription>
            {state.effective
              ? "Card payments chal rahi hain. Buyers ko card wala option bhi nazar ata hai."
              : "Card payments band hain. Buyers ko sirf JazzCash, Easypaisa aur bank transfer nazar ata hai. Card ya Polar ka zikr store par kahin nahi ata."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div className="rounded-md border p-3">
              <dt className="font-medium">Admin panel switch (ye wala)</dt>
              <dd className="mt-1 text-muted-foreground">
                {state.toggleEnabled ? "ON hai" : "OFF hai"}
              </dd>
            </div>
            <div className="rounded-md border p-3">
              <dt className="font-medium">Server setting (hosting dashboard)</dt>
              <dd className="mt-1 text-muted-foreground">
                {state.serverEnabled
                  ? "ON hai (CARD_PAYMENTS_ENABLED=true)"
                  : "OFF hai (CARD_PAYMENTS_ENABLED band hai)"}
              </dd>
            </div>
          </dl>

          {!state.serverEnabled ? (
            <Alert>
              <ShieldCheck aria-hidden="true" />
              <AlertTitle>Server setting band hai, ye mehfooz hai</AlertTitle>
              <AlertDescription>
                <p>
                  Card payments tab hi chalengi jab dono switch on hon: ye
                  admin wala switch, aur hosting settings mein{" "}
                  <code>CARD_PAYMENTS_ENABLED=true</code>. Sirf ye switch on
                  karne se card nahi chalega, jab tak server setting band
                  hai. Launch par dono band rakhein.
                </p>
                <p className="mt-2">
                  Baad mein card on karna ho to pehle hosting settings mein{" "}
                  <code>CARD_PAYMENTS_ENABLED=true</code> karein, phir yahan
                  se switch ON kar dein. Code chhoona nahi parega.
                </p>
              </AlertDescription>
            </Alert>
          ) : (
            <Alert>
              <AlertTriangle aria-hidden="true" />
              <AlertTitle>Server setting on hai</AlertTitle>
              <AlertDescription>
                <p>
                  Hosting settings mein card ki ijazat on hai. Ab ye admin
                  switch hi tay karega ke buyers ko card wala option nazar
                  aye ya nahi.
                </p>
              </AlertDescription>
            </Alert>
          )}

          <CardPaymentsToggleForm toggleEnabled={state.toggleEnabled} />
        </CardContent>
      </Card>
    </div>
  );
}
