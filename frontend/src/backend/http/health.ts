import { NextResponse } from 'next/server';

import { getHealth } from '@/backend/health/service';

export async function GET(): Promise<NextResponse> {
  const result = await getHealth();
  const status = result.status === 'ok' ? 200 : 503;

  return NextResponse.json(result, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}
