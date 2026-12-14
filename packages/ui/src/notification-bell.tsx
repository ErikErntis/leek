'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Bell, Check, X } from 'lucide-react';
import type { PortalNotification } from '@leek/contracts';

const date = new Intl.DateTimeFormat('et-EE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Tallinn' });

async function load(ids?: string[]): Promise<PortalNotification[]> {
 const response = await fetch('/api/notifications', {
  cache: 'no-store', signal: AbortSignal.timeout(15000),
  ...(ids ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids }) } : {}),
 });
 if (!response.ok) throw new Error('Teavituste laadimine ebaõnnestus.');
 return response.json();
}

export function NotificationBell() {
 const id = useId();
 const panel = useRef<HTMLDivElement>(null);
 const sequence = useRef(0);
 const saving = useRef(false);
 const [items, setItems] = useState<PortalNotification[]>();
 const [error, setError] = useState('');
 const [busy, setBusy] = useState(false);
 const refresh = useCallback(async () => {
  if (saving.current || document.hidden) return;
  const request = ++sequence.current;
  try {
   const data = await load();
   if (request === sequence.current) {
    setItems(data);
    setError('');
   }
  } catch {
   if (request === sequence.current) setError('Teavitusi ei saanud laadida.');
  }
 }, []);
 useEffect(() => {
  void refresh();
  const timer = window.setInterval(refresh, 45000);
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('pageshow', refresh);
  return () => {
   window.clearInterval(timer);
   document.removeEventListener('visibilitychange', refresh);
   window.removeEventListener('pageshow', refresh);
   sequence.current++;
  };
 }, [refresh]);

 async function mark(ids: string[], href?: string) {
  if (saving.current) return;
  saving.current = true;
  setBusy(true);
  sequence.current++;
  try {
   for (let i = 0; i < ids.length; i += 100) setItems(await load(ids.slice(i, i + 100)));
   setError('');
   if (href) window.location.assign(href);
  } catch {
   setError('Lugemisoleku salvestamine ebaõnnestus. Proovi uuesti.');
  } finally {
   saving.current = false;
   setBusy(false);
  }
 }
 const unread = items?.filter(item => !item.read) ?? [];
 return <div className="leek-bell">
  <button type="button" popoverTarget={id} aria-label={`Teavitused, lugemata ${unread.length}`} onClick={() => {
   if (!panel.current?.matches(':popover-open')) void refresh();
  }}>
   <Bell size={20} aria-hidden="true"/>
   {unread.length > 0 && <b>{unread.length > 99 ? '99+' : unread.length}</b>}
  </button>
  <div id={id} ref={panel} popover="auto" className="leek-notices" aria-label="Teavitused" role="region">
   <div className="leek-notice-head">
    <h2>Teavitused</h2>
    {unread.length > 0 && <button disabled={busy} onClick={() => mark(unread.map(item => item.id))}>Märgi kõik loetuks</button>}
    <button aria-label="Sulge teavitused" popoverTarget={id} popoverTargetAction="hide"><X size={19}/></button>
   </div>
   {error && <p role="alert">{error} <button onClick={refresh}>Värskenda</button></p>}
   {!error && !items && <p>Laadin teavitusi…</p>}
   {items?.length === 0 && <p>Teavitusi praegu ei ole.</p>}
   {items?.map(item => <div className="leek-notice" data-unread={!item.read} key={item.id}>
    <a href={item.href} onClick={event => {
     if (item.read || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
     event.preventDefault();
     void mark([item.id], item.href);
    }}>
     <strong>{item.title}</strong><span>{item.subject}</span>
     <time dateTime={item.createdAt}>{date.format(new Date(item.createdAt))}</time>
    </a>
    {!item.read && <button disabled={busy} aria-label={'Märgi loetuks: ' + item.title} title="Märgi loetuks" onClick={() => mark([item.id])}><Check size={18}/></button>}
   </div>)}
  </div>
 </div>;
}
