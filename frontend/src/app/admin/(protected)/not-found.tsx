import Link from "next/link";
import { SearchX } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function AdminNotFound() {
  return (
    <Card className="mx-auto max-w-xl">
      <CardHeader>
        <span className="mb-2 flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <SearchX className="size-5" aria-hidden="true" />
        </span>
        <CardTitle>Not found</CardTitle>
        <CardDescription>
          The record you are looking for does not exist or is no longer
          available.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="outline" render={<Link href="/admin/dashboard" />}>
          Back to dashboard
        </Button>
      </CardContent>
    </Card>
  );
}
