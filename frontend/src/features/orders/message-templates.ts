/**
 * One-click buyer message templates for the admin order screen
 * (owner request 2026-12-12: fraud/mismatch messages she can send
 * with one click, nothing to type).
 *
 * Pure module shared by the admin UI (preview + copy for WhatsApp)
 * and the server (email send + reject reason), so the buyer always
 * receives exactly the text the admin saw. Placeholders {orderNumber},
 * {amount}, {currency} and {ebook} are filled from the order snapshot.
 * No em-dashes anywhere (owner rule).
 */

export type AdminMessageTemplateId =
  | "amount-mismatch"
  | "wrong-currency"
  | "screenshot-unclear"
  | "payment-not-received"
  | "order-cancelled-refund";

export type AdminMessageLanguage = "en" | "roman-urdu";

export type AdminMessageTemplate = {
  id: AdminMessageTemplateId;
  /** Short label for the admin dropdown (Roman Urdu, for the owner). */
  label: string;
  subject: Record<AdminMessageLanguage, string>;
  body: Record<AdminMessageLanguage, string>;
  /**
   * True when this template is meant to cancel the order (the reject
   * action defaults to it and records a refund-pending note).
   */
  cancelsOrder: boolean;
};

export const ADMIN_MESSAGE_TEMPLATES: AdminMessageTemplate[] = [
  {
    id: "amount-mismatch",
    label: "Raqam match nahi karti (amount mismatch)",
    subject: {
      en: "Payment amount does not match your order {orderNumber}",
      "roman-urdu": "Aap ki payment raqam order {orderNumber} se match nahi karti",
    },
    body: {
      en: "Assalam-o-Alaikum,\n\nYour payment amount does not match your order. Your order total is {amount} {currency} for \"{ebook}\" (order {orderNumber}).\n\nPlease send the correct amount and upload a new screenshot on your order page. Your ebook will unlock after we verify the correct payment.\n\nThank you,\nHuma Qureshi Ebooks",
      "roman-urdu":
        "Assalam-o-Alaikum,\n\nAap ki bheji hui raqam aap ke order se match nahi karti. Aap ke order ki kul raqam {amount} {currency} hai, ebook \"{ebook}\" ke liye (order {orderNumber}).\n\nMeharbani karke sahi raqam bhejein aur apne order page par naya screenshot upload karein. Sahi payment verify honay ke baad aap ki ebook unlock ho jayegi.\n\nShukriya,\nHuma Qureshi Ebooks",
    },
    cancelsOrder: false,
  },
  {
    id: "wrong-currency",
    label: "Ghalat currency / tareeqa (wrong currency)",
    subject: {
      en: "Please pay in {currency} for order {orderNumber}",
      "roman-urdu": "Order {orderNumber} ke liye {currency} mein payment karein",
    },
    body: {
      en: "Assalam-o-Alaikum,\n\nThis order must be paid in {currency}. Your order total is {amount} {currency} for \"{ebook}\" (order {orderNumber}).\n\nPayments sent in a different currency, or through someone else in another country, cannot be accepted for this order. Please send {amount} {currency} using the payment details on your order page and upload a new screenshot. Your ebook will unlock after we verify the correct payment.\n\nThank you,\nHuma Qureshi Ebooks",
      "roman-urdu":
        "Assalam-o-Alaikum,\n\nIs order ki payment {currency} mein hi ho sakti hai. Aap ke order ki kul raqam {amount} {currency} hai, ebook \"{ebook}\" ke liye (order {orderNumber}).\n\nKisi aur currency mein, ya kisi aur mulk se kisi ke zariye bheji hui payment is order ke liye qabool nahi ho sakti. Meharbani karke apne order page par diye gaye tareeqay se {amount} {currency} bhejein aur naya screenshot upload karein. Sahi payment verify honay ke baad aap ki ebook unlock ho jayegi.\n\nShukriya,\nHuma Qureshi Ebooks",
    },
    cancelsOrder: false,
  },
  {
    id: "screenshot-unclear",
    label: "Screenshot saaf nahi (unclear screenshot)",
    subject: {
      en: "Please upload a clear payment screenshot for order {orderNumber}",
      "roman-urdu": "Order {orderNumber} ke liye saaf screenshot bhejein",
    },
    body: {
      en: "Assalam-o-Alaikum,\n\nWe could not read your payment screenshot clearly. Please upload a clear screenshot on your order page showing the amount, the date, and the transaction number.\n\nYour order total is {amount} {currency} for \"{ebook}\" (order {orderNumber}). Your ebook will unlock after we verify your payment.\n\nThank you,\nHuma Qureshi Ebooks",
      "roman-urdu":
        "Assalam-o-Alaikum,\n\nAap ka payment screenshot saaf parha nahi gaya. Meharbani karke apne order page par saaf screenshot upload karein jis mein raqam, tareekh aur transaction number nazar aye.\n\nAap ke order ki kul raqam {amount} {currency} hai, ebook \"{ebook}\" ke liye (order {orderNumber}). Payment verify honay ke baad aap ki ebook unlock ho jayegi.\n\nShukriya,\nHuma Qureshi Ebooks",
    },
    cancelsOrder: false,
  },
  {
    id: "payment-not-received",
    label: "Payment mili nahi (not received)",
    subject: {
      en: "We could not find your payment for order {orderNumber}",
      "roman-urdu": "Order {orderNumber} ki payment humein nahi mili",
    },
    body: {
      en: "Assalam-o-Alaikum,\n\nWe checked our account and could not find this payment yet. Your order total is {amount} {currency} for \"{ebook}\" (order {orderNumber}).\n\nPlease check that the payment was sent to the correct account, then upload a clear screenshot with the transaction number on your order page. If your bank shows the payment as sent, please share the transaction details with us on WhatsApp.\n\nThank you,\nHuma Qureshi Ebooks",
      "roman-urdu":
        "Assalam-o-Alaikum,\n\nHum ne apna account check kiya hai, ye payment abhi humein nahi mili. Aap ke order ki kul raqam {amount} {currency} hai, ebook \"{ebook}\" ke liye (order {orderNumber}).\n\nMeharbani karke check karein ke payment sahi account par bheji gayi thi, phir apne order page par transaction number wala saaf screenshot upload karein. Agar aap ke bank mein payment bheji hui nazar aa rahi hai to transaction ki tafseel humein WhatsApp par bhej dein.\n\nShukriya,\nHuma Qureshi Ebooks",
    },
    cancelsOrder: false,
  },
  {
    id: "order-cancelled-refund",
    label: "Order cancel + refund note",
    subject: {
      en: "Your order {orderNumber} has been cancelled",
      "roman-urdu": "Aap ka order {orderNumber} cancel kar diya gaya hai",
    },
    body: {
      en: "Assalam-o-Alaikum,\n\nYour order {orderNumber} for \"{ebook}\" has been cancelled because the payment did not match the order total of {amount} {currency}.\n\nThe ebook has not been issued. The amount you sent will be returned to the same account or wallet you paid from, minus any bank fees. Please allow a few working days.\n\nIf you would still like the ebook, please place a new order and send the correct amount. Repeated wrong-amount payments may be blocked.\n\nThank you,\nHuma Qureshi Ebooks",
      "roman-urdu":
        "Assalam-o-Alaikum,\n\nAap ka order {orderNumber}, ebook \"{ebook}\" ke liye, cancel kar diya gaya hai kyunke payment order ki kul raqam {amount} {currency} se match nahi karti thi.\n\nEbook issue nahi ki gayi. Jo raqam aap ne bheji thi wo usi account ya wallet par wapis kar di jayegi jahan se aap ne bheji thi, bank fees kat kar. Kuch working days lag sakte hain.\n\nAgar aap phir bhi ebook lena chahte hain to naya order karke sahi raqam bhejein. Baar baar ghalat raqam bhejne par block kiya ja sakta hai.\n\nShukriya,\nHuma Qureshi Ebooks",
    },
    cancelsOrder: true,
  },
];

export function getAdminMessageTemplate(
  id: string,
): AdminMessageTemplate | null {
  return ADMIN_MESSAGE_TEMPLATES.find((template) => template.id === id) ?? null;
}

export type AdminMessageFields = {
  orderNumber: string;
  /** Formatted amount without currency word, e.g. "800" or "$4.99". */
  amount: string;
  currency: string;
  ebook: string;
};

function fill(text: string, fields: AdminMessageFields): string {
  return text
    .replaceAll("{orderNumber}", fields.orderNumber)
    .replaceAll("{amount}", fields.amount)
    .replaceAll("{currency}", fields.currency)
    .replaceAll("{ebook}", fields.ebook);
}

export function fillAdminMessageTemplate(
  template: AdminMessageTemplate,
  language: AdminMessageLanguage,
  fields: AdminMessageFields,
): { subject: string; body: string } {
  return {
    subject: fill(template.subject[language], fields),
    body: fill(template.body[language], fields),
  };
}
