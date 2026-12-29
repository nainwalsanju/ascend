import type { Metadata, Viewport } from "next";
import { Inter, Instrument_Serif } from "next/font/google";
import "./globals.css";

const text = Inter({ variable: "--font-body", subsets: ["latin"], display:"swap" });
const head = Instrument_Serif({variable:"--font-accent", subsets:["latin"],weight:"400",style:"italic",display:"swap"});

const description = "Find jobs that match your skills, prepare applications and track replies through to interview. Hiring teams can post roles and meet interested candidates.";

export const metadata: Metadata = {
  metadataBase: new URL("https://ascendjobs.vercel.app"),
  title: { default: "Ascend | Job search and application tracker", template: "%s | Ascend" },
  description,
  openGraph: { title: "Ascend", description, type: "website", siteName: "Ascend" },
};

export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ffffff" }, { media: "(prefers-color-scheme: dark)", color: "#141422" }],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${text.variable} ${head.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">{children}</body>
    </html>
  );
}
