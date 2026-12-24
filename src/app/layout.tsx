import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import * as React from 'react'
import './globals.css'
import { GlobalProgressBar } from '@/components/ui/progress-bar'
import { ServiceWorkerRegistrar } from '@/components/pwa/service-worker-registrar'

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
})

export const viewport: Viewport = {
  themeColor: '#0f172a',
}

export const metadata: Metadata = {
  title: {
    default: 'GMS MCD ERP',
    template: '%s | GMS MCD ERP',
  },
  description: 'GMS MCD Enterprise Resource Planning System',
  applicationName: 'GMS MCD ERP',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'GMS MCD ERP',
  },
  icons: {
    icon: [
      { url: '/logo.webp', type: 'image/webp' },
      { url: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: ['/logo.webp'],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <body className={`${inter.className} font-sans antialiased bg-surface text-ink`}>
        <React.Suspense fallback={null}>
          <GlobalProgressBar />
        </React.Suspense>
        <ServiceWorkerRegistrar />
        {children}
      </body>
    </html>
  )
}
