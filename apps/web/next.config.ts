import type { NextConfig } from "next";

const dev = process.env.NODE_ENV === "development";
// Betik ve çerçeve kaynakları dar; bağlantılar yalnızca şifreli. Anahtar sunucularının
// adresleri zincirdeki kayıttan geldiği için connect-src tek tek sayılamıyor. Nonce,
// sayfaların önbellekten sunulmasını engellerdi; bu yüzden satır içi betiğe izin var.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' https: wss:${dev ? " http://localhost:* http://127.0.0.1:* ws://localhost:*" : ""}`,
  "frame-src https:",
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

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
          { key: "Content-Security-Policy", value: csp },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
