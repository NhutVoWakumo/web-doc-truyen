import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Required when the browser-control extension opens the local app by IP.
  allowedDevOrigins: ["127.0.0.1", "localhost"],
};

export default nextConfig;
