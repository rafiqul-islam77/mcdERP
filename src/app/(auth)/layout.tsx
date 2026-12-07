import type { Metadata } from 'next'
import { AuthTopBrand, AuthFooter } from './_components/auth-top-brand'

export const metadata: Metadata = {
  title: 'Sign In',
}

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="min-h-screen bg-surface flex flex-col items-center justify-center p-4">
      {/* Company branding (hidden on /login to avoid duplicate header) */}
      <AuthTopBrand />

      {/* Auth card */}
      <div className="w-full max-w-sm relative z-10">
        {children}
      </div>

      {/* Footer */}
      <AuthFooter year={new Date().getFullYear()} />
    </div>
  )
}
