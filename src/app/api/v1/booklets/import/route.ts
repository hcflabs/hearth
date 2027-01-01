import { getActor } from "@/server/auth/actor";
import { config } from "@/server/config";
import { ValidationError } from "@/server/http/errors";
import { apiHandler } from "@/server/http/api";
import { jsonOk, requireActor } from "@/server/http/response";
import { importBookletAsNewHouse } from "@/server/services/bookletImport";

export const POST = apiHandler(
  async (request: Request) => {
    const actor = await getActor(request);
    requireActor(actor);

    const maxBytes = config.MAX_UPLOAD_MB * 1024 * 1024;
    const declaredLength = request.headers.get("content-length");
    if (declaredLength && Number(declaredLength) > maxBytes) {
      throw new ValidationError(
        `That booklet file is too large. Keep it under ${config.MAX_UPLOAD_MB} MB.`,
        { file: [`Maximum size is ${config.MAX_UPLOAD_MB} MB.`] },
      );
    }

    let text: string;
    try {
      text = await request.text();
    } catch {
      throw new ValidationError("That booklet file couldn't be read.");
    }
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      throw new ValidationError(
        `That booklet file is too large. Keep it under ${config.MAX_UPLOAD_MB} MB.`,
        { file: [`Maximum size is ${config.MAX_UPLOAD_MB} MB.`] },
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new ValidationError("The booklet file must be valid JSON.");
    }

    const result = await importBookletAsNewHouse(actor, parsed);
    return jsonOk({ property: result.property, counts: result.counts }, 201);
  },
  { rateLimit: { limit: 10, windowMs: 60_000 } },
);
