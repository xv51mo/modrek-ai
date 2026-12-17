import type {Metadata} from 'next';
import '@fontsource/cairo/arabic-400.css';
import '@fontsource/cairo/arabic-700.css';
import './globals.css';
export const metadata: Metadata = {title:'WATAD Studio | وتد تك',description:'One idea. One finished video. An AI-powered production studio.'};
export default function Layout({children}:{children:React.ReactNode}) {
 return <html lang="ar" dir="rtl"><body>{children}</body></html>;
}
