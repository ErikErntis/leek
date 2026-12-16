import { proxyRequest } from '../../../../lib/proxy';

export function POST(request: Request) {
  return proxyRequest(request, '/v1/admin/packages');
}
