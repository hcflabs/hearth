import { z } from "zod";

const navIdSchema = z.string().max(64);
const navIdListSchema = z.array(navIdSchema).max(50);

/** Shape check for a sidebar layout sent by the browser. Unknown ids are
 * dropped later by `normalizeNavLayout`, not rejected here, so a stale tab can
 * still save. */
export const navLayoutSchema = z.object({
  version: z.literal(1),
  pinned: navIdListSchema,
  order: navIdListSchema,
  hidden: navIdListSchema,
});
