/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    serverComponentsExternalPackages: ['unpdf', 'pdfjs-dist'],
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
