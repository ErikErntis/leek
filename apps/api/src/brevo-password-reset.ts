import { sendBrevoEmail } from './brevo-email';

export function createBrevoPasswordResetSender(apiKey: string) {
  return async (email: string, resetURL: URL) => {
    const result = await sendBrevoEmail(apiKey, {
      email,
      subject: 'Loode24 parooli taastamine',
      textContent: [
        'Loode24 konto parooli muutmiseks ava järgmine link:',
        resetURL.href,
        'Link kehtib 15 minutit ja seda saab kasutada ühe korra.',
        'Kui sa parooli taastamist ei taotlenud, võid selle kirja tähelepanuta jätta.',
      ].join('\n\n'),
    });
    if (!result.ok) console.error('Brevo rejected password reset email', { status: result.status });
  };
}
