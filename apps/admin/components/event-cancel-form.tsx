'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { adminEventCancelSchema } from '@leek/contracts';

export function EventCancelForm({ id, version }: { id: string; version: number }) {
 const router = useRouter();
 const [reason, setReason] = useState('');
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');

 async function submit(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  if (busy) return;
  const input = adminEventCancelSchema.safeParse({ version, reason });
  if (!input.success) {
   setError(input.error.issues[0]?.message ?? 'Kontrolli tühistamise põhjust.');
   return;
  }
  setBusy(true);
  setError('');
  try {
   const response = await fetch(`/api/events/${id}/cancel`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input.data), signal: AbortSignal.timeout(20000),
   });
   if (response.status === 401) {
    router.push('/logi-sisse');
    return;
   }
   if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error ?? 'Ürituse tühistamine ebaõnnestus.');
   }
   router.refresh();
  } catch (cause) {
   setError(cause instanceof Error ? cause.message : 'Ürituse tühistamine ebaõnnestus.');
  } finally {
   setBusy(false);
  }
 }

 return <details className="event-admin-cancel">
  <summary>Tühista üritus</summary>
  <form className="admin-form" onSubmit={submit}>
   <fieldset disabled={busy}>
    <label>Tühistamise põhjus<textarea value={reason} onChange={event => setReason(event.target.value)} required minLength={5} maxLength={1000} rows={3} /></label>
    <p className="muted">Üritus kaob avalikust kataloogist kohe. Korraldaja näeb põhjust oma portaalis. Toimingut ei saa tagasi võtta.</p>
    {error && <p className="admin-error" role="alert">{error}</p>}
    <button type="submit" className="button secondary">{busy ? 'Tühistan…' : 'Kinnita tühistamine'}</button>
    {error && <button type="button" className="text-link" onClick={() => router.refresh()}>Värskenda nimekirja</button>}
   </fieldset>
  </form>
 </details>;
}
