import { and, eq, exists, inArray, lte, or, sql } from 'drizzle-orm';
import { inquiries, inquiryEmailQueue as queue, inquiryMessages, memberships, users, type createDatabase } from '@leek/db';
import type { BrevoEmail } from './brevo-email';

type Database = ReturnType<typeof createDatabase>['db'];
type Job = typeof queue.$inferSelect;
type SendEmail = (mail: BrevoEmail) => Promise<{ ok: boolean; status: number }>;
const retryDelays = [20_000, 60_000, 120_000, 240_000];
const maxJobAge = 24 * 60 * 60_000;
// Keep retries inside even the shorter documented Brevo idempotency window.
const retryWindow = 14 * 60_000;

export function createInquiryEmailWorker(db: Database, publicURL: string, send: SendEmail) {
  async function claim() {
    const now = new Date();
    return db.transaction(async tx => {
      const ready = await tx.select({ id: queue.id }).from(queue)
        .where(and(eq(queue.state, 'pending'), lte(queue.availableAt, now)))
        .orderBy(queue.availableAt, queue.id).limit(8).for('update', { skipLocked: true });
      if (!ready.length) return [];

      return tx.update(queue).set({
        availableAt: new Date(+now + 60_000),
        firstAttemptAt: sql`coalesce(${queue.firstAttemptAt}, ${now.toISOString()}::timestamptz)`,
        attempts: sql`${queue.attempts} + 1`,
      }).where(inArray(queue.id, ready.map(row => row.id))).returning();
    });
  }

  async function update(job: Job, changes: Pick<Partial<Job>, 'state' | 'availableAt'>) {
    // An expired worker must never overwrite a newer claim.
    await db.update(queue).set(changes).where(and(
      eq(queue.id, job.id), eq(queue.state, 'pending'), eq(queue.attempts, job.attempts),
    ));
  }

  async function mailFor(job: Job): Promise<BrevoEmail | undefined> {
    const [recipient] = await db.select({
      email: users.email, side: inquiryMessages.side, kind: inquiries.kind,
      inquiryId: inquiries.id, companyId: inquiries.companyId,
    }).from(inquiryMessages)
      .innerJoin(inquiries, eq(inquiries.id, inquiryMessages.inquiryId))
      .innerJoin(users, eq(users.id, job.recipientId))
      .where(and(eq(inquiryMessages.id, job.messageId), or(
        and(eq(inquiryMessages.side, 'company'), eq(inquiries.customerId, users.id)),
        and(eq(inquiryMessages.side, 'customer'), exists(
          db.select({ id: memberships.userId }).from(memberships).where(and(
            eq(memberships.companyId, inquiries.companyId), eq(memberships.userId, users.id), eq(memberships.role, 'owner'),
          )),
        )),
      )));
    if (!recipient) return;

    const reply = recipient.side === 'company';
    const thread = new URL(reply ? `/minu-paringud/${recipient.inquiryId}` : `/portaal/paringud/${recipient.inquiryId}`, publicURL);
    const link = reply ? thread : new URL('/logi-sisse', publicURL);
    if (!reply) {
      thread.searchParams.set('company', recipient.companyId);
      link.searchParams.set('next', thread.pathname + thread.search);
    }
    const subject = reply ? 'Loode24: ettevõte vastas sulle'
      : recipient.kind === 'work_application' ? 'Loode24: uus kandideerimine' : 'Loode24: uus päring';
    const intro = reply ? 'Ettevõte saatis sulle Loode24 portaalis vastuse.'
      : recipient.kind === 'work_application' ? 'Sinu töökuulutusele saabus uus kandideerimine.'
      : 'Sinu ettevõttele saabus Loode24 portaalis uus päring.';
    return {
      email: recipient.email,
      subject,
      textContent: [intro, 'Vaata vestlust Loode24-s:', link.href].join('\n\n'),
      idempotencyKey: job.id,
    };
  }

  async function deliver(job: Job) {
    const now = Date.now();
    const cutoff = +(job.firstAttemptAt ?? job.createdAt) + retryWindow;
    if (now >= cutoff || now - +job.createdAt >= maxJobAge || job.attempts > retryDelays.length + 1) {
      await update(job, { state: 'failed' });
      return;
    }

    const mail = await mailFor(job);
    if (!mail) {
      await update(job, { state: 'failed' });
      return;
    }

    let result: Awaited<ReturnType<SendEmail>> | undefined;
    try {
      result = await send(mail);
    } catch {
      // A timeout can happen after Brevo accepted the mail. Reuse the same key.
    }
    if (result?.ok) {
      await update(job, { state: 'sent' });
      return;
    }

    const retryable = !result || result.status === 408 || result.status === 429 || result.status >= 500;
    const delay = retryDelays[job.attempts - 1];
    const retryAt = delay === undefined ? cutoff : Date.now() + delay;
    const retry = retryable && retryAt < cutoff;
    console.error('Loode24 inquiry email delivery failed', {
      jobId: job.id, attempt: job.attempts, status: result?.status, retry,
    });
    await update(job, retry ? { availableAt: new Date(retryAt) } : { state: 'failed' });
  }

  return {
    async run() {
      const jobs = await claim();
      const results = await Promise.allSettled(jobs.map(deliver));
      for (const result of results) if (result.status === 'rejected') throw result.reason;
    },
  };
}
