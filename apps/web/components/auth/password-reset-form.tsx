'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import styles from './auth.module.css';

export function PasswordResetForm({ loginHref, mode }: { loginHref: string; mode: 'email' | 'test' }) {
  const testMode = mode === 'test';
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState<string>();
  const [emailRequested, setEmailRequested] = useState(false);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!testMode) {
      const link = new URL(window.location.href);
      const linkToken = new URLSearchParams(link.hash.slice(1)).get('token');
      if (linkToken) {
        setToken(linkToken);
        window.history.replaceState(window.history.state, '', link.pathname + link.search);
      }
    }
    setReady(true);
  }, [testMode]);
  useEffect(() => {
    if (token) formRef.current?.querySelector('input')?.focus();
  }, [token]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get('password') ?? '');
    setError('');
    if (token && password !== data.get('passwordConfirm')) {
      setError('Paroolid peavad kattuma.');
      return;
    }

    submitting.current = true;
    setBusy(true);
    try {
      const headers = new Headers({ 'Content-Type': 'application/json' });
      if (!token && testMode) headers.set('X-Leek-Reset-Test-Key', String(data.get('testKey') ?? '').trim());
      const body = token
        ? { token, newPassword: password }
        : { email: String(data.get('email') ?? '').trim().toLowerCase() };
      const response = await fetch(`/api/auth/${token ? 'reset-password' : 'request-password-reset'}`, {
        method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
        // The page's no-referrer policy would make the browser send Origin: null on this POST.
        referrerPolicy: 'same-origin',
      });
      if (response.status === 429) {
        setError('Liiga palju katseid. Oota veidi ja proovi uuesti.');
        return;
      }
      if (token && response.status === 400) {
        const result = await response.json().catch(() => null);
        if (result?.code === 'INVALID_TOKEN') {
          setToken(undefined);
          setError('Taastamisluba on aegunud või juba kasutatud. Alusta uuesti.');
          return;
        }
      }
      if (!response.ok) {
        setError(response.status === 403 && !token && testMode
          ? 'Kontrolli testkonto e-posti aadressi ja testvõtit.'
          : 'Parooli taastamine ebaõnnestus. Proovi uuesti.');
        return;
      }
      if (token) {
        setToken(undefined);
        setDone(true);
      } else if (testMode) {
        const result = await response.json();
        if (typeof result.token !== 'string' || !result.token) throw new Error('Missing password reset token');
        setToken(result.token);
      } else {
        setEmailRequested(true);
      }
    } catch {
      setError('Parooli taastamine ebaõnnestus. Proovi uuesti.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <h1 id="reset-title">{done ? 'Parool on muudetud' : token ? 'Määra uus parool' : emailRequested ? 'Kontrolli oma postkasti' : 'Taasta parool'}</h1>
      {done ? <p className={styles.formIntro} role="status">Saad uue parooliga sisse logida.</p> : emailRequested ? (
        <p className={styles.formIntro} role="status">Kui selle e-posti aadressiga on Loode24 konto, saadame sulle parooli taastamise lingi.</p>
      ) : (
        <>
          <p className={styles.formIntro}>{token
            ? 'Vali parool, milles on vähemalt 8 märki.'
            : testMode
              ? 'Veebis taastamise testimiseks sisesta testkonto e-posti aadress ja testvõti.'
              : 'Sisesta oma konto e-posti aadress. Saadame sulle parooli taastamise lingi.'}</p>
          <form key={token ? 'reset' : 'request'} ref={formRef} className={styles.form} method="post" onSubmit={submit} aria-busy={busy}>
            {token ? <>
              <div className={styles.field}>
                <label htmlFor="reset-password">Uus parool</label>
                <input id="reset-password" name="password" className={styles.input} type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
              </div>
              <div className={styles.field}>
                <label htmlFor="reset-confirm">Korda uut parooli</label>
                <input id="reset-confirm" name="passwordConfirm" className={styles.input} type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
              </div>
            </> : <>
              <div className={styles.field}>
                <label htmlFor="reset-email">{testMode ? 'Testkonto e-posti aadress' : 'E-posti aadress'}</label>
                <input id="reset-email" name="email" className={styles.input} type="email" autoComplete="username" maxLength={254} required />
              </div>
              {testMode && <div className={styles.field}>
                <label htmlFor="reset-test-key">Testvõti</label>
                <input id="reset-test-key" name="testKey" className={styles.input} type="password" autoComplete="off" maxLength={64} required />
              </div>}
            </>}
            {error && <p className={styles.errorSummary} role="alert">{error}</p>}
            <button className={styles.submit} type="submit" disabled={!ready || busy}>
              {busy ? 'Palun oota…' : token ? 'Salvesta uus parool' : testMode ? 'Jätka' : 'Saada taastamislink'}
            </button>
          </form>
        </>
      )}
      <p className={styles.switchLink}><a href={loginHref}>{done ? 'Logi sisse' : 'Tagasi sisselogimise juurde'}</a></p>
    </>
  );
}
