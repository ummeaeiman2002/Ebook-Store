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
  /** Reject/cancel (and these messages) only while payment is pending. */
  canReject: boolean;
  emailConfigured: boolean;
  /** A payment proof exists, so refund-pending defaults on. */
  hasProofEvidence: boolean;
  /** Latest proof stated amount in the order currency, for the refund note. */
  defaultRefundAmount: string;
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
  hasProofEvidence,
  defaultRefundAmount,
}: AdminMessageTemplatesProps) {
  const [templateId, setTemplateId] = useState(ADMIN_MESSAGE_TEMPLATES[0].id);
  const [language, setLanguage] = useState<AdminMessageLanguage>('en');
  const [copied, setCopied] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [buyerSentMoney, setBuyerSentMoney] = useState(hasProofEvidence);
  const [refundAmount, setRefundAmount] = useState(defaultRefundAmount);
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
  const isCancelTemplate = template?.cancelsOrder ?? false;
  // Mirror the server rules: cancel templates only via Reject,
  // non-cancel templates only via Send, both only while pending.
  const canSend = canReject && !isCancelTemplate;
  const canCancel = canReject && isCancelTemplate && confirmCancel;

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
          <Button type="submit" size="sm" disabled={busy || !canSend}>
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
            <input type="hidden" name="buyerSentMoneySet" value="1" />
            <input
              type="hidden"
              name="refundCurrency"
              value={fields.currency}
            />
            {confirmCancel && (
              <input type="hidden" name="confirmCancel" value="yes" />
            )}
            {buyerSentMoney && (
              <input type="hidden" name="buyerSentMoney" value="yes" />
            )}
            <input type="hidden" name="refundAmount" value={refundAmount} />
            <Button
              type="submit"
              size="sm"
              variant="destructive"
              disabled={busy || !canCancel}
            >
              {rejecting ? 'Cancel ho raha hai...' : 'Reject order (cancel)'}
            </Button>
          </form>
        )}
      </div>

      {canReject && isCancelTemplate && (
        <p className="text-xs text-muted-foreground">
          Ye cancel wala message hai, ye sirf Reject button se jayega
          taake order waqai cancel ho. Sirf message bhejne se order
          cancel nahi hota.
        </p>
      )}
      {canReject && !isCancelTemplate && (
        <p className="text-xs text-muted-foreground">
          Ye message sirf bhejne ke liye hai, is se order cancel nahi
          hoga. Cancel karne ke liye upar se cancel wala template
          chunein.
        </p>
      )}
      {!canReject && (
        <p className="text-xs text-muted-foreground">
          Ye message sirf pending payment walay order par istemal ho
          sakte hain.
        </p>
      )}

      {canReject && (
        <div className="space-y-2 rounded-lg border border-border p-3">
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={buyerSentMoney}
              onChange={(event) => setBuyerSentMoney(event.target.checked)}
              className="mt-1 size-4 shrink-0"
            />
            <span>
              Buyer ne paisay bhejay hain, wapis karne hain (refund
              pending note lagega
              {defaultRefundAmount
                ? `, raqam ${defaultRefundAmount} ${fields.currency}`
                : ''}
              ). Agar paisay mile hi nahi (maslan jaali screenshot) to
              ye box khali chor dein.
            </span>
          </label>
          {buyerSentMoney && (
            <div className="flex items-center gap-2 pl-6">
              <Label htmlFor={`refund-amount-${orderId}`}>
                Wapis karne wali raqam ({fields.currency})
              </Label>
              <input
                id={`refund-amount-${orderId}`}
                type="number"
                inputMode="decimal"
                min="0"
                step={fields.currency === 'USD' ? '0.01' : '1'}
                value={refundAmount}
                onChange={(event) => setRefundAmount(event.target.value)}
                className="h-9 w-32 rounded-lg border border-border bg-background px-2 text-sm"
              />
            </div>
          )}
          <label className="flex items-start gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={confirmCancel}
              onChange={(event) => setConfirmCancel(event.target.checked)}
              className="mt-1 size-4 shrink-0"
            />
            <span>
              Haan, mein waqai ye order cancel karna chahti hoon. Ebook
              issue nahi hogi.
            </span>
          </label>
          <p className="text-xs text-muted-foreground">
            Reject karne se order cancel ho jayega aur message buyer ke
            order page par bhi nazar ayega
            {emailConfigured ? ' aur email bhi jayega' : ''}.
          </p>
        </div>
      )}
    </div>
  );
}
