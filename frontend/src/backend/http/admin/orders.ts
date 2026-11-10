import { getAdminOrders } from '@/backend/orders/queries';
import { checkAdminApi } from '@/backend/auth/admin';

export async function GET(request: Request) {
  const auth = await checkAdminApi();

  if (!auth.ok) {
    return Response.json({ error: 'Unauthorized' }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const result = await getAdminOrders({
    page: searchParams.get('page') ?? undefined,
    status: searchParams.get('status') ?? undefined,
    q: searchParams.get('q') ?? undefined,
  });

  if (result.status === 'unconfigured') {
    return Response.json(
      { error: 'Database is not configured.' },
      { status: 503 },
    );
  }

  if (result.status === 'error') {
    return Response.json({ error: 'Could not load orders.' }, { status: 500 });
  }

  return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
}
