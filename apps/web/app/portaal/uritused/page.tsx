import { PortalShell } from '../../../components/portal/portal-shell';
import { EventPortal } from '../../../components/portal/event-portal';
import { portalData } from '../../../lib/portal';
import { getOwnEvents } from '../../../lib/events';
export const metadata={title:'Minu üritused',robots:{index:false,follow:false}};
export default async function EventsPage({searchParams}:{searchParams:Promise<{company?:string}>}) {
 const [data,query]=await Promise.all([portalData(),searchParams]);
 const company=data.companies.find(item=>item.id===query.company)??data.companies[0];
 const packageNames = data.plans.filter(plan => plan.id !== 'free').map(plan => plan.name);
 return <PortalShell company={company} active="/uritused">{company?<EventPortal key={company.id} company={company} packageNames={packageNames} initial={await getOwnEvents(company.id)}/>:<section className="panel"><h1>Lisa kõigepealt ettevõte</h1><a className="button" href="/ettevote/lisa">Lisa ettevõte</a></section>}</PortalShell>;
}
