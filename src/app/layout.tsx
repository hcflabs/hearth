import type { Metadata } from "next";
import type { ReactNode } from "react";
import { DM_Sans, Fraunces } from "next/font/google";
import { cn } from "@/lib/utils";
import { themeInitScript } from "@/lib/theme";
import { DemoRuntime } from "@/components/demo-runtime";
import { ThemeProvider } from "@/components/theme-provider";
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
      data-theme="hearth"
      suppressHydrationWarning
      className={cn("font-sans", dmSans.variable, fraunces.variable)}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <ThemeProvider>
          {children}
          <DemoRuntime />
        </ThemeProvider>
      </body>
    </html>
  );
}
