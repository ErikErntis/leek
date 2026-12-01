import { z } from 'zod';

export const defaultSiteTheme = {
 primary: '#005b63',
 accent: '#fff064',
 background: '#faf9f5',
};

export const siteThemeLabels = {
 primary: 'Põhivärv',
 accent: 'Aktsentvärv',
 background: 'Taustavärv',
} as const;

const ink = '#073b4c';
const muted = '#52717b';
const soft = '#eaf3f2';
const white = '#ffffff';
const black = '#000000';

function channels(hex: string) {
 return [1, 3, 5].map(index => Number.parseInt(hex.slice(index, index + 2), 16));
}

function luminance(hex: string) {
 const [r, g, b] = channels(hex).map(value => {
  const srgb = value / 255;
  return srgb <= .04045 ? srgb / 12.92 : ((srgb + .055) / 1.055) ** 2.4;
 });
 return .2126 * r! + .7152 * g! + .0722 * b!;
}

function contrast(a: string, b: string) {
 const first = luminance(a);
 const second = luminance(b);
 return (Math.max(first, second) + .05) / (Math.min(first, second) + .05);
}

const color = z.string().trim().regex(/^#[\da-f]{6}$/i, 'Sisesta värv kujul #RRGGBB.').toLowerCase();
export const siteThemeSchema = z.object({
 primary: color, accent: color, background: color,
}).strict().superRefine(({ primary, background }, context) => {
 if (contrast(background, muted) < 4.5 || contrast(background, ink) < 4.5) {
  context.addIssue({ code: 'custom', path: ['background'], message: 'Vali heledam taust, et tekst oleks loetav.' });
 }
 if (contrast(primary, background) < 4.5 || contrast(primary, soft) < 4.5) {
  context.addIssue({ code: 'custom', path: ['primary'], message: 'Vali tumedam põhivärv, et lingid oleksid heledal taustal loetavad.' });
 }
});
export type SiteTheme = z.output<typeof siteThemeSchema>;

function shade(hex: string, toward: number) {
 return '#' + channels(hex).map(value => Math.round(value * .9 + toward * .1).toString(16).padStart(2, '0')).join('');
}

export function siteThemeStyle({ primary, accent, background }: SiteTheme) {
 const accentText = contrast(accent, ink) >= 4.5 ? ink : contrast(accent, white) >= 4.5 ? white : black;
 const darker = accent === defaultSiteTheme.accent ? '#ebd94b' : shade(accent, 0);
 const hover = darker !== accent && contrast(darker, accentText) >= 4.5 ? darker : shade(accent, 255);
 return {
  '--petrol': primary,
  '--accent': accent,
  '--accent-hover': hover,
  '--bg': background,
  '--on-accent': accentText,
  '--highlight-on-primary': contrast(primary, accent) >= 4.5 ? accent : white,
 };
}
