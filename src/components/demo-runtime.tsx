"use client";

import { installDemoRuntime } from "@/demo/client";

// Patch `window.fetch` as soon as the client bundle evaluates, before any
// component effect can request an API route that has no server in static builds.
if (process.env.NEXT_PUBLIC_DEMO_MODE === "1" && typeof window !== "undefined") {
  installDemoRuntime();
}

/**
 * Mounted by the root layout in every build. When the app is built with
 * DEMO_MODE it installs the browser-side API mock so the static demo works
 * without a server, and shows a small note about the sample data.
 */
export function DemoRuntime() {
  if (process.env.NEXT_PUBLIC_DEMO_MODE !== "1") return null;

  return (
    <div
      role="status"
      className="pointer-events-none fixed bottom-3 right-3 z-50 rounded-full border border-border bg-card/95 px-3 py-1.5 text-xs text-muted-foreground shadow-sm"
    >
      Static demo · sample data resets on reload
    </div>
  );
}
