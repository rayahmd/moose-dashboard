import type { Metadata, Viewport } from "next";
import { Dela_Gothic_One, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import Shell from "@/components/Shell";

const dela = Dela_Gothic_One({ weight: "400", subsets: ["latin"], variable: "--font-dela", display: "swap" });
const jakarta = Plus_Jakarta_Sans({ weight: ["400", "500", "600", "700", "800"], subsets: ["latin"], variable: "--font-jakarta", display: "swap" });

export const metadata: Metadata = {
  title: "MOOSE · Dashboard Kesegaran Susu",
  description: "Milk Odor Online Sensing Engine — pemantauan kesegaran susu berbasis e-nose",
};

export const viewport: Viewport = { themeColor: "#3D3F91", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" className={`${dela.variable} ${jakarta.variable}`}>
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
