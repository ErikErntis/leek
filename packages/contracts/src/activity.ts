import { z } from 'zod';

export const activityKinds = ['company', 'service', 'product', 'event', 'work'] as const;
export type ActivityKind = typeof activityKinds[number];
export const activityKindLabels = { company: 'Ettevõtted', service: 'Teenused', product: 'Tooted', event: 'Üritused', work: 'Töökuulutused' } as const;

export const activityActions = {
 company: ['view', 'website', 'email', 'phone', 'open_service', 'open_product', 'open_work'],
 service: ['view', 'profile', 'inquiry', 'email', 'package'],
 product: ['view', 'profile', 'inquiry', 'email', 'shop', 'variant'],
 event: ['view', 'profile', 'email', 'phone', 'register', 'tickets'],
 work: ['view', 'profile', 'apply_portal', 'apply_email', 'apply_external', 'share'],
} as const;
export type ActivityAction = typeof activityActions[ActivityKind][number];
export type ActivityMetric = ActivityAction | 'submitted';
export const activityMetricLabels: Record<ActivityMetric, string> = {
 website: 'Kodulehe klikid', open_service: 'Teenuste lingi klikid', open_product: 'Toodete lingi klikid', open_work: 'Töökuulutuste lingi klikid',
 view: 'Vaatamised', profile: 'Ettevõtte profiili avamised', inquiry: 'Päringu alustamise klikid',
 email: 'E-posti lingi klikid', package: 'Paketi valikud', shop: 'E-poe klikid', variant: 'Tootevariandi valikud',
 phone: 'Telefonilingi klikid', register: 'Registreerimislingi klikid', tickets: 'Piletilehe klikid',
 apply_portal: 'Portaalis kandideerimise klikid', apply_email: 'E-postiga kandideerimise klikid',
 apply_external: 'Välise kandideerimislingi klikid', share: 'Jagamisnupu klikid', submitted: 'Saadetud päringud ja kandideerimised',
};
export const activityEventSchema = z.object({
 kind: z.enum(activityKinds),
 listingId: z.uuid(),
 action: z.enum(['website', 'open_service', 'open_product', 'open_work', 'view', 'profile', 'inquiry', 'email', 'package', 'shop', 'variant', 'phone', 'register',
  'tickets', 'apply_portal', 'apply_email', 'apply_external', 'share']),
}).strict().refine(({ kind, action }) => (activityActions[kind] as readonly ActivityAction[]).includes(action));
export type ActivityEvent = z.output<typeof activityEventSchema>;

export const activityFiltersSchema = z.object({
 days: z.enum(['7', '30', '90']).catch('30').default('30'),
 kind: z.enum(['all', ...activityKinds]).catch('all').default('all'),
});
export type ActivityFilters = z.output<typeof activityFiltersSchema>;
export type ActivityCounts = Partial<Record<ActivityMetric, number>>;
export type ActivityReport = {
 previous: { totals: ActivityCounts; applications: number; views: number[] };
 totals: ActivityCounts;
 daily: { day: string; counts: ActivityCounts }[];
 listings: { kind: ActivityKind; listingId: string; title: string; counts: ActivityCounts }[];
};

export type AdminActivityMetrics = {
 views: number; clicks: number; inquiries: number; applications: number; profileViews: number; websiteClicks: number;
};
export type AdminActivityReport = {
 start: string; end: string;
 current: AdminActivityMetrics;
 previous: AdminActivityMetrics;
 byKind: Record<ActivityKind, AdminActivityMetrics>;
 companies: { id: string; name: string; metrics: AdminActivityMetrics }[];
};
