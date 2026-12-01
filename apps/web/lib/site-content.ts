import 'server-only';
import { cache } from 'react';
import { defaultSiteContent, defaultSiteTheme, siteContentSchema, siteThemeSchema } from '@leek/contracts';
import { apiURL } from './portal';

export const getSiteSettings = cache(async () => {
 if (process.env.DEMO_MODE === 'true') return { content: defaultSiteContent, theme: defaultSiteTheme };
 const response = await fetch(apiURL('/v1/site-content'), { cache: 'no-store', signal: AbortSignal.timeout(8000) });
 if (!response.ok) throw new Error('Lehe sisu ei saanud laadida.');
 const { content, theme } = await response.json();
 return { content: siteContentSchema.parse(content), theme: siteThemeSchema.parse(theme ?? defaultSiteTheme) };
});

export async function getSiteContent() {
 return (await getSiteSettings()).content;
}
