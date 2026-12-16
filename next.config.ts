import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // better-sqlite3 is a native module loaded by the Node server, not bundled.
  serverExternalPackages: ["better-sqlite3"],
};

export default nextConfig;
