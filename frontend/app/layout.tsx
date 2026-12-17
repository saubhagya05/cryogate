import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Noto_Sans_Devanagari } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono-face", display: "swap" });
const hindi = Noto_Sans_Devanagari({ subsets: ["devanagari"], weight: ["400", "600"], variable: "--font-hindi", display: "swap" });

export const metadata: Metadata = {
  title: "CryoGate · Did the vaccines survive the cold night?",
  description:
    "Logger to verdict in minutes: physics-based freeze triage for vaccine shipments, a camera-read WHO Shake Test, and a Cedar safety wall no AI can cross.",
  icons: { icon: "/favicon.svg" },
};

export const viewport: Viewport = { themeColor: "#03060b" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable} ${hindi.variable}`}>
      <body>{children}</body>
    </html>
  );
}
