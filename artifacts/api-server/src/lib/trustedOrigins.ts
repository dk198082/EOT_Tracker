export function getTrustedOrigins(
  env: NodeJS.ProcessEnv = process.env,
): Set<string> {
  const origins = new Set<string>([
    "http://localhost:5173",
    "http://localhost:3000",
  ]);

  if (env.REPLIT_DEV_DOMAIN) {
    origins.add(`https://${env.REPLIT_DEV_DOMAIN}`);
  }

  for (const rawDomain of (env.REPLIT_DOMAINS ?? "").split(",")) {
    const domain = rawDomain.trim();
    if (!domain) continue;
    origins.add(domain.startsWith("http") ? new URL(domain).origin : `https://${domain}`);
  }

  // Azure deployment: REPLIT_DEV_DOMAIN/REPLIT_DOMAINS are only populated on Replit,
  // so without this the allowlist would be empty (only localhost) on Azure, blocking
  // all credentialed cross-origin requests. Set APP_PUBLIC_ORIGIN to the app's public
  // Azure URL (e.g. https://my-app.azurewebsites.net).
  if (env.APP_PUBLIC_ORIGIN) {
    origins.add(new URL(env.APP_PUBLIC_ORIGIN).origin);
  }

  return origins;
}