import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { AppShell } from "@/components/app-shell";
import { AboutPanel } from "@/components/settings/about-panel";

vi.mock("next/navigation", () => ({
  usePathname: () => "/settings",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

it("keeps GitHub links out of the sidebar while preserving their new homes", () => {
  const html = renderToStaticMarkup(
    <AppShell
      actor={{ name: "Test resident", email: "resident@example.test", isAdmin: false }}
      properties={[]}
    >
      <AboutPanel />
    </AppShell>,
  );
  const sidebar = html.slice(html.indexOf("<aside"), html.indexOf("</aside>"));
  const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
  const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));

  expect(sidebar).toContain("Settings");
  expect(sidebar).not.toContain("GitHub");
  expect(sidebar).not.toContain("github.com");
  expect(header).toContain('href="https://github.com/hcflabs/hearth"');
  expect(main).toContain('href="https://github.com/hcflabs/hearth/issues"');
  expect(main).toContain('href="https://github.com/hcflabs/hearth/issues/new?');
});
