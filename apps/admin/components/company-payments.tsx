import { formatPackageAmount, type CompanyPayments, type PackageSettings } from '@leek/contracts';

const statusLabels = {
  pending: 'Pooleli',
  paid: 'Tasutud',
  failed: 'Ebaõnnestunud',
  cancelled: 'Tühistatud',
  expired: 'Aegunud',
  unknown: 'Teadmata',
} satisfies Record<CompanyPayments['items'][number]['status'], string>;

const dateLabel = new Intl.DateTimeFormat('et-EE', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Tallinn',
});

export function CompanyPaymentsPanel({ id, page, payments, plans }: {
  id: string;
  page: number;
  payments: CompanyPayments;
  plans: PackageSettings;
}) {
  const href = (nextPage: number) => `/ettevotted/${id}?makseteLeht=${nextPage}#maksed`;
  return <section id="maksed" className="panel company-payments" aria-labelledby="company-payments-title">
    <h2 id="company-payments-title">Maksete ajalugu</h2>
    {payments.items.length ? <div className="table-wrap" tabIndex={0} role="region" aria-label="Ettevõtte maksed">
      <table>
        <thead><tr>
          <th scope="col">Alustatud</th><th scope="col">Pakett</th><th scope="col">Summa</th>
          <th scope="col">Staatus</th><th scope="col">Tasutud</th><th scope="col">Stripe’i sessiooni ID</th>
        </tr></thead>
        <tbody>{payments.items.map(payment => <tr key={payment.id}>
          <td><time dateTime={payment.createdAt}>{dateLabel.format(new Date(payment.createdAt))}</time></td>
          <td>{plans[payment.plan].name}</td>
          <td className="company-payment-amount">{formatPackageAmount(payment.amount)}</td>
          <td><span className="badge" data-payment-status={payment.status}>{statusLabels[payment.status]}</span></td>
          <td>{payment.paidAt
            ? <time dateTime={payment.paidAt}>{dateLabel.format(new Date(payment.paidAt))}</time>
            : '—'}</td>
          <td className="company-payment-reference">{payment.stripeSessionId
            ? <code>{payment.stripeSessionId}</code>
            : '—'}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p className="muted">{page === 1 ? 'Selle ettevõtte kohta pole veel maksekirjeid.' : 'Sellel lehel pole maksekirjeid.'}</p>}
    {(page > 1 || payments.hasMore) && <nav className="admin-pagination" aria-label="Maksete leheküljed">
      {page > 1 && <a href={href(page - 1)}>← Uuemad</a>}
      <span>Leht {page}</span>
      {payments.hasMore && <a href={href(page + 1)}>Vanemad →</a>}
    </nav>}
  </section>;
}
