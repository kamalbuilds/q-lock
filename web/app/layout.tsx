import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk, IBM_Plex_Mono } from "next/font/google";
import { ConnectDialog } from "./components/connect";
import { Toaster } from "./components/toast";
import "./globals.css";

// the metric-matched fallback draws the small count in $0.0₄1481 far too low, so those digits come from the system font
const hanken = Hanken_Grotesk({ variable: "--font-hanken", subsets: ["latin"], adjustFontFallback: false });
const plexMono = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin"], weight: ["500"] });

const description = "See how much of any X Layer coin is locked, when it unlocks, and what opens the lock. Lock your own supply with a post-quantum key.";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://qlock-xlayer.vercel.app"),
  title: { default: "Q-Lock: can the dev dump?", template: "%s | Q-Lock" },
  description,
  icons: { icon: "/icon.svg" },
  openGraph: { siteName: "Q-Lock", type: "website" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { themeColor: "#090a0c", colorScheme: "dark" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${hanken.variable} ${plexMono.variable}`}>
      <body className="flex flex-col pb-[calc(56px+env(safe-area-inset-bottom))] md:pb-0 lg:pb-8">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-control focus:bg-ice focus:px-4 focus:py-2 focus:text-ice-ink">
          Skip to content
        </a>
        {children}
        <ConnectDialog />
        <Toaster />
      </body>
    </html>
  );
}
