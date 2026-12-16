import type { PackageSettings, Plan } from '@leek/contracts';

export type PricingPlan = PackageSettings[Plan] & {
  id: Plan;
  serviceLimit: number | null;
  statistics: boolean;
  jobListings: boolean;
  eventListings: boolean;
  featured: boolean;
  highlighted?: boolean;
};

export function registrationHref(plan: PricingPlan) {
  return `/registreeru?pakett=${encodeURIComponent(plan.id)}`;
}
