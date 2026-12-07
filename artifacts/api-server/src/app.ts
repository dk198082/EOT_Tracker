import express, { type Express } from "express";
import path from "node:path";
import fs from "node:fs";
import cors from "cors";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import { authMiddleware } from "./middlewares/authMiddleware";
import router from "./routes";
import { logger } from "./lib/logger";
import { getTrustedOrigins } from "./lib/trustedOrigins";

const app: Express = express();

// AZURE: Azure App Service/Container Apps sits behind a reverse proxy (TLS
// terminates there, not here). Without this, req.protocol/req.secure and the
// client IP used for logging/rate-limiting would be wrong.
app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

// Restrict credentialed CORS to an explicit exact-match allowlist.
// Never use substring/prefix/wildcard matching with credentials:true — a malicious
// host that happens to contain a trusted substring would otherwise be allowed.
const trustedOriginsSet = getTrustedOrigins();

app.use(
  cors({
    credentials: true,
    origin: (origin, callback) => {
      // Allow requests with no Origin header (same-origin / server-to-server)
      // and exact members of the allowlist only.
      if (!origin || trustedOriginsSet.has(origin)) {
        callback(null, true);
      } else {
        callback(new Error(`CORS: origin '${origin}' is not in the allowed list`));
      }
    },
  }),
);
app.use(cookieParser());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(authMiddleware);

app.use("/api", router);
// AZURE: no router mounted above 404s an unmatched path itself, so without
// this, an unknown /api/* path would fall through into the SPA static
// fallback below (once STATIC_DIR serving is added for Azure) and wrongly
// return 200 with index.html instead of 404.
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found" });
});

// AZURE: in the single-container deployment the built SPA is served by this
// same process. STATIC_DIR is only set in that deployment; locally/on
// Replit the frontend is served by its own dev server, so this block is a
// no-op there.
const staticDir = process.env.STATIC_DIR;
if (staticDir) {
  const indexHtml = path.join(staticDir, "index.html");
  if (!fs.existsSync(indexHtml)) {
    throw new Error(`STATIC_DIR is set but "${indexHtml}" does not exist. Did the frontend build run?`);
  }
  app.use(express.static(staticDir));
  // AZURE: this app uses Express 5 (path-to-regexp v8), which rejects a bare
  // "*" wildcard route ("Missing parameter name") — it must be named.
  app.get("/*splat", (_req, res) => {
    res.sendFile(indexHtml);
  });
}

export default app;
