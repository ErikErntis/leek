import { and, eq } from 'drizzle-orm';
import { defaultPackageSettings, packageSettingsSchema, type PackageSettings, type PackageSettingsDocument } from '@leek/contracts';
import { siteSettings, type createDatabase } from '@leek/db';
import { CompanyError } from './company-service';

type Database = ReturnType<typeof createDatabase>['db'];
const id = 'packages';

export async function readPackageSettings(db: Database): Promise<PackageSettingsDocument> {
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.id, id));
  return row
    ? { version: row.version, plans: packageSettingsSchema.parse(row.content) }
    : { version: 0, plans: defaultPackageSettings };
}

export async function savePackageSettings(db: Database, userId: string, version: number, plans: PackageSettings) {
  const changes = { content: plans, updatedBy: userId, updatedAt: new Date() };
  const [saved] = version === 0
    ? await db.insert(siteSettings).values({ id, ...changes }).onConflictDoNothing().returning()
    : await db.update(siteSettings).set({ ...changes, version: version + 1 })
      .where(and(eq(siteSettings.id, id), eq(siteSettings.version, version))).returning();
  if (!saved) throw new CompanyError(409, 'Pakette on vahepeal muudetud. Värskenda lehte ja proovi uuesti.');
  return { version: saved.version, plans };
}
