import type { Metadata, Viewport } from "next";
import { Barlow, Barlow_Semi_Condensed } from "next/font/google";
import "./globals.css";

const text = Barlow({ variable: "--font-barlow", subsets: ["latin"], weight: ["400", "500", "600"], display: "swap" });
const head = Barlow_Semi_Condensed({ variable: "--font-barlow-semi", subsets: ["latin"], weight: ["600"], display: "swap" });

const description = "Open jobs in every kind of work that you can take from where you live, matched to your resume. Companies post jobs and find people who fit.";

export const metadata: Metadata = {
  metadataBase: new URL("https://ascendjobs.vercel.app"),
  title: { default: "Ascend: jobs you can really take", template: "%s | Ascend" },
  description,
  openGraph: { title: "Ascend", description, type: "website", siteName: "Ascend" },
};

export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ffffff" }, { media: "(prefers-color-scheme: dark)", color: "#0e1b21" }],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${text.variable} ${head.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">{children}</body>
    </html>
  );
}
