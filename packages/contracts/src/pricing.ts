import { z } from 'zod';
import type { Plan } from './index';

export const pricingPlanIds = ['free', 'visibility', 'employer'] as const satisfies readonly Plan[];
export const packageAmountSchema = z.number().int().min(50).max(99_999_999);
const planCopySchema = z.object({
  name: z.string().trim().min(1).max(80),
  tagline: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(300),
  cta: z.string().trim().min(1).max(80),
});

export const packageSettingsSchema = z.object({
  free: planCopySchema.extend({ amount: z.literal(0) }),
  visibility: planCopySchema.extend({ amount: packageAmountSchema }),
  employer: planCopySchema.extend({ amount: packageAmountSchema }),
});
export const packageSettingsDocumentSchema = z.object({
  version: z.number().int().nonnegative(),
  plans: packageSettingsSchema,
});

export type PackageSettings = z.infer<typeof packageSettingsSchema>;
export type PackageSettingsDocument = z.infer<typeof packageSettingsDocumentSchema>;

export const defaultPackageSettings: PackageSettings = {
  free: {
    name: 'Alustaja', amount: 0, tagline: 'ESIMENE SAMM',
    description: 'Ole oma kodukandis leitav ja tutvusta oma esimest teenust.', cta: 'Alusta tasuta',
  },
  visibility: {
    name: 'Edendaja', amount: 5000, tagline: 'ROHKEM VÕIMALUSI',
    description: 'Too välja kõik oma teenused ja hoia nähtavusel silma peal.', cta: 'Vali Edendaja',
  },
  employer: {
    name: 'Eestvedaja', amount: 15000, tagline: 'SUUREM NÄHTAVUS',
    description: 'Leia inimesi, jaga sündmusi ja paista piirkonnas rohkem silma.', cta: 'Vali Eestvedaja',
  },
};

export function formatPackageAmount(amount: number) {
  return new Intl.NumberFormat('et-EE', {
    style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 2,
  }).format(amount / 100);
}
