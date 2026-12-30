import type { NextConfig } from "next";
import path from "node:path";

// The web app imports the compiled suites from ../../dist, so the repo root
// is the tracing/turbopack root. On Vercel set Root Directory to apps/web
// and keep "Include files outside Root Directory" enabled (default for
// monorepos detected from the repo root lockfile).
const nextConfig: NextConfig = {
  turbopack: { root: path.join(__dirname, "..", "..") },
  outputFileTracingRoot: path.join(__dirname, "..", ".."),
};
export default nextConfig;
