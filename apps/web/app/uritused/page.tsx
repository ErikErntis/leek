import { CalendarDays, MapPin, Search } from 'lucide-react';
import { eventCatalogFiltersSchema, eventCategories, eventDateLabel, eventPriceLabel, municipalities } from '@leek/contracts';
import { getEventCatalog } from '../../lib/events';
import styles from './events.module.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Üritused Loode-Eestis', alternates: { canonical: '/uritused' } };

export default async function Events({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
 const filters = eventCatalogFiltersSchema.parse(await searchParams);
 const { items, hasMore } = await getEventCatalog(filters);
 const filtered = Boolean(filters.q || filters.category || filters.municipality);
 function pageLink(page: number) {
  const query = new URLSearchParams();
  if (filters.q) query.set('q', filters.q);
  if (filters.category) query.set('category', filters.category);
  if (filters.municipality) query.set('municipality', filters.municipality);
  if (page > 1) query.set('page', String(page));
  return query.size ? `/uritused?${query}` : '/uritused';
 }
 return <div className={`container ${styles.page}`}>
  <header className={styles.intro}><h1>Üritused Loode-Eestis</h1><p>Leia oma kodukandist töötubasid, laatasid, kontserte ja teisi ettevõtete korraldatud üritusi.</p></header>
  <form action="/uritused" className={`panel ${styles.filters}`}>
   <label>Märksõna<input name="q" type="search" defaultValue={filters.q} maxLength={120} placeholder="Üritus, koht või korraldaja" /></label>
   <label>Kategooria<select name="category" defaultValue={filters.category ?? ''}><option value="">Kõik kategooriad</option>{eventCategories.map(category => <option key={category}>{category}</option>)}</select></label>
   <label>Omavalitsus<select name="municipality" defaultValue={filters.municipality ?? ''}><option value="">Kõik omavalitsused</option>{municipalities.map(municipality => <option key={municipality}>{municipality}</option>)}</select></label>
   <button className="button" type="submit"><Search size={17} aria-hidden="true" /> Otsi</button>
  </form>
  {filtered && <a className="text-link" href="/uritused">Tühjenda filtrid</a>}
  {items.length > 0 ? <ul className={styles.grid} aria-label="Üritused">{items.map(({ id, content: event, company }) =>
   <li key={id} className={`panel ${styles.card}`}>
    <a className={styles.cardLink} href={`/uritused/${id}`}>
     {event.photo ? <img className={styles.cover} src={event.photo} width={640} height={360} loading="lazy" alt="" />
      : <div className={styles.coverPlaceholder}><CalendarDays size={40} aria-hidden="true" /></div>}
     <div className={styles.cardBody}>
      <div className={styles.cardLabels}><span className="badge">{event.category}</span><strong>{eventPriceLabel(event)}</strong></div>
      <h2>{event.title}</h2>
      <p><CalendarDays size={17} aria-hidden="true" />{eventDateLabel(event.startsAt)}</p>
      <p><MapPin size={17} aria-hidden="true" />{event.venue}, {event.municipality}</p>
      <small>{company.name}</small>
     </div>
    </a>
   </li>
  )}</ul> : <section className={`panel ${styles.empty}`}>
   <h2>{filtered ? 'Sobivaid üritusi ei leitud' : 'Praegu ei ole tulevasi üritusi'}</h2>
   {filtered && <p>Proovi teist märksõna või muuda filtreid.</p>}
  </section>}
  {(filters.page > 1 || hasMore) && <nav className={styles.pagination} aria-label="Ürituste leheküljed">
   {filters.page > 1 && <a className="text-link" href={pageLink(filters.page - 1)}>← Eelmine</a>}
   <span>Leht {filters.page}</span>
   {hasMore && <a className="text-link" href={pageLink(filters.page + 1)}>Järgmine →</a>}
  </nav>}
 </div>;
}
