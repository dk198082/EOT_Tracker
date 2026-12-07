export function getTrustedOrigins(
  env: NodeJS.ProcessEnv = process.env,
): Set<string> {
  const origins = new Set<string>([
    "http://localhost:5173",
    "http://localhost:3000",

    // Production Digital Workspace
    "https://digitalworkspace-h7bzbcbyeka0h2fr.westus3-01.azurewebsites.net/",

    // Production ETO Tracker
    "https://eottraceprod-bmashte5h8cbahfg.eastus2-01.azurewebsites.net",
  ]);

  if (env.REPLIT_DEV_DOMAIN) {
    origins.add(`https://${env.REPLIT_DEV_DOMAIN}`);
  }

  for (const rawDomain of (env.REPLIT_DOMAINS ?? "").split(",")) {
    const domain = rawDomain.trim();
    if (!domain) continue;
    origins.add(domain.startsWith("http") ? new URL(domain).origin : `https://${domain}`);
  }

  // AZURE: neither REPLIT_DEV_DOMAIN nor REPLIT_DOMAINS is set when running on
  // Azure, so without this the credentialed CORS allowlist above would be
  // empty in production there. APP_PUBLIC_ORIGIN is this app's own public
  // HTTPS origin in the Azure deployment (e.g. https://eto-tracker.azurewebsites.net).
  if (env.APP_PUBLIC_ORIGIN) {
    origins.add(new URL(env.APP_PUBLIC_ORIGIN).origin);
  }

  return origins;
}