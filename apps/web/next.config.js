/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Which deploy this browser bundle came from, so an open tab can tell when
  // a newer version is live (see lib/appVersion.js).
  env: {
    NEXT_PUBLIC_BUILD_ID: process.env.VERCEL_GIT_COMMIT_SHA || 'dev',
  },
}

module.exports = nextConfig
