import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  /* config options here */
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  // El preview del sandbox llega por un dominio externo (gateway)
  allowedDevOrigins: ["*.space-z.ai", "*.z.ai"],
};

export default nextConfig;
