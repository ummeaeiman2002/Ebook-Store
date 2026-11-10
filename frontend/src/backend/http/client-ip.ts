export function getClientKey(requestHeaders: Headers): string {
  const forwarded = requestHeaders.get('x-forwarded-for');

  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) {
      return first;
    }
  }

  return requestHeaders.get('x-real-ip')?.trim() || 'unknown';
}
