import { and, eq, sql } from 'drizzle-orm';
import { defaultSiteContent, defaultSiteTheme, siteContentSchema, siteThemeSchema, type SiteContent, type SiteContentDocument, type SiteTheme } from '@leek/contracts';
import { siteSettings, siteMedia, type createDatabase } from '@leek/db';
import { CompanyError } from './company-service';

type Database = ReturnType<typeof createDatabase>['db'];

function document(row?: typeof siteSettings.$inferSelect): SiteContentDocument {
 const { theme, ...content } = row?.content ?? {};
 const parsedTheme = siteThemeSchema.safeParse(theme);
 return {
  version: row?.version ?? 0,
  content: siteContentSchema.parse({ ...defaultSiteContent, ...content }),
  theme: parsedTheme.success ? parsedTheme.data : defaultSiteTheme,
 };
}

export function createSiteContent(db: Database) {
 return {
  async read() {
   const [row] = await db.select().from(siteSettings).where(eq(siteSettings.id, 'public'));
   return document(row);
  },
  async save(userId: string, version: number, content: SiteContent, theme?: SiteTheme) {
   const paths = [content.heroImage, content.coastImage].filter(value => value.startsWith('/api/site-media/'));
   for (const path of paths) {
    const [asset] = await db.select({ id: siteMedia.id }).from(siteMedia).where(eq(siteMedia.id, path.slice('/api/site-media/'.length)));
    if (!asset) throw new CompanyError(400, 'Üleslaaditud pilti ei leitud.');
   }
   const nextContent = { ...content, theme: theme ?? defaultSiteTheme };
   // An older editor may submit only text and images. Keep the saved theme in the same version-checked write.
   const updatedContent = theme ? nextContent : sql`
    ${JSON.stringify(content)}::jsonb ||
    jsonb_build_object('theme', coalesce(${siteSettings.content}->'theme', ${JSON.stringify(defaultSiteTheme)}::jsonb))
   `;
   const [saved] = version === 0
    ? await db.insert(siteSettings).values({ id: 'public', content: nextContent, updatedBy: userId })
     .onConflictDoNothing().returning()
    : await db.update(siteSettings).set({ content: updatedContent, version: version + 1, updatedBy: userId, updatedAt: new Date() })
     .where(and(eq(siteSettings.id, 'public'), eq(siteSettings.version, version))).returning();
   if (!saved) throw new CompanyError(409, 'Lehe sisu on vahepeal muudetud. Laadi värske versioon ja proovi uuesti.');
   return document(saved);
  },
 };
}
