import path from "path";
import fs from "fs";
import express, { type Express } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import { authMiddleware } from "./middlewares/authMiddleware";
import router from "./routes";
import { logger } from "./lib/logger";
import { getTrustedOrigins } from "./lib/trustedOrigins";

const app: Express = express();

// Azure App Service / Container Apps sit behind a reverse proxy; trust the first
// hop so req.secure, req.ip and cookie "secure" handling behave correctly.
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
        callback(null, false);
      }
    },
  }),
);
app.use(cookieParser());
// Attachment uploads arrive as the raw file and are streamed to Azure Blob Storage,
// so the JSON and form parsers must leave those requests alone.
const isFileUpload = (req: express.Request) => req.method === "PUT" && /^\/api\/storage\/uploads\/[^/]+$/.test(req.path);
const jsonParser = express.json();
const formParser = express.urlencoded({ extended: true });
app.use((req, res, next) => (isFileUpload(req) ? next() : jsonParser(req, res, next)));
app.use((req, res, next) => (isFileUpload(req) ? next() : formParser(req, res, next)));
app.use(authMiddleware);

// --------------------------------------------------
// 2. API AUTHENTICATION
// --------------------------------------------------
// Session lookup applies only to API requests.

app.use("/api", authMiddleware);

// --------------------------------------------------
// 3. API ROUTES
// --------------------------------------------------

app.use("/api", router);

// Return proper 404 for unknown API routes.
app.use("/api", (_req, res) => {
  res.status(404).json({
    error: "Not found",
  });
});

// Single-container Azure deployment: serve the built SPA for everything else.
// STATIC_DIR is only set in the production container image (see Dockerfile);
// in local/dev the Vite dev server handles the frontend instead.
const staticDir = process.env.STATIC_DIR;
if (staticDir) {
  const indexHtml = path.join(staticDir, "index.html");
  if (!fs.existsSync(indexHtml)) {
    throw new Error(`STATIC_DIR is set but ${indexHtml} does not exist`);
  }
  app.use(express.static(staticDir));
      // --------------------------------------------------
    // 4. FRONTEND SPA FALLBACK
    // --------------------------------------------------
    // React routes are handled by the frontend application.

    if (indexHtml) {
      app.get("/*splat", (_req, res) => {
        res.sendFile(indexHtml!);
      });
    }

}

export default app;
