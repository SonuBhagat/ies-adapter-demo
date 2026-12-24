const path = require('node:path');

/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    externalDir: true
  },
  turbopack: {
    root: path.join(__dirname, '..')
  },
  outputFileTracingRoot: path.join(__dirname, '..')
};

module.exports = nextConfig;
