import type { Metadata } from "next";
import { AlertTriangle, Download, KeyRound, ShieldCheck } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getLastBackup, isBackupStale } from "@/backend/backup/service";
import { getBackupConfig } from "@/backend/config/env";
import { createSupabaseServiceRoleClient } from "@/backend/supabase/service-role";
import { formatDate } from "@/features/ebooks/format";

export const metadata: Metadata = {
  title: "Backup",
};

function formatSize(bytes: number | null): string {
  if (bytes === null) return "size unknown";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default async function AdminBackupPage() {
  const { passphrase, cronSecret } = getBackupConfig();
  const supabase = createSupabaseServiceRoleClient();
  const lastBackup = supabase ? await getLastBackup(supabase) : null;
  const stale = isBackupStale(lastBackup);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Backup</h1>
        <p className="text-sm text-muted-foreground">
          Poori store ka encrypted backup: saari tables (ebooks, orders,
          buyers, payments, reviews) aur storage files (100 MB tak) ek hi
          file mein. File sirf aap ke passphrase se khulti hai.
        </p>
      </div>

      {!passphrase ? (
        <Alert variant="destructive">
          <AlertTriangle aria-hidden="true" />
          <AlertTitle>Backup abhi band hai — passphrase set nahi hai</AlertTitle>
          <AlertDescription>
            <p>
              Download is liye disabled hai kyun ke{" "}
              <code>BACKUP_PASSPHRASE</code> set nahi hai ya 16 characters se
              chhota hai. Bina encryption ke backup kabhi nahi banta, kyun ke
              is mein buyers ki personal maloomat hoti hain.
            </p>
            <p className="mt-2">
              Setup: hosting dashboard (Vercel/Cloudflare) &gt; Settings &gt;
              Environment Variables mein <code>BACKUP_PASSPHRASE</code> add
              karein — ek lamba jumla jo sirf aap ko yaad ho, kam az kam 16
              characters. Passphrase sirf wahan likhein: chat mein kabhi
              nahi bhejna, database mein bhi nahi. Ek copy password manager
              ya kagaz par mehfooz jagah rakhein — passphrase bhool gayin to
              backup kabhi nahi khulega. Phir site ko redeploy karein.
            </p>
          </AlertDescription>
        </Alert>
      ) : null}

      {stale ? (
        <Alert variant="destructive">
          <AlertTriangle aria-hidden="true" />
          <AlertTitle>
            {lastBackup
              ? "Aakhri backup 7 din se purana hai"
              : "Abhi tak koi backup nahi bana"}
          </AlertTitle>
          <AlertDescription>
            Aaj hi ek backup download karke apne laptop/USB par mehfooz kar
            lein. Haftay mein ek dafa ye lazmi karein.
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Download className="size-4" aria-hidden="true" />
            Full backup download
          </CardTitle>
          <CardDescription>
            AES-256 encrypted file (
            <code>huma-qureshi-ebooks-backup-YYYY-MM-DD.enc</code>). Har
            download audit log mein record hota hai.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {lastBackup ? (
            <p className="text-sm text-muted-foreground">
              Aakhri backup: {formatDate(lastBackup.createdAt)} (
              {lastBackup.source === "cron"
                ? "daily automatic"
                : "manual download"}
              , {formatSize(lastBackup.sizeBytes)}
              {lastBackup.filesIncluded === false
                ? ", storage files size ki wajah se shamil nahi thay — sirf list (manifest) thi"
                : ""}
              )
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Aakhri backup: abhi tak koi nahi.
            </p>
          )}
          <form method="post" action="/api/admin/backup/download">
            <Button type="submit" disabled={!passphrase}>
              <Download aria-hidden="true" />
              Download full backup
            </Button>
          </form>
          <p className="text-sm text-muted-foreground">
            Agar storage files kul 100 MB se zyada hon to file mein sirf un
            ki list (manifest) aayegi, files nahi — aisi surat mein Supabase
            Dashboard &gt; Storage se buckets alag se download kar lein.
            Backup mein login passwords shamil nahi hote; restore ke baad
            admin account dobara banana parta hai (README mein steps hain).
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="size-4" aria-hidden="true" />
            Daily automatic backup
          </CardTitle>
          <CardDescription>
            {cronSecret
              ? "Cron secret set hai. cron-job.org par daily job bana kar POST /api/cron/backup call karwayein (steps README ke Backups section mein hain). Automatic backups private bucket mein 14 din rehte hain."
              : "Abhi set nahi hai: hosting settings mein BACKUP_CRON_SECRET (ya CRON_SECRET) add karein, phir cron-job.org par daily job banayein. Steps README ke Backups section mein hain."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <KeyRound className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            Passphrase aur backup file kabhi ek hi jagah na rakhein. File
            laptop/USB par, passphrase password manager ya kagaz par alag
            mehfooz jagah.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
