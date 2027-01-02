import { expect, it } from "vitest";
import nextConfig from "../../next.config";

it("permanently redirects the old Places URLs to Admin", async () => {
  expect(typeof nextConfig.redirects).toBe("function");
  const redirects = await nextConfig.redirects!();
  expect(redirects).toEqual(
    expect.arrayContaining([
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
    ]),
  );
});