/**
 * One-time copy of ETO attachments made before Azure Blob Storage (old Replit storage) into the Blob
 * container. Each old file goes to "replit-objects/<id>" in the container, where the app now reads it; the
 * database is not changed (archived ETO requests are read-only there). The old files are left in place.
 *
 * Run in the Replit Shell from artifacts/api-server, with the AZURE_STORAGE_* secrets set:
 *   npx tsx src/scripts/copyAttachmentsToBlob.ts            (shows what it would do)
 *   npx tsx src/scripts/copyAttachmentsToBlob.ts --apply    (copies)
 * Safe to run again: files already in Blob with the same size are skipped. The dry run also reads each old
 * file, so a file missing in Replit storage shows as MISSING in both runs.
 */
import { pool } from "@workspace/db";
import { blobNameFor, blobStorageConfigured, storedSize, uploadBuffer } from "../lib/blobStorage";
import { OldFileMissingError, readReplitFile } from "./replitStorageReader";

async function main() {
  const apply = process.argv.includes("--apply");
  if (!blobStorageConfigured()) throw new Error("Azure Blob Storage secrets are missing (AZURE_STORAGE_*).");
  const { rows: raw } = await pool.query<{ storage_key: string; content_type: string | null; file_size: string | null; files: number; used_by: string }>(
    `SELECT a.storage_key, max(a.content_type) AS content_type, max(a.file_size)::text AS file_size, count(*)::int AS files,
            string_agg(DISTINCT coalesce(r.eto_number, 'request #' || r.id) || ' "' || a.filename || '" (added ' || to_char(a.created_at, 'YYYY-MM-DD') || ')', '; ') AS used_by
       FROM crm.eto_attachments a JOIN crm.eto_requests r ON r.id = a.eto_request_id
      WHERE a.storage_key LIKE '/objects/%' GROUP BY a.storage_key ORDER BY a.storage_key`,
  );
  // file_size is a bigint column: the driver returns it as text.
  const rows = raw.map((r) => ({ ...r, file_size: r.file_size === null ? null : Number(r.file_size) }));
  console.log(`${rows.length} stored file(s) from Replit storage.${apply ? "" : " (dry run: add --apply to copy)"}`);
  let copied = 0, skipped = 0, missing = 0, failed = 0;
  for (const row of rows) {
    const label = `${row.storage_key} (${row.file_size ?? "?"} bytes) used by ${row.used_by}`;
    if (!blobNameFor(row.storage_key)) { failed++; console.error(`FAILED ${label}: unexpected key`); continue; }
    try {
      const already = await storedSize(row.storage_key);
      if (already !== null && (row.file_size === null || already === row.file_size)) { skipped++; continue; }
      const bytes = await readReplitFile(row.storage_key);
      if (!apply) { console.log(`would copy ${label}`); continue; }
      await uploadBuffer(row.storage_key, bytes, row.content_type ?? "application/octet-stream", true);
      if ((await storedSize(row.storage_key)) !== bytes.length) throw new Error("size check failed after upload");
      copied++;
      console.log(`copied ${label}`);
    } catch (err) {
      if (err instanceof OldFileMissingError) { missing++; console.warn(`MISSING in Replit storage: ${label}`); continue; }
      failed++;
      console.error(`FAILED ${label}: ${err instanceof Error ? err.message : err}`);
    }
  }
  console.log(`Done: ${copied} copied, ${skipped} already in Blob, ${missing} missing in Replit storage, ${failed} failed.`);
}

main().then(
  async () => { await pool.end().catch(() => {}); },
  async (err) => { console.error(err instanceof Error ? err.message : err); await pool.end().catch(() => {}); process.exitCode = 1; },
);
