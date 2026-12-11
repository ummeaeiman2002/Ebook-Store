import { MessageCircle } from 'lucide-react';

const PREFILLED_MESSAGE =
  'Assalam-o-Alaikum, I need help with my ebook order.';

type WhatsAppSupportButtonProps = {
  /** Digits-only international number, or null to hide the button. */
  number: string | null;
};

/**
 * Floating WhatsApp support button. Sits above the mobile safe area
 * with a bottom offset so it does not cover checkout actions, and
 * stays out of the way on the right edge.
 */
export function WhatsAppSupportButton({ number }: WhatsAppSupportButtonProps) {
  if (!number) {
    return null;
  }

  const href = `https://wa.me/${number}?text=${encodeURIComponent(PREFILLED_MESSAGE)}`;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat with us on WhatsApp for help with your ebook order"
      className="fixed right-4 bottom-20 z-40 flex items-center gap-2 rounded-full bg-emerald-700 px-4 py-3 text-sm font-medium text-white shadow-lg outline-none transition-colors hover:bg-emerald-800 focus-visible:ring-3 focus-visible:ring-ring/50 sm:bottom-6"
    >
      <MessageCircle aria-hidden="true" className="size-5" />
      <span className="hidden sm:inline">WhatsApp us</span>
    </a>
  );
}
