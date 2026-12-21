/**
 * Reads one file from the old Replit storage, without any Google Cloud package: Replit's storage service
 * (only reachable inside Replit) signs a short-lived download link, and the file is fetched from it.
 * Used only by the one-time copy to Azure Blob Storage. Stored paths look like "/objects/<id>".
 */
const REPLIT_STORAGE_SERVICE = "http://127.0.0.1:1106";

export class OldFileMissingError extends Error {}

function bucketAndName(objectPath: string): { bucket: string; name: string } {
  if (!objectPath.startsWith("/objects/")) throw new OldFileMissingError(`Not a Replit storage path: ${objectPath}`);
  const id = objectPath.slice("/objects/".length);
  if (!id || id.split("/").some((part) => part === ".." || part === "")) throw new OldFileMissingError(`Invalid path: ${objectPath}`);
  const dir = (process.env.PRIVATE_OBJECT_DIR || "").replace(/\/+$/, "");
  if (!dir) throw new Error("PRIVATE_OBJECT_DIR is not set; run the copy inside Replit, where the old files are.");
  const parts = `${dir}/${id}`.replace(/^\/+/, "").split("/");
  return { bucket: parts[0]!, name: parts.slice(1).join("/") };
}

export async function readReplitFile(objectPath: string): Promise<Buffer> {
  const { bucket, name } = bucketAndName(objectPath);
  const signed = await fetch(`${REPLIT_STORAGE_SERVICE}/object-storage/signed-object-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ bucket_name: bucket, object_name: name, method: "GET", expires_at: new Date(Date.now() + 15 * 60_000).toISOString() }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!signed.ok) throw new Error(`Replit storage did not sign a download link (${signed.status}); run the copy inside Replit.`);
  const { signed_url: url } = (await signed.json()) as { signed_url: string };
  const file = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (file.status === 404) throw new OldFileMissingError("File not found in Replit storage");
  if (!file.ok) throw new Error(`Download from Replit storage failed (${file.status})`);
  return Buffer.from(await file.arrayBuffer());
}
