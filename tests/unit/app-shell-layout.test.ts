import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const shell = readFileSync(
  join(__dirname, "..", "..", "src", "components", "app-shell.tsx"),
  "utf8",
);

it("pins the desktop sidebar to the viewport while page content scrolls", () => {
  expect(shell).toMatch(
    /<aside className="[^"]*sticky top-0[^"]*h-dvh[^"]*lg:flex lg:flex-col"/,
  );
});

it("lets the sidebar navigation scroll independently when it overflows", () => {
  expect(shell).toMatch(
    /<nav aria-label="Main" className="[^"]*overflow-y-auto/,
  );
});
