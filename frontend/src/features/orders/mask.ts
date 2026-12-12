/**
 * Buyer PII masking for the public order page, which is reachable
 * with the order number alone: enough for the buyer to recognize
 * their order, not enough for a stranger holding the link to harvest
 * contact details.
 */
export function maskBuyerEmail(email: string): string {
  const [local, domain] = email.split('@');

  if (!local || !domain) {
    return '•••';
  }

  return `${local.slice(0, 1)}•••@${domain}`;
}

export function maskBuyerMobile(mobile: string): string {
  const digits = mobile.replace(/\D/g, '');

  return digits.length >= 4 ? `••• ${digits.slice(-4)}` : '•••';
}

/** "Aisha Khan" -> "A••• K•••" (first letter of each word only). */
export function maskBuyerName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);

  if (words.length === 0) {
    return '•••';
  }

  return words.map((word) => `${word.slice(0, 1)}•••`).join(' ');
}
