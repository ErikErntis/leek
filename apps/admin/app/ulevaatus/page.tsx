import { reviewLabels, type ReviewItem } from '@leek/contracts';
import { WorkspaceShell } from '@leek/ui';
import { redirect } from 'next/navigation';
import { adminFetch } from '../../lib/data';
import { AdminLogout } from '../../components/admin-auth';
import './queue.css';

export const metadata = { title: 'Ülevaatus' };
const timestamp = new Intl.DateTimeFormat('et-EE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Tallinn' });
const paths = { profile: '/profiilimuudatused', service: '/teenused', work: '/tookuulutused', event: '/uritused' };
const pageSize = 40;

function detailLink({ kind, id }: ReviewItem) {
 return kind === 'company' ? '/ettevotted/' + id : paths[kind] + '?id=' + id;
}

export default async function Review({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
 const query = await searchParams;
 if (typeof query.status === 'string' && ['all', 'published', 'rejected', 'pending'].includes(query.status)) {
  const params = new URLSearchParams({ status: query.status });
  if (typeof query.offset === 'string') params.set('offset', query.offset);
  redirect('/ettevotted?' + params);
 }
 const items: ReviewItem[] = await adminFetch('/v1/admin/reviews');
 const kind = typeof query.kind === 'string' && Object.hasOwn(reviewLabels, query.kind) ? query.kind : 'all';
 const filtered = kind === 'all' ? items : items.filter(item => item.kind === kind);
 const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
 const requested = Number(query.page);
 const page = Number.isSafeInteger(requested) ? Math.max(1, Math.min(requested, pages)) : 1;
 const rows = filtered.slice((page - 1) * pageSize, page * pageSize);
 return <WorkspaceShell kind="admin" active="/ulevaatus" siteUrl={process.env.SITE_URL} demo={false} actions={<AdminLogout/>}>
  <div className="review-queue">
   <header className="workspace-heading"><div><h1>Ülevaatus</h1><p>Ootel taotlused esitamise järjekorras, vanimad eespool.</p></div>
    <a className="text-link" href="/uritused?status=published">Ürituste haldus →</a>
   </header>
   <nav className="admin-tabs" aria-label="Taotluse liik">
    {Object.entries({ all: 'Kõik', company: 'Ettevõtted', profile: 'Profiilimuudatused', service: 'Teenused', work: 'Töökuulutused', event: 'Üritused' }).map(([key,label]) =>
     <a key={key} href={'/ulevaatus?kind=' + key} aria-current={kind === key ? 'page' : undefined}>
      {label} <span>{key === 'all' ? items.length : items.filter(item => item.kind === key).length}</span>
     </a>)}
   </nav>
   {query.done && <p role="status">Otsus on salvestatud.</p>}
   {rows.length ? <section className="panel table-wrap"><table>
    <thead><tr><th>Taotlus</th><th>Liik</th><th>Esitatud</th><th aria-label="Tegevus" /></tr></thead>
    <tbody>{rows.map(item => <tr key={item.kind + item.id}>
     <td><strong>{item.title || item.company}</strong>{item.title && item.title !== item.company && <small>{item.company}</small>}</td>
     <td><span className="badge">{reviewLabels[item.kind]}</span></td>
     <td><time dateTime={item.submitted}>{timestamp.format(new Date(item.submitted))}</time></td>
     <td><a className="text-link" aria-label={`Vaata üle: ${item.title || item.company}`} href={detailLink(item)}>Vaata üle →</a></td>
    </tr>)}</tbody>
   </table></section> : <section className="panel empty-state"><h2>{items.length ? 'Seda liiki taotlusi pole ootel' : 'Kõik taotlused on üle vaadatud'}</h2>
    {items.length > 0 && <a className="text-link" href="/ulevaatus">Kõik taotlused →</a>}</section>}
   {pages > 1 && <nav className="admin-pagination" aria-label="Taotluste lehed">
    {page > 1 && <a href={`?kind=${kind}&page=${page-1}`}>← Eelmised</a>}
    <span>{page} / {pages}</span>
    {page < pages && <a href={`?kind=${kind}&page=${page+1}`}>Järgmised →</a>}
   </nav>}
  </div>
 </WorkspaceShell>;
}
