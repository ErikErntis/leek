export type BrevoEmail = {
  email: string;
  subject: string;
  textContent: string;
  idempotencyKey?: string;
};

export async function sendBrevoEmail(apiKey: string, mail: BrevoEmail) {
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({
      sender: { name: 'Loode24', email: 'no-reply@loode24.ee' },
      to: [{ email: mail.email, removeTrackingPixel: true }],
      subject: mail.subject,
      textContent: mail.textContent,
      ...(mail.idempotencyKey && { headers: { idempotencyKey: mail.idempotencyKey } }),
    }),
  });

  if (response.status === 400 && mail.idempotencyKey) {
    const error = await response.json().catch(() => null);
    // For this request the only unique parameter is the previously submitted key.
    if (error?.code === 'duplicate_parameter') return { ok: true, status: response.status };
  } else {
    await response.body?.cancel();
  }
  return { ok: response.ok, status: response.status };
}
