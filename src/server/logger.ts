import pino from "pino";
import { config } from "@/server/config";

export const logger = pino({
  level: config.NODE_ENV === "production" ? "info" : "debug",
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "res.headers.set-cookie",
      "authorization",
      "cookie",
    ],
    censor: "[REDACTED]",
  },
});
