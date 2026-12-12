import { networkInterfaces } from 'node:os';
import type { NextConfig } from 'next';

const config: NextConfig = {
  poweredByHeader: false,
  allowedDevOrigins: Object.values(networkInterfaces()).flat().flatMap((network) => {
    if (network?.family !== 'IPv4' || network.internal) return [];
    const privateAddress = /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(network.address);
    return privateAddress ? [network.address] : [];
  }),
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=()' },
      ],
    }];
  },
};

export default config;
