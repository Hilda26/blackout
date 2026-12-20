import type { Metadata } from "next";
import { Anybody, Familjen_Grotesk } from "next/font/google";
import "./globals.css";

const display = Anybody({ subsets: ["latin"], axes: ["wdth"], variable: "--display" });
const text = Familjen_Grotesk({ subsets: ["latin"], variable: "--text" });

export const metadata: Metadata = {
  title: "Blackout: calculators that work without power",
  description: "Ask for a calculator. Get an app, and a paper version you read with a ruler.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${text.variable}`}>
      <body>{children}</body>
    </html>
  );
}
