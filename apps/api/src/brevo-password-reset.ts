export function createBrevoPasswordResetSender(apiKey: string) {
  return async (email: string, resetURL: URL) => {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        sender: { name: 'Loode24', email: 'no-reply@loode24.ee' },
        to: [{ email, removeTrackingPixel: true }],
        subject: 'Loode24 parooli taastamine',
        textContent: [
          'Loode24 konto parooli muutmiseks ava järgmine link:',
          resetURL.href,
          'Link kehtib 15 minutit ja seda saab kasutada ühe korra.',
          'Kui sa parooli taastamist ei taotlenud, võid selle kirja tähelepanuta jätta.',
        ].join('\n\n'),
      }),
    });
    await response.body?.cancel();
    if (!response.ok) console.error('Brevo rejected password reset email', { status: response.status });
  };
}
