import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    // Integration tests share one Postgres database; run files serially.
    fileParallelism: false,
    include: ["tests/**/*.test.{ts,tsx}"],
    env: {
      DATABASE_URL: "postgresql://hearth:hearth@localhost:5432/hearth_test",
      BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-test",
      BETTER_AUTH_URL: "http://localhost:3000",
      INITIAL_ADMIN_EMAIL: "admin@hearth.test",
      INITIAL_ADMIN_PASSWORD: "hearth-admin-password",
      UPLOAD_DIR: "/tmp/hearth-test-uploads",
    },
  },
});
