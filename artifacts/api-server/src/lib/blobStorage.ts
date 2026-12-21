import { randomUUID } from "node:crypto";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { BlobServiceClient, RestError, type ContainerClient } from "@azure/storage-blob";
import { ClientSecretCredential } from "@azure/identity";

/**
 * ETO attachments in Azure Blob Storage.
 *
 * Secrets: AZURE_STORAGE_ACCOUNT_NAME, AZURE_STORAGE_CONTAINER_NAME, AZURE_STORAGE_BLOB_ENDPOINT (optional,
 * default https://<account>.blob.core.windows.net), AZURE_STORAGE_TENANT_ID, AZURE_STORAGE_CLIENT_ID,
 * AZURE_STORAGE_CLIENT_SECRET. The app registration needs the "Storage Blob Data Contributor" role on the
 * container (or the storage account). For local testing only, AZURE_STORAGE_CONNECTION_STRING can be used instead.
 *
 * The browser sends the file to this server (PUT /api/storage/uploads/<id>), which writes it to Blob, so
 * the storage account needs no CORS rules and no keys leave the server. Stored keys look like
 * "azure-blob:eto-attachments/<uuid>/<file name>".
 *
 * Files from the old Replit storage keep their stored key ("/objects/<id>"): the one-time copy
 * (src/scripts/copyAttachmentsToBlob.ts) puts each one at "replit-objects/<id>" in the container, so no
 * database row has to change (archived ETO requests are read-only in the database).
 */

export const BLOB_PREFIX = "azure-blob:";
const FOLDER = "eto-attachments";
const OLD_FOLDER = "replit-objects";
const OLD_PREFIX = "/objects/";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";

export class BlobNotConfiguredError extends Error {
  constructor() {
    super("File storage is not set up: the Azure Blob Storage secrets (AZURE_STORAGE_*) are missing.");
    this.name = "BlobNotConfiguredError";
  }
}
export class BlobNotFoundError extends Error {
  constructor() {
    super("Stored file was not found");
    this.name = "BlobNotFoundError";
  }
}
export class UploadTooLargeError extends Error {}

export function blobStorageConfigured(vars: NodeJS.ProcessEnv = process.env): boolean {
  const get = (name: string) => vars[name]?.trim() || "";
  if (get("AZURE_STORAGE_CONNECTION_STRING")) return Boolean(get("AZURE_STORAGE_CONTAINER_NAME"));
  return ["AZURE_STORAGE_ACCOUNT_NAME", "AZURE_STORAGE_CONTAINER_NAME", "AZURE_STORAGE_TENANT_ID", "AZURE_STORAGE_CLIENT_ID", "AZURE_STORAGE_CLIENT_SECRET"]
    .every((name) => get(name));
}

const env = (name: string) => process.env[name]?.trim() || "";
let container: ContainerClient | null = null;
let containerChecked: Promise<void> | null = null;

function containerClient(): ContainerClient {
  if (!blobStorageConfigured()) throw new BlobNotConfiguredError();
  if (!container) {
    const connection = env("AZURE_STORAGE_CONNECTION_STRING");
    const service = connection
      ? BlobServiceClient.fromConnectionString(connection)
      : new BlobServiceClient(
          (env("AZURE_STORAGE_BLOB_ENDPOINT") || `https://${env("AZURE_STORAGE_ACCOUNT_NAME")}.blob.core.windows.net`).replace(/\/+$/, ""),
          new ClientSecretCredential(env("AZURE_STORAGE_TENANT_ID"), env("AZURE_STORAGE_CLIENT_ID"), env("AZURE_STORAGE_CLIENT_SECRET")),
        );
    container = service.getContainerClient(env("AZURE_STORAGE_CONTAINER_NAME"));
  }
  return container;
}

/** Creates the container on first use if it is missing (ignored when the app may not create containers). */
async function ready(): Promise<ContainerClient> {
  const client = containerClient();
  if (!containerChecked) {
    containerChecked = client.createIfNotExists().then(
      () => undefined,
      (err: unknown) => {
        if (err instanceof RestError && (err.statusCode === 403 || err.statusCode === 409)) return;
        containerChecked = null;
        throw err;
      },
    );
  }
  await containerChecked;
  return client;
}

/** Keeps letters, digits and . _ - ( ) space; everything else becomes "_". Never empty, max 150 chars. */
export function safeFileName(name: string): string {
  const cleaned = name.normalize("NFC").replace(/[^\p{L}\p{N}._\-() ]+/gu, "_").replace(/^[.\s]+/, "").trim().slice(-150);
  return cleaned || "file";
}

/** A new place for one upload: the blob name, the stored key and the path the browser PUTs the file to. */
export function newAttachmentUpload(fileName: string) {
  const uploadId = randomUUID();
  const name = safeFileName(fileName);
  return {
    uploadId,
    blobName: `${FOLDER}/${uploadId}/${name}`,
    storageKey: `${BLOB_PREFIX}${FOLDER}/${uploadId}/${name}`,
    uploadPath: `/api/storage/uploads/${uploadId}?name=${encodeURIComponent(name)}`,
  };
}

export const isBlobKey = (storageKey: string) => storageKey.startsWith(BLOB_PREFIX);

/** The blob name for a stored key, only if it has the expected shape. */
export function blobNameFor(storageKey: string): string | null {
  if (storageKey.startsWith(OLD_PREFIX)) {
    const rest = storageKey.slice(OLD_PREFIX.length);
    const ok = /^[A-Za-z0-9._\-/]+$/.test(rest) && rest.split("/").every((part) => part !== "" && part !== "." && part !== "..");
    return ok ? `${OLD_FOLDER}/${rest}` : null;
  }
  if (!isBlobKey(storageKey)) return null;
  const name = storageKey.slice(BLOB_PREFIX.length);
  return new RegExp(`^${FOLDER}/${UUID}/[^/]+$`).test(name) ? name : null;
}

function requireBlobName(storageKey: string): string {
  const name = blobNameFor(storageKey);
  if (!name) throw new BlobNotFoundError();
  return name;
}

/** Streams a request body into the blob; refuses more than maxBytes and never overwrites. */
export async function uploadStream(storageKey: string, body: Readable, contentType: string, maxBytes: number): Promise<number> {
  const client = (await ready()).getBlockBlobClient(requireBlobName(storageKey));
  let bytes = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _enc, done) {
      bytes += chunk.length;
      if (bytes > maxBytes) done(new UploadTooLargeError(`File exceeds maximum allowed size of ${Math.round(maxBytes / 1024 / 1024)} MB`));
      else done(null, chunk);
    },
  });
  const upload = client.uploadStream(counter, 4 * 1024 * 1024, 2, {
    blobHTTPHeaders: { blobContentType: contentType || "application/octet-stream" },
    conditions: { ifNoneMatch: "*" },
  });
  await Promise.all([pipeline(body, counter), upload]);
  return bytes;
}

/** Size of a stored file, or null if it is not there. */
export async function storedSize(storageKey: string): Promise<number | null> {
  const name = blobNameFor(storageKey);
  if (!name) return null;
  try {
    const props = await (await ready()).getBlobClient(name).getProperties();
    return props.contentLength ?? null;
  } catch (err) {
    if (err instanceof RestError && err.statusCode === 404) return null;
    throw err;
  }
}

export async function downloadStream(storageKey: string): Promise<NodeJS.ReadableStream> {
  try {
    const result = await (await ready()).getBlobClient(requireBlobName(storageKey)).download();
    if (!result.readableStreamBody) throw new BlobNotFoundError();
    return result.readableStreamBody;
  } catch (err) {
    if (err instanceof RestError && err.statusCode === 404) throw new BlobNotFoundError();
    throw err;
  }
}

export async function downloadBuffer(storageKey: string): Promise<Buffer> {
  try {
    return await (await ready()).getBlobClient(requireBlobName(storageKey)).downloadToBuffer();
  } catch (err) {
    if (err instanceof RestError && err.statusCode === 404) throw new BlobNotFoundError();
    throw err;
  }
}

export async function uploadBuffer(storageKey: string, bytes: Buffer, contentType: string, overwrite = false): Promise<void> {
  await (await ready()).getBlockBlobClient(requireBlobName(storageKey)).uploadData(bytes, {
    blobHTTPHeaders: { blobContentType: contentType || "application/octet-stream" },
    ...(overwrite ? {} : { conditions: { ifNoneMatch: "*" } }),
  });
}

/** Deletes a stored file (nothing happens if it is not there). */
export async function deleteStored(storageKey: string): Promise<void> {
  const name = blobNameFor(storageKey);
  if (!name) return;
  await (await ready()).getBlobClient(name).deleteIfExists();
}

/** Makes an independent copy (used when an ETO request is split) and returns its stored key. */
export async function copyStored(storageKey: string, fileName: string): Promise<string> {
  const source = (await ready()).getBlobClient(requireBlobName(storageKey));
  let bytes: Buffer;
  let contentType: string | undefined;
  try {
    contentType = (await source.getProperties()).contentType;
    bytes = await source.downloadToBuffer();
  } catch (err) {
    if (err instanceof RestError && err.statusCode === 404) throw new BlobNotFoundError();
    throw err;
  }
  const target = newAttachmentUpload(fileName);
  await uploadBuffer(target.storageKey, bytes, contentType ?? "application/octet-stream");
  return target.storageKey;
}
