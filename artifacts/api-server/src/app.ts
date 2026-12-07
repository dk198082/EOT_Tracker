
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

// Azure reverse proxy configuration.
app.set("trust proxy", 1);

// HTTP request logging.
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

// CORS configuration.
const trustedOriginsSet = getTrustedOrigins();

app.use(
  cors({
    credentials: true,
    origin: (origin, callback) => {
      if (!origin || trustedOriginsSet.has(origin)) {
        callback(null, true);
      } else {
        callback(
          new Error(
            `CORS: origin '${origin}' is not in the allowed list`,
          ),
        );
      }
    },
  }),
);

// Parse request cookies and bodies.
app.use(cookieParser());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// --------------------------------------------------
// 1. SERVE FRONTEND STATIC FILES
// --------------------------------------------------
// Static files must not trigger API session lookups.

const staticDir = process.env.STATIC_DIR;

let indexHtml: string | undefined;

if (staticDir) {
  indexHtml = path.join(staticDir, "index.html");

  if (!fs.existsSync(indexHtml)) {
    throw new Error(
      `STATIC_DIR is set but "${indexHtml}" does not exist. Did the frontend build run?`,
    );
  }

  logger.info(
    { staticDir },
    "Serving ETO frontend static files",
  );

  app.use(express.static(staticDir));
}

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

// --------------------------------------------------
// 4. FRONTEND SPA FALLBACK
// --------------------------------------------------
// React routes are handled by the frontend application.

if (indexHtml) {
  app.get("/*splat", (_req, res) => {
    res.sendFile(indexHtml!);
  });
}

export default app;
