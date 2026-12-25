const path = require('node:path');

/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    externalDir: true
  },
  turbopack: {
    root: path.join(__dirname, '..')
  },
  outputFileTracingRoot: path.join(__dirname, '..'),
  async rewrites() {
    return [
      {
        source: '/.well-known/did.json',
        destination: '/api/verify'
      }
    ];
  }
};

module.exports = nextConfig;
