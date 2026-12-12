'use client';

import { useActionState, useMemo, useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Copy } from 'lucide-react';

import {
  rejectOrderWithTemplateAction,
  sendAdminMessageAction,
  type AdminMessageState,
} from '@/backend/actions/admin-message';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  ADMIN_MESSAGE_TEMPLATES,
  fillAdminMessageTemplate,
  getAdminMessageTemplate,
  type AdminMessageFields,
  type AdminMessageLanguage,
} from '@/features/orders/message-templates';

const initialState: AdminMessageState = { status: 'idle' };

type AdminMessageTemplatesProps = {
  orderId: string;
  fields: AdminMessageFields;
  /** Reject/cancel only makes sense while payment is pending. */
  canReject: boolean;
  emailConfigured: boolean;
};

/**
 * One-click preset buyer messages (fraud/mismatch templates): pick a
 * template and language, preview is auto-filled from the order, then
 * send by email, copy for WhatsApp, or reject/cancel the order with
 * the same message. Nothing to type.
 */
export function AdminMessageTemplates({
  orderId,
  fields,
  canReject,
  emailConfigured,
}: AdminMessageTemplatesProps) {
  const [templateId, setTemplateId] = useState(ADMIN_MESSAGE_TEMPLATES[0].id);
  const [language, setLanguage] = useState<AdminMessageLanguage>('en');
  const [copied, setCopied] = useState(false);
  const [sendState, sendAction, sending] = useActionState(
    sendAdminMessageAction,
    initialState,
  );
  const [rejectState, rejectAction, rejecting] = useActionState(
    rejectOrderWithTemplateAction,
    initialState,
  );

  const template = getAdminMessageTemplate(templateId);
  const filled = useMemo(
    () =>
      template ? fillAdminMessageTemplate(template, language, fields) : null,
    [template, language, fields],
  );

  const busy = sending || rejecting;

  async function copyForWhatsApp() {
    if (!filled) {
      return;
    }

    try {
      await navigator.clipboard.writeText(filled.body);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Tayyar message chunein, kuch likhna nahi parega. Order number,
        raqam aur ebook ka naam khud bhar jayega.
      </p>

      {sendState.status === 'error' && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Message nahi gaya</AlertTitle>
          <AlertDescription>{sendState.message}</AlertDescription>
        </Alert>
      )}
      {sendState.status === 'success' && (
        <Alert>
          <CheckCircle2 aria-hidden="true" />
          <AlertTitle>Ho gaya</AlertTitle>
          <AlertDescription>{sendState.message}</AlertDescription>
        </Alert>
      )}
      {rejectState.status === 'error' && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Cancel nahi hua</AlertTitle>
          <AlertDescription>{rejectState.message}</AlertDescription>
        </Alert>
      )}
      {rejectState.status === 'success' && (
        <Alert>
          <CheckCircle2 aria-hidden="true" />
          <AlertTitle>Order cancel</AlertTitle>
          <AlertDescription>{rejectState.message}</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor={`admin-message-template-${orderId}`}>Message</Label>
          <select
            id={`admin-message-template-${orderId}`}
            value={templateId}
            onChange={(event) =>
              setTemplateId(
                event.target.value as (typeof ADMIN_MESSAGE_TEMPLATES)[number]['id'],
              )
            }
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
          >
            {ADMIN_MESSAGE_TEMPLATES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`admin-message-language-${orderId}`}>Zuban</Label>
          <select
            id={`admin-message-language-${orderId}`}
            value={language}
            onChange={(event) =>
              setLanguage(event.target.value as AdminMessageLanguage)
            }
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
          >
            <option value="en">English</option>
            <option value="roman-urdu">Roman Urdu</option>
          </select>
        </div>
      </div>

      {filled && (
        <div className="space-y-2 rounded-lg bg-muted/50 p-3">
          <p className="text-sm font-medium">{filled.subject}</p>
          <p className="text-sm whitespace-pre-line text-muted-foreground">
            {filled.body}
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <form action={sendAction}>
          <input type="hidden" name="orderId" value={orderId} />
          <input type="hidden" name="templateId" value={templateId} />
          <input type="hidden" name="language" value={language} />
          <Button type="submit" size="sm" disabled={busy}>
            {sending
              ? 'Bhej raha hai...'
              : emailConfigured
                ? 'Send email (1 click)'
                : 'Save message (email setup nahi)'}
          </Button>
        </form>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy || !filled}
          onClick={copyForWhatsApp}
        >
          {copied ? (
            <Check aria-hidden="true" />
          ) : (
            <Copy aria-hidden="true" />
          )}
          {copied ? 'Copy ho gaya' : 'Copy for WhatsApp'}
        </Button>

        {canReject && (
          <form action={rejectAction}>
            <input type="hidden" name="orderId" value={orderId} />
            <input type="hidden" name="templateId" value={templateId} />
            <input type="hidden" name="language" value={language} />
            <Button
              type="submit"
              size="sm"
              variant="destructive"
              disabled={busy}
            >
              {rejecting ? 'Cancel ho raha hai...' : 'Reject order (cancel)'}
            </Button>
          </form>
        )}
      </div>

      {canReject && (
        <p className="text-xs text-muted-foreground">
          Reject karne se order cancel ho jayega, ebook issue nahi hogi,
          aur refund pending ka note lag jayega taake aap buyer ke paisay
          wapis karna na bhoolein. Message buyer ke order page par bhi
          nazar ayega.
        </p>
      )}
    </div>
  );
}
