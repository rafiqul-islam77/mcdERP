import type { NextConfig } from 'next'

const APP_BUILD_ID = (
  process.env.VERCEL_DEPLOYMENT_ID ||
  process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ||
  process.env.NEXT_PUBLIC_APP_BUILD_ID ||
  process.env.npm_package_version ||
  '1.0.0'
).replace(/[^a-zA-Z0-9._-]/g, '')

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_APP_BUILD_ID: APP_BUILD_ID,
  },
  experimental: {
    serverActions: {
      allowedOrigins: ['localhost:3000'],
    },
  },
  // Ensure server-only modules never leak to client
  serverExternalPackages: [],
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-cache, no-store, must-revalidate',
          },
          {
            key: 'Service-Worker-Allowed',
            value: '/',
          },
        ],
      },
      {
        source: '/manifest.webmanifest',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=3600, stale-while-revalidate=86400',
          },
        ],
      },
    ]
  },
  async redirects() {
    return [
      {
        source: '/running-needle',
        destination: '/regular-needle/daily-report',
        permanent: true,
      },
      {
        source: '/running-needle/:path*',
        destination: '/regular-needle/:path*',
        permanent: true,
      },
    ]
  },
}

export default nextConfig
