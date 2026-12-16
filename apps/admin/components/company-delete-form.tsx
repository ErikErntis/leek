'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

export function CompanyDeleteForm({ id, registrationCode }: { id: string; registrationCode: string }) {
  const router = useRouter();
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const matches = confirmation.trim() === registrationCode;

  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || !matches) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/companies/${id}/delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ registrationCode: confirmation.trim() }),
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.error ?? 'Ettevõtte kustutamine ebaõnnestus.');
      }
      router.replace('/ettevotted');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Ettevõtte kustutamine ebaõnnestus.');
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <details className="company-admin-delete">
      <summary>Kustuta ettevõte</summary>
      <form className="admin-form" method="post" onSubmit={remove}>
        <p>Ettevõte, selle kuulutused ja päringud kustutatakse jäädavalt.</p>
        <label>
          Sisesta kinnituseks registrikood {registrationCode}
          <input inputMode="numeric" autoComplete="off" maxLength={8} value={confirmation}
            onChange={event => setConfirmation(event.target.value)} disabled={busy} required />
        </label>
        {error && <p className="admin-error" role="alert">{error}</p>}
        <button className="button" type="submit" disabled={!matches || busy}>
          {busy ? 'Kustutan…' : 'Kustuta jäädavalt'}
        </button>
      </form>
    </details>
  );
}
