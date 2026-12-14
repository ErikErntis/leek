import { readFile } from 'node:fs/promises';
import { ImageResponse } from 'next/og';

export const alt = 'Loode24 — Koos kasvab Loode-Eesti';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function Image() {
  const logo = await readFile(new URL('./icon.png', import.meta.url));

  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', background: '#faf9f5', color: '#073b4c', display: 'flex', flexDirection: 'column', padding: 75, justifyContent: 'space-between' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 48, fontWeight: 700 }}>
        <img src={`data:image/png;base64,${logo.toString('base64')}`} width={64} height={64} alt="" />
        Loode24
      </div>
      <div style={{ display: 'flex', fontSize: 86, fontWeight: 700, lineHeight: 1.1, letterSpacing: -4 }}>Koos kasvab<br />Loode-Eesti.</div>
      <div style={{ display: 'flex', fontSize: 24, color: '#005b63' }}>Kohalikud ettevõtted. Suured võimalused.</div>
    </div>,
    size,
  );
}
