import { activityEventSchema } from '@leek/contracts';
import { apiURL, webOrigin } from '../../../lib/portal';

export async function POST(request: Request) {
 const origin = request.headers.get('origin');
 if (origin !== webOrigin()) return new Response(null, { status: 403 });
 if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return new Response(null, { status: 415 });
 const reader = request.body?.getReader();
 if (!reader) return new Response(null, { status: 400 });

 try {
  const decoder = new TextDecoder();
  let body = '';
  let size = 0;
  for (;;) {
   const { done, value } = await reader.read();
   if (done) break;
   size += value.byteLength;
   if (size > 1024) { await reader.cancel(); return new Response(null, { status: 413 }); }
   body += decoder.decode(value, { stream: true });
  }
  const input = activityEventSchema.safeParse(JSON.parse(body + decoder.decode()));
  if (!input.success) return new Response(null, { status: 400 });
  const response = await fetch(apiURL('/v1/listing-activity'), {
   method: 'POST', headers: { origin, 'content-type': 'application/json' },
   body: JSON.stringify(input.data), cache: 'no-store', signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  return new Response(null, { status: response?.status === 204 ? 204 : 503 });
 } catch {
  return new Response(null, { status: 400 });
 }
}
