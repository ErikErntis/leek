import { WorkspaceShell } from '@leek/ui';
import { eventDateLabel, eventPriceLabel, type EventReviewQueue } from '@leek/contracts';
import { adminFetch } from '../../lib/data';
import { AdminLogout } from '../../components/admin-auth';
import { ListingReviewForm } from '../../components/listing-review-form';

export const metadata = { title: 'Ürituste ülevaatus' };

export default async function EventReviews({ searchParams }: { searchParams: Promise<{ offset?: string }> }) {
 const raw = Number((await searchParams).offset ?? 0);
 const offset = Number.isSafeInteger(raw) && raw >= 0 && raw <= 100000 ? raw : 0;
 const data = await adminFetch(`/v1/admin/events?offset=${offset}`) as EventReviewQueue;
 return <WorkspaceShell kind="admin" active="/uritused" siteUrl={process.env.SITE_URL} demo={false} actions={<AdminLogout />}>
  <div className="workspace-heading"><div><h1>Ürituste ülevaatus</h1><p>Kinnita avaldamiseks saadetud üritused või saada need ettevõtjale parandamiseks tagasi.</p></div></div>
  {!data.items.length && <section className="panel empty-state"><h2>Ootel üritusi pole</h2><p>Ettevõtjate esitatud üritused ilmuvad siia.</p></section>}
  <div className="work-review-list">{data.items.map(({ listing, companyName }) => {
   const event = listing.content;
   const entries = [
    ['Algus', eventDateLabel(event.startsAt)], ['Lõpp', eventDateLabel(event.endsAt)],
    ['Toimumiskoht', [event.venue, event.address, event.municipality].filter(Boolean).join(', ')],
    ['Sissepääs', eventPriceLabel(event)],
    ['Osalemine', event.participation === 'tickets' ? 'Väline piletimüük' : event.participation === 'registration' ? 'Väline registreerimine' : 'Eelregistreerimiseta'],
    ['Link', event.externalUrl], ['E-post', event.contactEmail], ['Telefon', event.contactPhone],
   ];
   return <article className="panel work-review-card" key={`${listing.id}-${listing.version}`}>
    <header><span className="badge orange">{event.category}</span><h2>{event.title}</h2><p>{companyName}</p></header>
    <div className="admin-detail-grid">
     <div>
      {listing.published && <p className="notice-panel">Uue versiooni kinnitamisel uuendatakse avaliku ürituse andmeid.</p>}
      {event.photo && <img src={event.photo} width={480} height={270} style={{ maxWidth: '100%', height: 'auto' }} alt="" />}
      <dl className="admin-data">{entries.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <h3>Kirjeldus</h3><p className="admin-description">{event.description}</p>
     </div>
     <aside><ListingReviewForm id={listing.id} version={listing.version} kind="events" /></aside>
    </div>
   </article>;
  })}</div>
  <nav className="admin-pagination" aria-label="Ülevaatuse leheküljed">
   {offset > 0 && <a className="text-link" href={`/uritused?offset=${Math.max(0, offset - 40)}`}>← Eelmised</a>}
   {offset > 0 && !data.items.length && <a className="text-link" href="/uritused">Tagasi algusesse</a>}
   {data.hasMore && <a className="text-link" href={`/uritused?offset=${offset + 40}`}>Järgmised →</a>}
  </nav>
 </WorkspaceShell>;
}
