import type { Metadata } from "next";
import { Inter } from "next/font/google";
import type { ReactNode } from "react";
import { SiteNav } from "../components/SiteNav";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap", axes: ["opsz"] });

export const metadata: Metadata = {
  title: { default: "Anchorline pilot", template: "%s | Anchorline pilot" },
  description: "Live results of Anchorline Capital's news-driven paper-trading pilot. Prices are real, the money is not.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="flex min-h-dvh flex-col overflow-x-clip font-sans">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10 focus:rounded-md focus:bg-surface focus:px-4 focus:py-2">Skip to content</a>
        <p className="bg-caution-wash px-5 py-2 text-center text-sm font-medium text-caution">Paper trading pilot · prices real, money not</p>
        <header className="on-hull bg-hull text-white">
          <SiteNav />
        </header>
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">{children}</main>
        <footer className="mx-auto w-full max-w-6xl px-4 pb-10 text-sm text-muted sm:px-6">Paper trading only. Not investment advice.</footer>
      </body>
    </html>
  );
}
