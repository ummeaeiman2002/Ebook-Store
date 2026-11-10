"use client";

import { useActionState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signInAction, type LoginState } from "@/backend/actions/login";

const initialState: LoginState = { error: null };

type LoginFormProps = {
  configured: boolean;
  nextPath: string;
};

export function LoginForm({ configured, nextPath }: LoginFormProps) {
  const [state, formAction, pending] = useActionState(signInAction, initialState);

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="next" value={nextPath} />

      {!configured && (
        <Alert variant="destructive">
          <AlertTitle>Authentication is not configured</AlertTitle>
          <AlertDescription>
            Set the Supabase environment variables before signing in.
          </AlertDescription>
        </Alert>
      )}

      {state.error && (
        <Alert variant="destructive">
          <AlertTitle>Sign-in failed</AlertTitle>
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          minLength={6}
          maxLength={200}
        />
      </div>

      <Button
        type="submit"
        className="w-full"
        disabled={pending || !configured}
      >
        {pending ? "Signing in..." : "Sign in"}
      </Button>
    </form>
  );
}
