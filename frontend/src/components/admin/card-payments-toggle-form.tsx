"use client";

import { useActionState } from "react";

import {
  toggleCardPaymentsAction,
  type CardToggleState,
} from "@/backend/actions/admin-settings";
import { Button } from "@/components/ui/button";

const initialState: CardToggleState = { status: "idle" };

export function CardPaymentsToggleForm({
  toggleEnabled,
}: {
  toggleEnabled: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    toggleCardPaymentsAction,
    initialState,
  );
  const nextEnabled = !toggleEnabled;

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="enabled" value={String(nextEnabled)} />
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          name="confirm"
          value="yes"
          required
          className="mt-1 size-4"
        />
        <span>
          {nextEnabled
            ? "Haan, mein samajhti hun ke card payments on karne se buyers ko card wala option nazar ana shuru ho jayega (agar server setting bhi on ho)."
            : "Haan, mein samajhti hun ke card payments band karne se buyers ko sirf JazzCash, Easypaisa aur bank transfer nazar ayega."}
        </span>
      </label>
      <Button type="submit" disabled={pending} variant={nextEnabled ? "default" : "destructive"}>
        {pending
          ? "Save ho raha hai..."
          : nextEnabled
            ? "Card payments ON karein"
            : "Card payments OFF karein"}
      </Button>
      {state.status !== "idle" ? (
        <p
          role={state.status === "error" ? "alert" : "status"}
          className={
            state.status === "error"
              ? "text-sm text-destructive"
              : "text-sm text-emerald-700"
          }
        >
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
