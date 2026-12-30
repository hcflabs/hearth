import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    include: ["tests/**/*.test.{ts,tsx}"],
    env: {
      DATABASE_URL: "postgresql://hearth:hearth@localhost:5432/hearth_test",
      BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-test",
      BETTER_AUTH_URL: "http://localhost:3000",
      INITIAL_ADMIN_EMAIL: "admin@hearth.test",
      INITIAL_ADMIN_PASSWORD: "hearth-admin-password",
    },
  },
});
