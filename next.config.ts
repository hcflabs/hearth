import type { NextConfig } from "next";

/**
 * Static (GitHub Pages) builds are enabled with STATIC_EXPORT=1 and a DEMO_MODE
 * flag. They reuse the same app/UI, but render every page from the bundled
 * demo dataset at build time and emit a plain directory of HTML/CSS/JS under
 * `out/`. BASE_PATH sets the project-site subpath (e.g. `/hearth`), so nothing
 * is hard-coded to a particular repository name.
 */
function normalizeBasePath(value: string | undefined): string {
  const trimmed = (value ?? "").trim();
  if (!trimmed || trimmed === "/") return "";
  const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return withLeading.replace(/\/+$/, "");
}

const staticExport = process.env.STATIC_EXPORT === "1";
const demoMode = process.env.DEMO_MODE === "true" || process.env.DEMO_MODE === "1";
const basePath = normalizeBasePath(process.env.BASE_PATH || "/hearth");

const nextConfig: NextConfig = {
  cacheComponents: staticExport ? false : true,
  partialPrefetching: staticExport ? false : true,
  env: {
    NEXT_PUBLIC_DEMO_MODE: demoMode ? "1" : "0",
    NEXT_PUBLIC_BASE_PATH: staticExport ? basePath : "",
  },
  ...(staticExport
    ? {
        output: "export" as const,
        basePath,
        trailingSlash: true,
        images: { unoptimized: true },
        serverExternalPackages: ["@electric-sql/pglite"],
        // Static demo builds have no server, so the JSON API route handlers
        // (`route.ts`, plain `.ts`) are excluded. Pages and layouts are all
        // `.tsx`, so routing keeps working while the browser-side demo API
        // answers client fetches.
        pageExtensions: ["tsx"],
      }
    : {
        // Server builds emit a minimal standalone bundle for the production
        // container: .next/standalone/server.js plus only traced runtime deps.
        output: "standalone" as const,
        // pdfkit reads its standard-font metrics from disk at runtime, so it
        // must stay an external Node dependency instead of being bundled.
        serverExternalPackages: ["pdfkit"],
        // Places configuration moved under Admin; keep old bookmarks working.
        // Static exports do not support redirects(), so this is server-only.
        async redirects() {
          return [
            {
              source: "/properties",
              destination: "/admin/places",
              permanent: true,
            },
            {
              source: "/properties/:propertyId/settings",
              destination: "/admin/places/:propertyId",
              permanent: true,
            },
          ];
        },
      }),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
