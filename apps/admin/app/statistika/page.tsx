import { activityFiltersSchema, activityKindLabels, activityKinds, type AdminActivityMetrics, type AdminActivityReport } from '@leek/contracts';
import { WorkspaceShell } from '@leek/ui';
import { AdminLogout } from '../../components/admin-auth';
import { adminFetch } from '../../lib/data';
import './statistics.css';

export const metadata = { title: 'Portaali statistika' };
const metrics = [
 ['views', 'Vaatamised'], ['clicks', 'Klikid ja valikud'], ['inquiries', 'Päringud'], ['applications', 'Kandideerimised'],
] as const;
const overviewMetrics = [
 ['profileViews', 'Profiilivaatamised'], ['websiteClicks', 'Koduleheklikid'], ...metrics.slice(2),
] as const satisfies ReadonlyArray<readonly [keyof AdminActivityMetrics, string]>;
const number = new Intl.NumberFormat('et-EE');
const date = new Intl.DateTimeFormat('et-EE', { dateStyle: 'medium', timeZone: 'UTC' });
const showDate = (value: string) => date.format(new Date(value + 'T12:00:00Z'));

export default async function Statistics({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
 const query = await searchParams;
 const { days, kind } = activityFiltersSchema.parse(query);
 const params = new URLSearchParams({ days, kind });
 const report: AdminActivityReport = await adminFetch('/v1/admin/activity?' + params);
 const pageSize = 40;
 const lastPage = Math.max(1, Math.ceil(report.companies.length / pageSize));
 const requested = Number(query.page ?? 1);
 const page = Number.isSafeInteger(requested) ? Math.min(lastPage, Math.max(1, requested)) : 1;
 const companyRows = report.companies.slice((page - 1) * pageSize, page * pageSize);
 const companyMetrics = kind === 'all' ? overviewMetrics
  : kind === 'company' ? overviewMetrics.slice(0, 2)
  : metrics.filter(([key]) => key === 'views' || key === 'clicks'
   || (key === 'applications' && kind === 'work')
   || (key === 'inquiries' && (kind === 'service' || kind === 'product')));
 const categories = kind === 'all' ? activityKinds : [kind];
 return <WorkspaceShell kind="admin" active="/statistika" siteUrl={process.env.SITE_URL} demo={false} actions={<AdminLogout/>}>
  <div className="admin-statistics">
   <header className="workspace-heading"><div><h1>Portaali statistika</h1><p>{showDate(report.start)} – {showDate(report.end)}</p></div>
    <nav className="admin-tabs" aria-label="Periood">{['7','30','90'].map(range =>
     <a key={range} href={'?' + new URLSearchParams({ days: range, kind })} aria-current={days === range ? 'page' : undefined}>{range} päeva</a>)}</nav>
   </header>
   <nav className="admin-tabs" aria-label="Sisu liik">{Object.entries({ all: 'Kõik', ...activityKindLabels }).map(([key, label]) =>
    <a key={key} href={'?' + new URLSearchParams({ days, kind: key })} aria-current={kind === key ? 'page' : undefined}>{label}</a>)}</nav>
   <div className="admin-stat-cards">{metrics.map(([key, label]) => <section key={key} className="panel">
    <h2>{label}</h2><strong>{number.format(report.current[key])}</strong>
    <small>Eelnenud {days} päeva · {number.format(report.previous[key])}</small>
   </section>)}</div>
   <section className="panel"><h2>Tegevused sisuliigi kaupa</h2>
    <div className="table-wrap"><table><thead><tr><th>Sisu liik</th>{metrics.map(([key,label]) => <th key={key}>{label}</th>)}</tr></thead>
    <tbody>{categories.map(type => <tr key={type}><th scope="row">{activityKindLabels[type]}</th>{metrics.map(([key]) => <td key={key}>{
     (key === 'applications' && type !== 'work') || (key === 'inquiries' && type !== 'service' && type !== 'product') ? '–' : number.format(report.byKind[type][key])
    }</td>)}</tr>)}</tbody></table></div>
   </section>
   <section className="panel"><h2>Ettevõtete tulemused</h2>
    {companyRows.length ? <div className="table-wrap"><table><thead><tr><th>Ettevõte</th>{companyMetrics.map(([key,label]) => <th key={key}>{label}</th>)}</tr></thead>
     <tbody>{companyRows.map(row => <tr key={row.id}><th scope="row"><a href={'/ettevotted/' + row.id}>{row.name}</a></th>{companyMetrics.map(([key]) =>
      <td key={key}>{number.format(row.metrics[key])}</td>)}</tr>)}</tbody></table></div> : <p>Ettevõtteid veel ei ole.</p>}
    {lastPage > 1 && <nav className="admin-pagination" aria-label="Ettevõtete lehed">{page > 1 && <a href={`?${params}&page=${page-1}`}>← Eelmised</a>}
     <span>{page} / {lastPage}</span>{page < lastPage && <a href={`?${params}&page=${page+1}`}>Järgmised →</a>}</nav>}
   </section><p className="muted">Vaatamised ja klikid võivad korduda. Päringud ja kandideerimised näitavad portaalis saadetud vormide arvu.</p>
  </div>
 </WorkspaceShell>;
}
