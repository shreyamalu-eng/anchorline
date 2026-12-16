import type { Metadata } from "next";
import { IBM_Plex_Mono, Inter } from "next/font/google";
import type { ReactNode } from "react";
import { SiteNav } from "../components/SiteNav";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-plex-mono", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Anchorline pilot", template: "%s | Anchorline pilot" },
  description: "Live results of Anchorline Capital's news-driven paper-trading pilot. Prices are real, the money is not.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable}`}>
      <body className="min-h-dvh overflow-x-clip font-sans lg:flex">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-4 focus:py-2">Skip to content</a>
        <SiteNav />
        <div className="flex min-w-0 flex-1 flex-col">
          <main id="main" className="mx-auto w-full max-w-[1240px] flex-1 px-4 pb-12 pt-6 sm:px-8 sm:pt-8">{children}</main>
          <footer className="mx-auto w-full max-w-[1240px] border-t border-line px-4 py-6 text-xs text-muted sm:px-8">Anchorline Capital pilot · Paper trading only · Not investment advice</footer>
        </div>
      </body>
    </html>
  );
}
