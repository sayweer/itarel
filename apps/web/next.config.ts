import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Açık anahtarlı OG/font dosyaları sunucu fonksiyonuna dahil edilsin.
  outputFileTracingIncludes: { "/l/[id]/opengraph-image": ["./assets/*.ttf"] },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Eski adresler yeni domaine kalıcı yönlenir; yol korunur, eski /l/<id> linkleri açılmaya devam eder.
  async redirects() {
    return ["itarel.vercel.app", "www.itarel.xyz"].map((host) => ({
      source: "/:path*",
      has: [{ type: "host" as const, value: host }],
      destination: "https://itarel.xyz/:path*",
      permanent: true,
    }));
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};

export default nextConfig;
