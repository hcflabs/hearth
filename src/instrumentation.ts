export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { loadBuiltInTemplates } = await import(
      "@/server/services/inventory/templates"
    );
    loadBuiltInTemplates();
    const { ensureInitialAdmin } = await import("@/server/auth/bootstrap");
    await ensureInitialAdmin();
  }
}
