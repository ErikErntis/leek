import type { Metadata } from 'next';
import '@leek/ui/styles.css';
import './admin.css';
export const metadata: Metadata={title:{default:'Loode24 halduskeskond | Loode24',template:'%s | Loode24'},robots:{index:false,follow:false}};
export const dynamic='force-dynamic';
export default function Layout({children}:{children:React.ReactNode}){return <html lang="et"><body>{children}</body></html>;}
