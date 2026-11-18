import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // tenant documents (up to 3 × 5 MB) are uploaded through a server action
    serverActions: { bodySizeLimit: "16mb" },
  },
};

export default nextConfig;
