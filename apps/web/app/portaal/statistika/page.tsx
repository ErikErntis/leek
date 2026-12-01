import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { activityFiltersSchema, activityKindLabels, activityMetricLabels, type ActivityCounts, type ActivityMetric, type ActivityReport } from '@leek/contracts';
import { PortalShell } from '../../../components/portal/portal-shell';
import { apiURL, portalData } from '../../../lib/portal';
import './activity.css';

export const metadata = { title: 'Ettevõtte statistika', robots: { index: false, follow: false } };
const format = new Intl.NumberFormat('et-EE');
const date = new Intl.DateTimeFormat('et-EE', { day: 'numeric', month: 'short', timeZone: 'Europe/Tallinn' });
const metrics = Object.keys(activityMetricLabels) as ActivityMetric[];

function MetricList({ counts }: { counts: ActivityCounts }) {
 return <dl className="activity-metrics">
  {metrics.filter(key => counts[key]).map(key => <div key={key}><dt>{activityMetricLabels[key]}</dt><dd>{format.format(counts[key]!)}</dd></div>)}
 </dl>;
}

export default async function ActivityPage({ searchParams }: {
 searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
 const [data, query] = await Promise.all([portalData(), searchParams]);
 const company = data.companies.find(item => item.id === query.company) ?? data.companies[0];
 if (!company) return <PortalShell active="/statistika">
  <section className="panel"><h1>Lisa kõigepealt ettevõte</h1><a className="button" href="/ettevote/lisa">Lisa ettevõte</a></section>
 </PortalShell>;

 const { days, kind } = activityFiltersSchema.parse(query);
 const params = new URLSearchParams({ days, kind });
 const response = await fetch(apiURL(`/v1/my/companies/${company.id}/activity?${params}`), {
  headers: { cookie: (await cookies()).toString() }, cache: 'no-store', signal: AbortSignal.timeout(10000),
 });
 if (response.status === 401) redirect('/logi-sisse?next=%2Fportaal%2Fstatistika');
 if (response.status === 404) notFound();
 if (!response.ok) throw new Error('Statistikat ei õnnestunud laadida.');
 const report: ActivityReport = await response.json();
 const views = report.totals.view ?? 0;
 const submissions = report.totals.submitted ?? 0;
 const actions = metrics.reduce((total, key) => key === 'view' || key === 'submitted' ? total : total + (report.totals[key] ?? 0), 0);
 const maxViews = Math.max(1, ...report.daily.map(day => day.counts.view ?? 0));

 return <PortalShell company={company} active="/statistika">
  <div className="workspace-heading"><div><h1>Statistika</h1><p>Vaata, millised sinu pakkumised huvi äratavad ja mida külastajad nende lehtedel teevad.</p></div></div>
  <form action="/portaal/statistika" method="get" className="panel activity-filters">
   <input type="hidden" name="company" value={company.id} />
   <label>Periood<select name="days" defaultValue={days}>
    <option value="7">Viimased 7 päeva</option><option value="30">Viimased 30 päeva</option><option value="90">Viimased 90 päeva</option>
   </select></label>
   <label>Sisu liik<select name="kind" defaultValue={kind}>
    <option value="all">Kõik liigid</option>
    {Object.entries(activityKindLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
   </select></label>
   <button type="submit" className="button">Näita statistikat</button>
  </form>
  <dl className="activity-summary">
   <div className="panel"><dt>Detaililehtede vaatamised</dt><dd>{format.format(views)}</dd></div>
   <div className="panel"><dt>Klikid ja valikud</dt><dd>{format.format(actions)}</dd></div>
   <div className="panel"><dt>Portaalis saadetud päringud ja kandideerimised</dt><dd>{format.format(submissions)}</dd></div>
  </dl>
  {actions > 0 && <details className="panel activity-section">
   <summary>Tegevuste koondarvud</summary>
   <MetricList counts={report.totals} />
  </details>}
  {views > 0 && <section className="panel activity-section">
   <h2>Vaatamised päevade kaupa</h2>
   <div className="activity-chart" aria-hidden="true">{report.daily.map(day => <span key={day.day}
    title={`${day.day}: ${format.format(day.counts.view ?? 0)}`}
    style={{ height: `${100 * (day.counts.view ?? 0) / maxViews}%` }} />)}</div>
   <details><summary>Päevade täpsed arvud</summary>
    <dl className="activity-metrics">{report.daily.map(day => <div key={day.day}>
     <dt>{date.format(new Date(day.day + 'T12:00:00Z'))}</dt><dd>{format.format(day.counts.view ?? 0)}</dd>
    </div>)}</dl>
   </details>
  </section>}
  <section className="panel activity-section">
   <h2>Tegevused üksuste kaupa</h2>
   {report.listings.length ? <ul className="activity-list">
    {report.listings.map(listing => <li key={listing.kind + ':' + listing.listingId}><details>
     <summary><strong>{listing.title}</strong><span>{activityKindLabels[listing.kind]} · {format.format(listing.counts.view ?? 0)} vaatamist</span></summary>
     <MetricList counts={listing.counts} />
    </details></li>)}
   </ul> : <p>Selle perioodi kohta veel tegevusi ei ole.</p>}
  </section>
  <p className="muted">Statistika on koondatud. Piletilehe, e-poe ja muude väliste linkide puhul loendame klikke. Portaalis saadetud päringuid ja kandideerimisi loendame eraldi.</p>
 </PortalShell>;
}
