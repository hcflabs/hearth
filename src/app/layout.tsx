import type { Metadata } from "next";
import type { ReactNode } from "react";
import { DM_Sans, Fraunces } from "next/font/google";
import { cn } from "@/lib/utils";
import { DemoRuntime } from "@/components/demo-runtime";
import "./globals.css";

const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

const dmSans = DM_Sans({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
});

const appName = process.env.NEXT_PUBLIC_APP_NAME || "Hearth";

export const metadata: Metadata = {
  title: appName,
  description:
    "A warm, simple home for everything your household owns, cares for, and works on.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={cn("font-sans", dmSans.variable, fraunces.variable)}
    >
      <body>
        {children}
        <DemoRuntime />
      </body>
    </html>
  );
}
