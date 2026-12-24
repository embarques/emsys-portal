const path = require('path');

function normalizeApiBaseUrl(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Keep Playwright's dev build isolated from a developer's running app.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // Allows your phone to load Next.js dev assets from your Mac/PC on the LAN.
  // Add your current LAN IP here if it changes.
  allowedDevOrigins: [
    '10.1.5.142',
    '10.1.10.173',
    '10.1.5.142:3000',
    '192.168.1.60',
    '192.168.1.60:3000',
    'localhost',
    'localhost:3000',
    '127.0.0.1',
    '127.0.0.1:3000',
    '127.0.0.1:3100',
  ],

  async redirects() {
    return [
      ...(process.env.NEXT_PUBLIC_COMPLAINTS_ENABLED === 'true'
        ? []
        : [{ source: '/complaints', destination: '/', permanent: false }]),
      {
        source: '/orders',
        destination: '/appointments',
        permanent: true,
      },
      {
        source: '/orders/map',
        destination: '/appointments/map',
        permanent: true,
      },
      {
        source: '/pickup-routes',
        destination: '/daily-routes',
        permanent: true,
      },
      {
        source: '/appointment-routes',
        destination: '/daily-routes',
        permanent: true,
      },
      {
        source: '/delivery-routes',
        destination: '/daily-routes',
        permanent: true,
      },
    ];
  },

  async rewrites() {
    const apiBase =
      normalizeApiBaseUrl(process.env.NEXT_PUBLIC_API_BASE_URL) ||
      'https://api-dev.embarqueros.com/v1';

    return [
      {
        source: '/api/proxy/:path*',
        destination: `${apiBase}/:path*`,
      },
    ];
  },

  // Prevents Next.js from selecting /Users/hectorm as the workspace root
  // when it finds another yarn.lock/package-lock.json above this project.
  outputFileTracingRoot: __dirname,
  output: 'standalone',
  turbopack: {
    root: __dirname,
  },
};

module.exports = nextConfig;
