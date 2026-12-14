import { proxyRequest } from '../../../lib/proxy';

export function GET(request: Request) {
 return proxyRequest(request, '/v1/admin/notifications');
}
export const POST = GET;
