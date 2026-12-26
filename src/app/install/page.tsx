import type { Metadata } from 'next'
import { InstallPageClient } from '@/components/pwa/install-page-client'

export const metadata: Metadata = {
  title: 'Install App',
  description: 'Install GMS MCD ERP directly from your browser.',
}

export default function InstallPage() {
  return <InstallPageClient />
}
