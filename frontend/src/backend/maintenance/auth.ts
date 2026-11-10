import { timingSafeEqual } from 'crypto';

export function isAuthorizedCronRequest(
  requestHeaders: Headers,
  cronSecret: string,
): boolean {
  const authorization = requestHeaders.get('authorization');
  const provided = authorization?.startsWith('Bearer ')
    ? authorization.slice('Bearer '.length).trim()
    : '';

  if (!provided) {
    return false;
  }

  const expectedBuffer = Buffer.from(cronSecret);
  const providedBuffer = Buffer.from(provided);

  return (
    expectedBuffer.length === providedBuffer.length &&
    timingSafeEqual(expectedBuffer, providedBuffer)
  );
}
