import { apiURL, webOrigin } from '../../../lib/portal';

export async function GET(request: Request) {
 const headers = new Headers({ cookie: request.headers.get('cookie') ?? '' });
 if (request.method === 'POST') {
  if (request.headers.get('origin') !== webOrigin()) return new Response(null, { status: 403 });
  if (request.headers.get('content-type') !== 'application/json') return new Response(null, { status: 415 });
  headers.set('origin', webOrigin());
  headers.set('content-type', 'application/json');
 }
 const init: RequestInit & { duplex: 'half' } = {
  method: request.method, headers, body: request.body, duplex: 'half', cache: 'no-store',
  redirect: 'error', signal: AbortSignal.timeout(15000),
 };
 const result = await fetch(apiURL('/v1/my/notifications'), init);
 return new Response(result.body, { status: result.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
export const POST = GET;
