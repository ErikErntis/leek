import type { MetadataRoute } from 'next';
import { getPublicData, siteUrl } from '../lib/data';
import { hasPublicEvents } from '../lib/events';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
 if (process.env.DEMO_MODE === 'true') return [];
 const [data, showEvents] = await Promise.all([getPublicData(), hasPublicEvents()]);
 const pages = ['', '/ettevotted', '/pakkumised', '/tookohad', '/klubist', '/liitu'];
 if (showEvents) pages.push('/uritused');
 return [
  ...pages.map(path => ({ url: siteUrl + path })),
  ...data.companies.map(company => ({ url: `${siteUrl}/ettevotted/${company.slug}` })),
  ...data.jobs.map(job => ({ url: `${siteUrl}/tookohad/${job.slug}` })),
 ];
}
