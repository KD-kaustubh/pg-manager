import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // a self-contained server bundle, only for the Docker image (set in the Dockerfile)
  output: process.env.STANDALONE ? "standalone" : undefined,
  experimental: {
    // tenant documents (up to 3 × 5 MB) are uploaded through a server action
    serverActions: { bodySizeLimit: "16mb" },
  },
};

export default nextConfig;
