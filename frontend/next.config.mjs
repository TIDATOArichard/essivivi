/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  reactStrictMode: false,
  transpilePackages: ["three"],
  eslint: {
    ignoreDuringBuilds: false,
  },
};

export default nextConfig;
