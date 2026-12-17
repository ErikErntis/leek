import { proxyRequest } from '../../../../../lib/proxy';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response(null, { status: 404 });
  return proxyRequest(request, `/v1/admin/companies/${id}/plan`);
}
