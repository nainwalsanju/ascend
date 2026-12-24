import type { Metadata, Viewport } from "next";
import { Barlow, Barlow_Semi_Condensed } from "next/font/google";
import "./globals.css";

const text = Barlow({ variable: "--font-barlow", subsets: ["latin"], weight: ["400", "500", "600"], display: "swap" });
const head = Barlow_Semi_Condensed({ variable: "--font-barlow-semi", subsets: ["latin"], weight: ["600"], display: "swap" });

const description = "Ascend reads company job boards every day, shows the software jobs you can take from where you live, and gets your answers ready for each application form.";

export const metadata: Metadata = {
  metadataBase: new URL("https://ascendjobs.vercel.app"),
  title: { default: "Ascend: software jobs that fit you", template: "%s | Ascend" },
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
