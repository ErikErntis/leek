import { WorkspaceShell } from '@leek/ui';
import { adminEventFiltersSchema, adminEventPageSize, adminEventViews, eventDateLabel, eventPriceLabel, eventStatuses, type AdminEventList } from '@leek/contracts';
import { adminFetch } from '../../lib/data';
import { AdminLogout } from '../../components/admin-auth';
import { ListingReviewForm } from '../../components/listing-review-form';

import { EventCancelForm } from '../../components/event-cancel-form';

export const metadata = { title: 'Ürituste haldus' };

export default async function EventAdmin({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
 const params = await searchParams;
 const focused = typeof params.id === 'string';
 const input = adminEventFiltersSchema.safeParse(focused ? {} : params);
 const { status, q, offset } = input.success ? input.data : adminEventFiltersSchema.parse({});
 const query = new URLSearchParams({ status, q, offset: String(offset) });
 if (focused) query.set('id', String(params.id));
 const data = await adminFetch(`/v1/admin/events?${query}`) as AdminEventList;
 const siteUrl = process.env.SITE_URL;
 function listHref(nextStatus: string, nextOffset = 0) {
  const query = new URLSearchParams({ status: nextStatus });
  if (q) query.set('q', q);
  if (nextOffset) query.set('offset', String(nextOffset));
  return `/uritused?${query}`;
 }
 return <WorkspaceShell kind="admin" active="/ulevaatus" siteUrl={siteUrl} demo={false} actions={<AdminLogout />}>
  <a href="/ulevaatus" className="text-link">← Tagasi ülevaatusse</a>
  <div className="workspace-heading"><div><h1>Ürituste haldus</h1><p>Vaata üle esitatud üritused ja halda avalikke üritusi.</p></div></div>
  {!focused && <><nav className="admin-tabs" aria-label="Ürituste olek">
   {Object.entries(adminEventViews).map(([key, label]) => <a key={key} href={listHref(key)} aria-current={status === key ? 'page' : undefined}>{label}</a>)}
  </nav>
  <form action="/uritused" className="admin-form event-admin-search">
   <input type="hidden" name="status" value={status} />
   <label>Otsi ürituse või ettevõtte nime järgi<input type="search" name="q" defaultValue={q} maxLength={120} /></label>
   <button type="submit" className="button">Otsi</button>
   {q && <a className="text-link" href={`/uritused?status=${status}`}>Tühjenda otsing</a>}
  </form></>}
  {!data.items.length && <section className="panel empty-state"><h2>{status === 'pending' && !q && offset === 0 ? 'Ootel üritusi pole' : 'Sobivaid üritusi ei leitud'}</h2></section>}
  <div className="work-review-list">{data.items.map(({ listing, companyName, companyId, isPublic }) => {
   const event = listing.content;
   const entries = [
    ['Algus', eventDateLabel(event.startsAt)], ['Lõpp', eventDateLabel(event.endsAt)],
    ['Toimumiskoht', [event.venue, event.address, event.municipality].filter(Boolean).join(', ')],
    ['Sissepääs', eventPriceLabel(event)],
    ['Osalemine', event.participation === 'tickets' ? 'Väline piletimüük' : event.participation === 'registration' ? 'Väline registreerimine' : 'Eelregistreerimiseta'],
    ['Link', event.externalUrl], ['E-post', event.contactEmail], ['Telefon', event.contactPhone],
   ];
   const publicUrl = listing.published && siteUrl ? new URL(`/uritused/${listing.id}`, siteUrl).href : null;
   return <article className="panel work-review-card" key={`${listing.id}-${listing.version}`}>
    <header>
     <div className="event-admin-badges"><span className="badge" data-status={listing.status}>{eventStatuses[listing.status]}</span>
      {isPublic && listing.status !== 'published' && <span className="badge" data-status="published">Avalik versioon</span>}
      <span className="badge orange">{event.category}</span>
     </div>
     <h2>{event.title || 'Pealkirjata mustand'}</h2>
     <p><a className="text-link" href={`/ettevotted/${companyId}`}>{companyName}</a></p>
    </header>
    <div className="admin-detail-grid">
     <div>
      {isPublic && listing.status !== 'published' && <p className="notice-panel">Avaldatud pealkiri: {listing.published?.title}</p>}
      {event.photo && <img src={event.photo} width={480} height={270} style={{ maxWidth: '100%', height: 'auto' }} alt="" />}
      <dl className="admin-data">{entries.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <h3>Kirjeldus</h3><p className="admin-description">{event.description}</p>
     </div>
     <aside>
      {publicUrl && <a className="text-link" href={publicUrl}>Ava ürituse avalik leht ↗</a>}
      {listing.note && <p className="admin-description"><strong>Ülevaatuse märkus</strong><br />{listing.note}</p>}
      {listing.cancelledAt && <p className="admin-description"><strong>Tühistamise põhjus</strong><br />{listing.cancellationReason}</p>}
      {listing.status === 'pending' && <ListingReviewForm id={listing.id} version={listing.version} kind="events" returnToQueue={focused} />}
      {isPublic && <EventCancelForm id={listing.id} version={listing.version} />}
     </aside>
    </div>
   </article>;
  })}</div>
  <nav className="admin-pagination" aria-label="Ürituste leheküljed">
   {offset > 0 && <a className="text-link" href={listHref(status, Math.max(0, offset - adminEventPageSize))}>← Eelmised</a>}
   {offset > 0 && !data.items.length && <a className="text-link" href={listHref(status)}>Tagasi algusesse</a>}
   {data.hasMore && <a className="text-link" href={listHref(status, offset + adminEventPageSize)}>Järgmised →</a>}
  </nav>
 </WorkspaceShell>;
}
