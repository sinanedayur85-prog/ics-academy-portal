import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { El_Messiri, Poppins } from 'next/font/google'
import './globals.css'

const elMessiri = El_Messiri({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-el-messiri',
  display: 'swap',
})

const poppins = Poppins({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700'],
  variable: '--font-poppins',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'ICS Academy Manhappatta — Unified Digital Campus',
  description:
    'A unified digital campus for ICS Academy Manhappatta. Students, class leaders, teachers and the principal sign in to one secure portal.',
  generator: 'v0.app',
  applicationName: 'ICS Academy',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'ICS Academy',
  },
  icons: {
    icon: '/icons/icon-192.png',
    apple: '/icons/apple-touch-icon.png',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  minimumScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  colorScheme: 'dark light',
  themeColor: '#000000',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className={`dark ${elMessiri.variable} ${poppins.variable}`} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var s=localStorage.getItem('ics-theme');var d=s?s==='dark':true;document.documentElement.classList.toggle('dark',d);var m=document.querySelector('meta[name="theme-color"]');if(m){m.setAttribute('content',d?'#000000':'#FFFFFF');}}catch(e){}function f(){try{var r=document.documentElement;if(!r||!window.getComputedStyle)return;var vw=Math.min(window.innerWidth||390,r.clientWidth||390);var b=vw<=340?14.5:vw<=380?15:16;var p=document.createElement('span');p.setAttribute('aria-hidden','true');p.style.cssText='position:fixed;left:-9999px;top:-9999px;visibility:hidden;pointer-events:none;font-size:16px!important;line-height:1!important;';p.textContent='M';r.appendChild(p);var mx=parseFloat(window.getComputedStyle(p).fontSize)||16;r.removeChild(p);var sc=mx/16;if(!isFinite(sc)||sc<0.75)sc=1;if(sc>2.25)sc=2.25;r.style.setProperty('font-size',(b/sc).toFixed(3)+'px','important');}catch(e){}}f();window.addEventListener('DOMContentLoaded',f,{passive:true});window.addEventListener('resize',f,{passive:true});window.addEventListener('orientationchange',f,{passive:true});window.addEventListener('pageshow',f,{passive:true});})();`,
          }}
        />
      </head>
      <body className="antialiased transition-colors duration-300">
        {children}
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
