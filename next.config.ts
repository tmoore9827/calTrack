import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Static export for Capacitor iOS builds (set NEXT_OUTPUT=export)
  // Vercel builds use the default (no export) for full SSR/ISR support
  ...(process.env.NEXT_OUTPUT === "export" ? { output: "export" } : {}),
};

export default nextConfig;
