import 'server-only';
import { cache } from 'react';
import { headers } from 'next/headers';
import { redirect, notFound } from 'next/navigation';
import { companyListSchema, companyPackageStateSchema, companyPaymentsSchema, packageSettingsDocumentSchema, privateCompanySchema } from '@leek/contracts';
export async function adminFetch(path:string) {
 const cookie=(await headers()).get('cookie')??'';
 if(!cookie)redirect('/logi-sisse');
 const response=await fetch(new URL(path,process.env.API_URL),{headers:{cookie},cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(response.status===401)redirect('/logi-sisse');
 if(response.status===403)redirect('/puudub-ligipaas');
 if(response.status===404)notFound();
 if(!response.ok)throw new Error('Halduskeskuse andmete laadimine ebaõnnestus.');
 return response.json();
}
export const requireAdmin=cache(async()=>{await adminFetch('/v1/admin/access');});
export async function getCompanies(status='pending',offset=0) {await requireAdmin();return companyListSchema.parse(await adminFetch(`/v1/admin/companies?status=${encodeURIComponent(status)}&offset=${offset}`));}
export async function getCompany(id: string) {
 await requireAdmin();
 if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
 const response = await adminFetch(`/v1/admin/companies/${id}`);
 return { company: privateCompanySchema.parse(response), assignment: companyPackageStateSchema.parse(response) };
}
export async function getCompanyPayments(id: string, page: number) {
 await requireAdmin();
 if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
 return companyPaymentsSchema.parse(await adminFetch(`/v1/admin/companies/${id}/payments?page=${page}`));
}
export const statusNames:Record<string,string>={pending:'Ootel',published:'Kinnitatud',rejected:'Tagasi lükatud',draft:'Mustand'};
export const getPackageSettings = cache(async () => {
 return packageSettingsDocumentSchema.parse(await adminFetch('/v1/admin/packages'));
});
