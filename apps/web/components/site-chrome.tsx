'use client';

import type { CSSProperties, ReactNode } from 'react';
import { usePathname } from 'next/navigation';

/** One root document; portal routes render their own workspace navigation. */
export function SiteChrome({ children, header, footer, themeStyle }: {
  children: ReactNode;
  header: ReactNode;
  footer: ReactNode;
  themeStyle: CSSProperties & Record<`--${string}`, string>;
}) {
  const pathname = usePathname();
  const portal = pathname === '/portaal' || pathname.startsWith('/portaal/');
  if (portal) return <>{children}</>;
  return <div className="public-site" style={themeStyle}>{header}<main id="main">{children}</main>{footer}</div>;
}
