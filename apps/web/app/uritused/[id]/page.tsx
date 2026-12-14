import { ListingActivity } from '../../../components/listing-activity';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { eventDateLabel, eventPriceLabel } from '@leek/contracts';
import { getPublicEvent, hasPublicEvents } from '../../../lib/events';
import styles from '../events.module.css';

export const dynamic = 'force-dynamic';
type EventPageProps = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: EventPageProps): Promise<Metadata> {
 const event = await getPublicEvent((await params).id);
 if (!event) return { title: 'Üritust ei leitud' };
 const { content, status } = event;
 const base = `${content.title} · ${eventDateLabel(content.startsAt)}`;
 const description = status === 'cancelled' ? 'Üritus on tühistatud.' : status === 'ended' ? 'Üritus on lõppenud.' : base;
 const url = `/uritused/${event.id}`;
 return {
  title: content.title, description, alternates: { canonical: url },
  openGraph: { title: content.title, description, url, type: 'website', locale: 'et_EE', siteName: 'Loode24', images: [content.photo || '/opengraph-image'] },
 };
}

export default async function EventDetail({ params }: EventPageProps) {
 const [event, showEvents] = await Promise.all([getPublicEvent((await params).id), hasPublicEvents()]);
 if (!event) notFound();
 const { content, company, status } = event;
 return <ListingActivity kind="event" listingId={event.id} className={`container ${styles.page}`} enabled={status === 'upcoming'}>
  {showEvents && <a className="text-link" href="/uritused">← Kõik üritused</a>}
  <header className={styles.intro}>
   <span className="badge">{content.category}</span>
   <h1>{content.title}</h1>
   <p>Korraldaja <a className="text-link" data-activity="profile" href={`/ettevotted/${company.slug}`}>{company.name}</a></p>
  </header>
  {status === 'cancelled' && <p className={styles.notice}>Üritus on tühistatud.</p>}
  {status === 'ended' && <p className={styles.notice}>Üritus on lõppenud.</p>}
  <div className={styles.detail}>
   <article className={styles.description}>
    {content.photo && <img className={styles.cover} src={content.photo} width={960} height={540} alt="" />}
    <h2>Üritusest</h2><p>{content.description}</p>
   </article>
   <aside className={`panel ${styles.detailsPanel}`} aria-label="Ürituse info">
    <dl>
     <div><dt>Algus</dt><dd>{eventDateLabel(content.startsAt)}</dd></div>
     <div><dt>Lõpp</dt><dd>{eventDateLabel(content.endsAt)}</dd></div>
     <div><dt>Toimumiskoht</dt><dd>{[content.venue, content.address, content.municipality].filter(Boolean).join(', ')}</dd></div>
     <div><dt>Sissepääs</dt><dd>{eventPriceLabel(content)}</dd></div>
    </dl>
    {status === 'upcoming' && <>
     {content.externalUrl && content.participation !== 'none' && <a className="button" rel="external" data-activity={content.participation === 'tickets' ? 'tickets' : 'register'} href={content.externalUrl}>{content.participation === 'tickets' ? 'Vaata pileteid' : 'Registreeru'}</a>}
     {content.participation === 'none' && <p>Eelregistreerimine pole vajalik.</p>}
     {(content.contactEmail || content.contactPhone) && <div className={styles.contact}>
      <h2>Korraldaja kontakt</h2>
      {content.contactEmail && <a className="text-link" data-activity="email" href={`mailto:${content.contactEmail}`}>{content.contactEmail}</a>}
      {content.contactPhone && <a className="text-link" data-activity="phone" href={`tel:${content.contactPhone.replace(/[^+\d]/g, '')}`}>{content.contactPhone}</a>}
     </div>}
    </>}
   </aside>
  </div>
 </ListingActivity>;
}
