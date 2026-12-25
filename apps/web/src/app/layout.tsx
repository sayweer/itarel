import type { Metadata, Viewport } from "next";
import { Caveat, JetBrains_Mono, Poppins, Schibsted_Grotesk } from "next/font/google";
import { FooterSignature } from "@/components/footer-signature";
import { siteUrl } from "@/lib/config";
import { LANG_COOKIE } from "@/lib/i18n";
import "./globals.css";

const display = Poppins({ variable: "--font-display", subsets: ["latin", "latin-ext"], weight: ["700", "800", "900"], display: "swap" });
const sans = Schibsted_Grotesk({ variable: "--font-schibsted", subsets: ["latin", "latin-ext"], weight: ["500", "600", "700", "800", "900"], display: "swap" });
const mono = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin", "latin-ext"], display: "swap" });
// El yazısı: ana sayfadaki şema notları.
const hand = Caveat({ variable: "--font-caveat", subsets: ["latin", "latin-ext"], weight: "700", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: "itarel: links only your token holders can open", template: "%s · itarel" },
  description:
    "Share news, files and event details with your Stellar token community in one link. Everyone can see it; only wallets that hold your token can open it.",
};

export const viewport: Viewport = {
  themeColor: "#0e0e10",
};

// Kök düzen önbellekten sunulur; çerezi burada okumak her sayfayı dinamik yapardı. Bu yüzden
// `lang`, ilk boyamadan önce satır içi betikle konur: `pickLang` ile aynı sıra (çerez, yoksa
// tarayıcı dili). Dil değişince Header ve Tour günceller.
const setLang = `document.documentElement.lang=(document.cookie.match(/(?:^|; )${LANG_COOKIE}=(tr|en)(?:;|$)/)||[])[1]||(/^tr(-|$)/i.test(navigator.language)?"tr":"en")`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${display.variable} ${sans.variable} ${mono.variable} ${hand.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: setLang }} />
      </head>
      <body className="min-h-full flex flex-col">
        {children}
        <FooterSignature />
      </body>
    </html>
  );
}
