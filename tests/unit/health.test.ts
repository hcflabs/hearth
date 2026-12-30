import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/db", () => ({
  db: { execute: vi.fn() },
}));

vi.mock("@/server/logger", () => ({
  logger: { error: vi.fn() },
}));

import { GET } from "@/app/api/health/route";
import { db } from "@/server/db";
import { logger } from "@/server/logger";

const request = new Request("http://localhost/api/health");

describe("GET /api/health", () => {
  beforeEach(() => {
    vi.mocked(db.execute).mockReset();
    vi.mocked(logger.error).mockReset();
  });

  it("returns ok when the database responds", async () => {
    vi.mocked(db.execute).mockResolvedValue({ rows: [{ "?column?": 1 }] } as never);

    const response = await GET(request);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "ok", db: "up" });
    expect(db.execute).toHaveBeenCalledTimes(1);
  });

  it("returns degraded when the database is unreachable", async () => {
    vi.mocked(db.execute).mockRejectedValue(new Error("connection refused"));

    const response = await GET(request);

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ status: "degraded", db: "down" });
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});
