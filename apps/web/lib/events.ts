import 'server-only';
import { cookies } from 'next/headers';
import { notFound,redirect } from 'next/navigation';
import type { OwnEvents } from '@leek/contracts';
import { apiURL } from './portal';
export async function getOwnEvents(companyId:string):Promise<OwnEvents> {
 const response=await fetch(apiURL(`/v1/my/companies/${companyId}/events`),{headers:{cookie:(await cookies()).toString()},cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(response.status===401)redirect('/logi-sisse?next=%2Fportaal%2Furitused');
 if(response.status===403||response.status===404)notFound();
 if(!response.ok)throw new Error('Üritusi ei saanud laadida. Proovi uuesti.');
 return response.json();
}
