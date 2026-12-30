import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

const css = read("src/app/globals.css");
const layout = read("src/app/layout.tsx");
const page = read("src/app/page.tsx");
const components = read("components.json");
const badge = read("src/components/ui/badge.tsx");
const table = read("src/components/ui/table.tsx");
const button = read("src/components/ui/button.tsx");

function block(selector: string) {
  const start = css.indexOf(`${selector} {`);
  const end = css.indexOf("\n}", start);
  return css.slice(start, end);
}

const rootBlock = block(":root");
const darkBlock = block(".dark");

function oklch(token: string): [number, number, number] {
  const m = token.match(/oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/);
  if (!m) throw new Error(`No oklch triple in ${token}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function token(b: string, name: string): string {
  const m = b.match(new RegExp(`${name}:\\s*([^;]+);`));
  if (!m) throw new Error(`Missing ${name}`);
  return m[1].trim();
}

function toSrgb([L, C, h]: [number, number, number]): [number, number, number] {
  const hr = (h * Math.PI) / 180;
  const a = C * Math.cos(hr);
  const b = C * Math.sin(hr);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  const gamma = (x: number) => {
    const c = Math.min(1, Math.max(0, x));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  };
  return [gamma(r), gamma(g), gamma(bl)];
}

function luminance(token: string): number {
  const [r, g, b] = toSrgb(oklch(token));
  const lin = (c: number) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const required = [
  "--background",
  "--foreground",
  "--card",
  "--card-foreground",
  "--popover",
  "--popover-foreground",
  "--primary",
  "--primary-foreground",
  "--secondary",
  "--secondary-foreground",
  "--muted",
  "--muted-foreground",
  "--accent",
  "--accent-foreground",
  "--destructive",
  "--destructive-foreground",
  "--border",
  "--input",
  "--ring",
  "--radius",
  "--chart-1",
  "--chart-2",
  "--chart-3",
  "--chart-4",
  "--chart-5",
  "--sidebar",
  "--sidebar-foreground",
  "--sidebar-primary",
  "--sidebar-primary-foreground",
  "--sidebar-accent",
  "--sidebar-accent-foreground",
  "--sidebar-border",
  "--sidebar-ring",
  "--success",
  "--warning",
  "--info",
];

describe("Hearth warm theme tokens", () => {
  it("defines every required token in :root and .dark", () => {
    for (const name of required) {
      expect(rootBlock, `:root missing ${name}`).toContain(`${name}:`);
      if (name !== "--radius") {
        expect(darkBlock, `.dark missing ${name}`).toContain(`${name}:`);
      }
    }
  });

  it("uses the warm cream/clay values and soft radius instead of shadcn neutral", () => {
    expect(token(rootBlock, "--background")).toBe("oklch(0.985 0.012 85)");
    expect(token(rootBlock, "--foreground")).toBe("oklch(0.26 0.025 55)");
    expect(token(rootBlock, "--primary")).toBe("oklch(0.52 0.13 42)");
    expect(token(rootBlock, "--radius")).toBe("0.75rem");
    expect(token(darkBlock, "--background")).toBe("oklch(0.20 0.018 55)");
    expect(css).not.toMatch(/--background:\s*oklch\(\s*1\s+0\s+0\s*\)/);
    expect(css).not.toMatch(/--primary:\s*oklch\(\s*0\.\d+\s+0\s+0\s*\)/);
  });

  it("keeps the warm five-step chart ramp", () => {
    expect(token(rootBlock, "--chart-1")).toBe("oklch(0.58 0.14 42)");
    expect(token(rootBlock, "--chart-2")).toBe("oklch(0.60 0.13 72)");
    expect(token(rootBlock, "--chart-3")).toBe("oklch(0.55 0.07 125)");
    expect(token(rootBlock, "--chart-4")).toBe("oklch(0.55 0.06 200)");
    expect(token(rootBlock, "--chart-5")).toBe("oklch(0.60 0.09 15)");
    for (let i = 1; i <= 5; i += 1) {
      expect(
        oklch(token(darkBlock, `--chart-${i}`))[0] -
          oklch(token(rootBlock, `--chart-${i}`))[0],
      ).toBeCloseTo(0.12, 2);
    }
  });

  it("meets WCAG AA (4.5:1 body, 3:1 graphics) for light text pairs", () => {
    const pairs: [string, string, number][] = [
      ["--foreground", "--background", 4.5],
      ["--foreground", "--card", 4.5],
      ["--muted-foreground", "--background", 4.5],
      ["--muted-foreground", "--card", 4.5],
      ["--muted-foreground", "--muted", 4.5],
      ["--primary-foreground", "--primary", 4.5],
      ["--destructive", "--background", 4.5],
      ["--destructive", "--card", 4.5],
      ["--accent-foreground", "--accent", 4.5],
      ["--sidebar-foreground", "--sidebar", 4.5],
      ["--success", "--card", 4.5],
      ["--warning", "--card", 4.5],
      ["--info", "--card", 4.5],
      ["--ring", "--background", 3],
      ["--ring", "--card", 3],
    ];
    for (const [fg, bg, min] of pairs) {
      expect(
        contrast(token(rootBlock, fg), token(rootBlock, bg)),
        `${fg} on ${bg}`,
      ).toBeGreaterThanOrEqual(min);
    }
  });

  it("meets WCAG AA (4.5:1 body, 3:1 graphics) for dark text pairs", () => {
    const pairs: [string, string, number][] = [
      ["--foreground", "--background", 4.5],
      ["--foreground", "--card", 4.5],
      ["--muted-foreground", "--background", 4.5],
      ["--muted-foreground", "--card", 4.5],
      ["--muted-foreground", "--muted", 4.5],
      ["--primary-foreground", "--primary", 4.5],
      ["--destructive", "--background", 4.5],
      ["--destructive", "--card", 4.5],
      ["--destructive", "--secondary", 4.5],
      ["--accent-foreground", "--accent", 4.5],
      ["--sidebar-foreground", "--sidebar", 4.5],
      ["--success", "--card", 4.5],
      ["--warning", "--card", 4.5],
      ["--info", "--card", 4.5],
      ["--ring", "--background", 3],
      ["--ring", "--card", 3],
    ];
    for (const [fg, bg, min] of pairs) {
      expect(
        contrast(token(darkBlock, fg), token(darkBlock, bg)),
        `${fg} on ${bg}`,
      ).toBeGreaterThanOrEqual(min);
    }
  });
});

describe("Hearth typography and shell", () => {
  it("loads Fraunces and DM Sans through next/font and maps heading/sans tokens", () => {
    expect(layout).toContain('from "next/font/google"');
    expect(layout).toMatch(/Fraunces\(/);
    expect(layout).toMatch(/DM_Sans\(/);
    expect(layout).toContain('variable: "--font-display"');
    expect(layout).toContain('variable: "--font-body"');
    expect(css).toContain("--font-heading: var(--font-display)");
    expect(css).toContain("--font-sans: var(--font-body)");
    expect(css).toMatch(/h1,\s*h2,\s*h3\s*\{[^}]*font-family:\s*var\(--font-heading\)/);
  });

  it("derives the metadata title from NEXT_PUBLIC_APP_NAME with Hearth default", () => {
    expect(layout).toContain('process.env.NEXT_PUBLIC_APP_NAME || "Hearth"');
    expect(layout).toMatch(/title:\s*appName/);
  });

  it("renders a calm warm welcome card instead of Hello world", () => {
    expect(page).not.toContain("Hello world");
    expect(page).toContain("Welcome home.");
    expect(page).toContain("bg-card");
    expect((page.match(/buttonVariants\(/g) ?? []).length).toBe(1);
  });

  it("keeps shadcn on the stone base colour", () => {
    expect(components).toContain('"baseColor": "stone"');
  });

  it("ships soft-tinted badges, terracotta focus rings, and warm table hover", () => {
    expect(badge).toContain("bg-primary/10 text-primary");
    expect(badge).toContain("success:");
    expect(badge).toContain("warning:");
    expect(badge).toContain("info:");
    expect(button).toContain("focus-visible:ring-ring");
    expect(button).not.toContain("focus-visible:ring-ring/50");
    expect(table).toContain("hover:bg-accent/50");
  });
});
