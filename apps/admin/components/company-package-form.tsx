'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  eventInstant, pricingPlanIds, type CompanyPackageState, type PackageSettings, type Plan,
} from '@leek/contracts';

const dateTimeInput = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Tallinn', dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23',
});

const dateTimeLabel = new Intl.DateTimeFormat('et-EE', {
  timeZone: 'Europe/Tallinn', dateStyle: 'medium', timeStyle: 'short',
});

function localDateTime(value: string) {
  return dateTimeInput.format(new Date(value)).replace(' ', 'T');
}

export function CompanyPackageForm({ id, initial, plans, openedAt }: {
  id: string;
  initial: CompanyPackageState;
  plans: PackageSettings;
  openedAt: string;
}) {
  const router = useRouter();
  const pending = useRef(false);
  const [assignment, setAssignment] = useState(initial);
  const initialActive = initial.paidUntil !== null && Date.parse(initial.paidUntil) > Date.parse(openedAt);
  const [plan, setPlan] = useState<Plan>(initialActive ? initial.plan : 'free');
  const [expiry, setExpiry] = useState(() => {
    if (initialActive && initial.paidUntil) return localDateTime(initial.paidUntil);
    const nextYear = new Date(openedAt);
    nextYear.setUTCFullYear(nextYear.getUTCFullYear() + 1);
    return localDateTime(nextYear.toISOString());
  });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const active = assignment.paidUntil !== null && Date.parse(assignment.paidUntil) > Date.parse(openedAt);
  const activePlan = active ? assignment.plan : 'free';

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    setMessage('');
    setError('');
    setConflict(false);
    const savedExpiry = assignment.paidUntil;
    const until = plan === 'free' ? null
      : savedExpiry && localDateTime(savedExpiry) === expiry
        ? savedExpiry
        : eventInstant(expiry)?.toISOString() ?? null;
    if (plan !== 'free' && (!until || Date.parse(until) <= Date.now())) {
      setError('Vali tulevikus olev kehtivuse lõpp Eesti aja järgi.');
      return;
    }
    pending.current = true;
    setBusy(true);
    try {
      const response = await fetch(`/api/companies/${id}/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan, paidUntil: until, expected: assignment }),
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        setConflict(response.status === 409);
        throw new Error(result?.error ?? 'Paketi salvestamine ebaõnnestus.');
      }
      setAssignment({ plan, requestedPlan: plan, paidUntil: until });
      setMessage('Ettevõtte pakett on salvestatud.');
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error && !['TypeError', 'TimeoutError'].includes(failure.name)
        ? failure.message : 'Paketi salvestamine ebaõnnestus. Proovi uuesti.');
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }

  return <section className="panel company-package-panel">
    <h2>Paketi haldus</h2>
    <dl className="admin-data">
      <div><dt>Aktiivne pakett</dt><dd>{plans[activePlan].name}</dd></div>
      <div><dt>Soovitud pakett</dt><dd>{plans[assignment.requestedPlan].name}</dd></div>
      {active && assignment.paidUntil && <div>
        <dt>Kehtib kuni</dt><dd>{dateTimeLabel.format(new Date(assignment.paidUntil))} Eesti aja järgi</dd>
      </div>}
    </dl>
    <form className="admin-form" method="post" onSubmit={save} onChange={() => { setMessage(''); setError(''); setConflict(false); }}>
      <fieldset disabled={busy}>
        <label>
          Määra pakett
          <select value={plan} onChange={event => setPlan(event.target.value as Plan)}>
            {pricingPlanIds.map(id => <option value={id} key={id}>
              {plans[id].name}{id === 'free' ? ' (tasuta)' : ''}
            </option>)}
          </select>
        </label>
        {plan !== 'free' && <label>
          Kehtivuse lõpp Eesti aja järgi
          <input type="datetime-local" value={expiry} onChange={event => setExpiry(event.target.value)} required />
        </label>}
      </fieldset>
      <p className="muted">Siin muudad paketi kasutusõigusi. Makseid ja tagasimakseid saad hallata Stripe’is.</p>
      <button className="button" type="submit" disabled={busy}>
        {busy ? 'Salvestan…' : plan === 'free' && activePlan !== 'free' ? 'Vii tasuta paketile' : 'Salvesta pakett'}
      </button>
      {error && <p className="admin-error" role="alert">{error}</p>}
      {conflict && <button type="button" className="button secondary" onClick={() => window.location.reload()}>
        Värskenda andmeid
      </button>}
      {message && <p role="status">{message}</p>}
    </form>
  </section>;
}
