import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { notFound,redirect } from 'next/navigation';
import type { EventCatalogFilters, OwnEvents, PublicEvent, PublicEventCatalog } from '@leek/contracts';
import { apiURL } from './portal';
export async function getOwnEvents(companyId:string):Promise<OwnEvents> {
 const response=await fetch(apiURL(`/v1/my/companies/${companyId}/events`),{headers:{cookie:(await cookies()).toString()},cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(response.status===401)redirect('/logi-sisse?next=%2Fportaal%2Furitused');
 if(response.status===403||response.status===404)notFound();
 if(!response.ok)throw new Error('Üritusi ei saanud laadida. Proovi uuesti.');
 return response.json();
}

export function getEventCatalog({ q, category, municipality, page }: EventCatalogFilters): Promise<PublicEventCatalog> {
 const query = new URLSearchParams({ q, page: String(page) });
 if (category) query.set('category', category);
 if (municipality) query.set('municipality', municipality);
 return fetchEventCatalog(query.toString());
}

const fetchEventCatalog = cache(async (query: string): Promise<PublicEventCatalog> => {
 if (process.env.DEMO_MODE === 'true') return { items: [], hasMore: false };
 const response = await fetch(apiURL(`/v1/events?${query}`), { cache: 'no-store', signal: AbortSignal.timeout(8000) });
 if (!response.ok) throw new Error('Üritusi ei õnnestunud laadida.');
 return response.json();
});

export const hasPublicEvents = cache(async () => {
 const catalog = await getEventCatalog({ q: '', page: 1 }).catch(() => null);
 return Boolean(catalog?.items.length);
});

export const getPublicEvent = cache(async (id: string): Promise<PublicEvent | null> => {
 if (process.env.DEMO_MODE === 'true' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null;
 const response = await fetch(apiURL(`/v1/events/${id}`), { cache: 'no-store', signal: AbortSignal.timeout(8000) });
 if (response.status === 404) return null;
 if (!response.ok) throw new Error('Üritust ei õnnestunud laadida.');
 return response.json();
});
