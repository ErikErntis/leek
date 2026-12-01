import { CalendarDays, Globe, Mail, Phone, Eye, MousePointer2, MessageCircle, Users } from 'lucide-react';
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

const actionKeys = metrics.filter(key => key !== 'view' && key !== 'submitted');
const kinds = { company: 'Ettevõte', service: 'Teenus', product: 'Toode', event: 'Üritus', work: 'Töökuulutus' };
const number = (value: number) => format.format(value);
const shortDate = (day: string) => date.format(new Date(day + 'T12:00:00Z'));
const clicks = (counts: ActivityCounts) => actionKeys.reduce((sum, key) => sum + (counts[key] ?? 0), 0);
function ViewsChart({ report }: { report: ActivityReport }) {
 const current = report.daily.map(day => day.counts.view ?? 0);
 const previous = report.previous.views;
 const width = 600, height = 175;
 const step = Math.max(1, Math.ceil(Math.max(...current, ...previous) / 4));
 const y = (value: number) => height - height * value / (4 * step);
 const points = (values: number[]) => values.map((value, i) => (width * i / (values.length - 1)) + ',' + y(value)).join(' ');
 return <section className="panel activity-trend">
  <h2>Vaatamised ajas</h2>
  <div className="activity-legend"><span>Valitud periood</span><span>Eelmine periood</span></div>
  <div className="activity-plot"><div className="activity-axis">{[4,3,2,1,0].map(i => <span key={i}>{number(i * step)}</span>)}</div>
   <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label="Vaatamised päevade kaupa võrreldes eelmise sama pika perioodiga">
    {[0,1,2,3,4].map(i => <line key={i} x2={width} y1={y(i*step)} y2={y(i*step)} stroke="var(--line)" />)}
    <polygon points={`0,${height} ${points(current)} ${width},${height}`} fill="var(--petrol)" opacity=".09"/>
    <polyline points={points(previous)} fill="none" stroke="var(--muted)" strokeWidth="2" strokeDasharray="5 4" vectorEffect="non-scaling-stroke"/>
    <polyline points={points(current)} fill="none" stroke="var(--petrol)" strokeWidth="3" vectorEffect="non-scaling-stroke"/>
   </svg>
   <div className="activity-dates">{[0,1,2,3].map(i => <span key={i}>{shortDate(report.daily[Math.round(i*(current.length-1)/3)]!.day)}</span>)}</div>
  </div>
  <details><summary>Päevade täpsed arvud</summary><table><thead><tr><th>Päev</th><th>Vaatamised</th><th>Eelmine periood</th></tr></thead><tbody>{report.daily.map((day,i) =>
   <tr key={day.day}><td>{shortDate(day.day)}</td><td>{number(current[i]!)}</td><td>{number(previous[i]!)}</td></tr>)}</tbody></table></details>
 </section>;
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
 const { previous, totals } = report;
 const applications = report.listings.reduce((sum, listing) => sum + (listing.kind === 'work' ? listing.counts.submitted ?? 0 : 0), 0);
 const profile = kind === 'company';
 const profileMetrics = [
  { label: 'Profiili vaatamised', icon: Eye, key: 'view' },
  { label: 'Kodulehe klikid', icon: Globe, key: 'website' },
  { label: 'E-posti klikid', icon: Mail, key: 'email' },
  { label: 'Telefoniklikid', icon: Phone, key: 'phone' },
 ] as const;
 const cards = profile ? profileMetrics.map(({ label, icon, key }) => ({
  label, icon, value: totals[key] ?? 0, prior: previous.totals[key] ?? 0,
 })) : [
  { label: 'Vaatamised', icon: Eye, value: totals.view ?? 0, prior: previous.totals.view ?? 0 },
  { label: 'Klikid ja valikud', icon: MousePointer2, value: clicks(totals), prior: clicks(previous.totals) },
  { label: 'Päringud', icon: MessageCircle, value: (totals.submitted ?? 0) - applications, prior: (previous.totals.submitted ?? 0) - previous.applications },
  { label: 'Kandideerimised', icon: Users, value: applications, prior: previous.applications },
 ];
 const ranked = actionKeys.filter(key => totals[key]).sort((a,b) => totals[b]! - totals[a]!);
 const href = (range: string, type: string) => '?' + new URLSearchParams({ company: company.id, days: range, kind: type });
 return <PortalShell company={company} active="/statistika"><div className="activity-dashboard">
  <header className="workspace-heading"><div><h1>Statistika</h1><p>Ettevõtte profiili ja pakkumiste külastused ning tegevused</p></div>
   <details className="activity-period"><summary><CalendarDays size={17}/>{shortDate(report.daily[0]!.day)} – {shortDate(report.daily.at(-1)!.day)}</summary>
    <nav aria-label="Periood">{['7','30','90'].map(range => <a key={range} href={href(range,kind)} aria-current={range === days ? 'true' : undefined}>Viimased {range} päeva</a>)}</nav>
   </details>
  </header>
  <nav className="activity-tabs" aria-label="Statistika liik">{Object.entries({all:'Kõik', ...activityKindLabels}).map(([type,label]) =>
   <a key={type} href={href(days,type)} aria-current={kind === type ? 'page' : undefined}>{label}</a>)}</nav>
  <div className="activity-summary">{cards.map(({label, icon: Icon, value, prior}) =>
   <section className="panel" key={label}><div className="activity-card-title"><Icon size={20}/><h2>{label}</h2></div>
    <div className="activity-value"><strong>{number(value)}</strong>{prior > 0 && <small data-up={value > prior}>{new Intl.NumberFormat('et-EE',{style:'percent', signDisplay:'exceptZero',maximumFractionDigits:1}).format((value-prior)/prior)}</small>}</div>
    <span className="muted">Eelnenud {days} päeva · {number(prior)}</span>
   </section>)}</div>
  <div className="activity-charts"><ViewsChart report={report}/>
   <section className="panel"><h2>Tegevuste jaotus</h2>
    {ranked.length ? <ul className="activity-bars">{ranked.map(key => <li key={key}><span>{activityMetricLabels[key]}</span><strong>{number(totals[key]!)}</strong>
     <meter min={0} max={totals[ranked[0]!]!} value={totals[key]} aria-label={activityMetricLabels[key]}/></li>)}</ul> : <p>Valitud perioodil pole klikke ega valikuid registreeritud.</p>}
   </section>
  </div>
  {!profile && <section className="panel"><h2>{kind === 'all' ? 'Profiili ja pakkumiste tulemused' : 'Pakkumiste tulemused'}</h2>
   {report.listings.length ? <div className="table-wrap"><table><thead><tr>{[kind === 'all' ? 'Nimi' : 'Pakkumine','Liik','Vaatamised','Klikid ja valikud','Päringud','Kandideerimised'].map(label => <th key={label}>{label}</th>)}</tr></thead>
   <tbody>{report.listings.map(({kind: type, listingId, title, counts}) => <tr key={type+listingId}>
    <td><details><summary>{title}</summary>{actionKeys.filter(key => counts[key]).map(key => <small key={key}>{activityMetricLabels[key]} · {number(counts[key]!)}</small>)}{!clicks(counts) && <small>Tegevusi veel pole.</small>}</details></td>
    <td><span className={'activity-kind '+type}>{kinds[type]}</span></td><td>{number(counts.view ?? 0)}</td><td>{number(clicks(counts))}</td>
    <td>{type === 'service' || type === 'product' ? number(counts.submitted ?? 0) : '–'}</td><td>{type === 'work' ? number(counts.submitted ?? 0) : '–'}</td>
   </tr>)}</tbody></table></div> : <p>Selle perioodi kohta veel tegevusi ei ole.</p>}
  </section>}<p className="muted">Andmed on anonüümsed ja koondatud. Päringute ja kandideerimiste arv näitab portaalis saadetud vorme.</p>
 </div></PortalShell>;
}
