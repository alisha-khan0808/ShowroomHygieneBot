import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["sharp", "pg", "@electric-sql/pglite"],
  poweredByHeader: false,
  async headers() {
    return [
      {
        // Capture and evidence pages carry bearer tokens in the path: never cache, never index.
        source: "/(capture|evidence)/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store, max-age=0" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};

export default nextConfig;
