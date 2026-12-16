import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PasswordResetForm } from '../../components/auth/password-reset-form';
import styles from '../../components/auth/auth.module.css';
import { passwordResetMode } from '../../lib/auth-api';
import { authDestination } from '../../lib/auth-destination';
import { getPricingPlan } from '../../lib/pricing-data';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Taasta parool', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function PasswordResetPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const mode = passwordResetMode();
  if (!mode) notFound();
  const query = await searchParams;
  const loginQuery = new URLSearchParams();
  if (query.next) loginQuery.set('next', authDestination(query.next));
  const plan = await getPricingPlan(query.pakett);
  if (plan) loginQuery.set('pakett', plan.id);
  const loginHref = loginQuery.size ? `/logi-sisse?${loginQuery}` : '/logi-sisse';

  return (
    <div className={styles.page}>
      <div className={styles.recoveryMain}>
        <section className={styles.formPanel} aria-labelledby="reset-title">
          <PasswordResetForm loginHref={loginHref} mode={mode} />
        </section>
      </div>
    </div>
  );
}
