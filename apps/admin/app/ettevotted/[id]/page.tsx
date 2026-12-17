import { companyPaymentsPageSchema } from '@leek/contracts';
import { WorkspaceShell } from '@leek/ui';
import { getCompany, getCompanyPayments, getPackageSettings, statusNames } from '../../../lib/data';
import { AdminLogout } from '../../../components/admin-auth';
import { CompanyDeleteForm } from '../../../components/company-delete-form';
import { CompanyPackageForm } from '../../../components/company-package-form';
import { CompanyPaymentsPanel } from '../../../components/company-payments';
import { ReviewForm } from '../../../components/review-form';

export default async function CompanyDetail({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ makseteLeht?: string | string[] }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const input = companyPaymentsPageSchema.safeParse(query.makseteLeht);
  const paymentPage = input.success ? input.data : 1;
  const [{ company, assignment }, { plans }, payments] = await Promise.all([
    getCompany(id), getPackageSettings(), getCompanyPayments(id, paymentPage),
  ]);
  const contact = company.contact;
  const companyDetails = [
    ['Tegevusala', [company.category, ...company.additionalCategories].join(', ')],
    ['Asukoht', [company.municipality, company.settlement, company.address].filter(Boolean).join(', ')],
    ['Töötajate arv', company.employees || 'Lisamata'],
    ['Üldine e-post', company.email],
    ['Üldine telefon', company.phone || 'Lisamata'],
    ['Koduleht', company.website || 'Lisamata'],
    ['Esitatud', new Date(company.createdAt).toLocaleString('et-EE')],
  ];

  return <WorkspaceShell kind="admin" active="/ulevaatus" siteUrl={process.env.SITE_URL} demo={false} actions={<AdminLogout />}>
    <a href="/ulevaatus" className="text-link">← Tagasi ülevaatusse</a>
    <div className="workspace-heading"><div>
      <h1>{company.name}</h1>
      <p>Registrikood {company.registrationCode} · <span className="badge" data-status={company.status}>{statusNames[company.status]}</span></p>
    </div></div>
    <div className="admin-detail-grid">
      <div>
        <section className="panel">
          <h2>Ettevõtte andmed</h2>
          <dl className="admin-data">{companyDetails.map(([label, value]) =>
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          )}</dl>
          <h3>{company.tagline}</h3>
          <p className="admin-description">{company.description}</p>
        </section>
        <section className="panel">
          <h2>Kontaktisik</h2>
          <p className="notice-panel">Kontaktisiku andmed on nähtavad halduskeskuses.</p>
          {contact ? <dl className="admin-data">
            {[
              ['Nimi', contact.name], ['Roll', contact.role || 'Lisamata'],
              ['E-post', contact.email], ['Telefon', contact.phone || 'Lisamata'],
            ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl> : <p>Kontaktisiku andmeid pole lisatud.</p>}
        </section>
      </div>
      <div>
        <section className="panel">
          <h2>Halduri otsus</h2>
          {company.status === 'pending' ? <ReviewForm id={company.id} /> : <>
            <p><strong>{statusNames[company.status]}</strong></p>
            {company.reviewedAt && <p>{new Date(company.reviewedAt).toLocaleString('et-EE')}</p>}
            {company.reviewNote && <p className="admin-description">{company.reviewNote}</p>}
            {company.status === 'published' && <a className="text-link"
              href={`${process.env.SITE_URL ?? 'http://localhost:3000'}/ettevotted/${company.slug}`}
              target="_blank" rel="noopener noreferrer">Vaata avalikku profiili ↗</a>}
          </>}
          <CompanyDeleteForm id={company.id} registrationCode={company.registrationCode} />
        </section>
        {company.status === 'published'
          ? <CompanyPackageForm id={company.id} initial={assignment} plans={plans} openedAt={new Date().toISOString()} />
          : <section className="panel">
            <h2>Paketi haldus</h2>
            <p>Soovitud pakett on {plans[assignment.requestedPlan].name}. Paketti saab määrata pärast ettevõtte kinnitamist.</p>
          </section>}
      </div>
    </div>
    <CompanyPaymentsPanel id={id} page={paymentPage} payments={payments} plans={plans} />
  </WorkspaceShell>;
}
