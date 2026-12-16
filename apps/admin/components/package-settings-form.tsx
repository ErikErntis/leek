'use client';

import { useState, type FormEvent } from 'react';
import {
  packageSettingsDocumentSchema, pricingPlanIds,
  type PackageSettingsDocument,
} from '@leek/contracts';

const copyFields = [
  { key: 'name', label: 'Nimetus', maxLength: 80 },
  { key: 'tagline', label: 'Lühitekst', maxLength: 80 },
  { key: 'description', label: 'Kirjeldus', maxLength: 300 },
  { key: 'cta', label: 'Liitumisnupu tekst', maxLength: 80 },
] as const;

export function PackageSettingsForm({ initial }: { initial: PackageSettingsDocument }) {
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setMessage('');
    setError('');
    const data = new FormData(event.currentTarget);
    const plans = Object.fromEntries(pricingPlanIds.map(id => {
      const [euros, cents = ''] = String(data.get(`${id}.amount`) ?? '').split(/[.,]/);
      const amount = id === 'free' ? 0 : Number(euros) * 100 + Number(cents.padEnd(2, '0'));
      const copy = Object.fromEntries(copyFields.map(({ key }) => [key, data.get(`${id}.${key}`)]));
      return [id, { ...copy, amount }];
    }));
    const input = packageSettingsDocumentSchema.safeParse({ version: saved.version, plans });
    if (!input.success) {
      setError('Täida kõik väljad. Tasulise paketi aastahind peab olema vähemalt 0,50 €.');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch('/api/settings/packages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input.data),
        signal: AbortSignal.timeout(20000),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error ?? 'Pakette ei saanud salvestada. Proovi uuesti.');
        return;
      }
      setSaved(packageSettingsDocumentSchema.parse(body));
      setMessage('Pakettide muudatused on avaldatud.');
    } catch {
      setError('Pakette ei saanud salvestada. Proovi uuesti.');
    } finally {
      setBusy(false);
    }
  }

  return <form className="admin-form package-settings" onSubmit={save} onChange={() => { setMessage(''); setError(''); }}>
    <div className="package-settings-grid" key={saved.version}>
      {pricingPlanIds.map(id => {
        const plan = saved.plans[id];
        return <section className="panel" key={id}>
          <fieldset disabled={busy}>
            <legend>{plan.name}</legend>
            {copyFields.map(({ key, label, maxLength }) => <label key={key}>
              {label}
              {key === 'description'
                ? <textarea name={`${id}.${key}`} defaultValue={plan[key]} maxLength={maxLength} rows={3} required />
                : <input name={`${id}.${key}`} defaultValue={plan[key]} maxLength={maxLength} required />}
            </label>)}
            <label>
              Aastahind (€)
              <input
                name={`${id}.amount`}
                inputMode="decimal"
                pattern="[0-9]{1,6}([.,][0-9]{1,2})?"
                defaultValue={(plan.amount / 100).toFixed(2).replace('.', ',')}
                readOnly={id === 'free'}
                required
              />
            </label>
          </fieldset>
        </section>;
      })}
    </div>
    <div className="package-settings-actions">
      <button type="submit" className="button" disabled={busy}>{busy ? 'Salvestan…' : 'Salvesta paketid'}</button>
      {error && <span className="admin-error" role="alert">{error}</span>}
      <span role="status">{message}</span>
    </div>
  </form>;
}
