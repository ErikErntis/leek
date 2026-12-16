import 'server-only';
import { cache } from 'react';
import { defaultPackageSettings, packageSettingsDocumentSchema, planSchema, pricingPlanIds } from '@leek/contracts';
import type { PricingPlan } from './pricing';
import { apiURL } from './portal';

export const getPricingPlans = cache(async (): Promise<PricingPlan[]> => {
  let plans = defaultPackageSettings;
  if (process.env.DEMO_MODE !== 'true') {
    const response = await fetch(apiURL('/v1/packages'), { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Pakettide andmeid ei saanud laadida.');
    plans = packageSettingsDocumentSchema.parse(await response.json()).plans;
  }
  return pricingPlanIds.map(id => ({
    id, ...plans[id],
    serviceLimit: id === 'free' ? 1 : null,
    statistics: id !== 'free',
    jobListings: id === 'employer',
    eventListings: id !== 'free',
    featured: id === 'employer',
    highlighted: id === 'visibility',
  }));
});

export async function getPricingPlan(value: unknown) {
  const plan = planSchema.safeParse(value);
  if (!plan.success) return undefined;
  return (await getPricingPlans()).find(item => item.id === plan.data);
}
