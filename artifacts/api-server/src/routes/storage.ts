import {
  RequestUploadUrlBody,
  RequestUploadUrlResponse,
} from '@workspace/api-zod';
import { Router, type IRouter, type Request, type Response } from 'express';

import { requireAuth } from '../middlewares/requireAuth';
import { peekPendingUpload, recordPendingUpload } from '../lib/pendingUploads';
import {
  blobNameFor,
  blobStorageConfigured,
  BLOB_PREFIX,
  newAttachmentUpload,
  safeFileName,
  uploadStream,
  UploadTooLargeError,
} from '../lib/blobStorage';
import type { User } from '@workspace/db';

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB

const ALLOWED_CONTENT_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/svg+xml',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  'application/zip',
  'application/octet-stream',
]);

const router: IRouter = Router();

/**
 * POST /storage/uploads/request-url
 *
 * Gives the browser the address to send one file to (this server, which writes it to Azure Blob Storage),
 * scoped to an ETO request. Records a pending-upload token so attachment creation can verify that the
 * storageKey was minted by this user for this ETO — preventing cross-user key reuse and arbitrary-path injection.
 */
router.post(
  '/storage/uploads/request-url',
  requireAuth,
  async (req: Request, res: Response) => {
    const user = res.locals.dbUser as User;

    const parsed = RequestUploadUrlBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Missing or invalid required fields' });
      return;
    }

    const { name, size, contentType, etoRequestId } = parsed.data;

    // Server-side size limit
    if (size > MAX_FILE_SIZE) {
      res.status(400).json({ error: `File exceeds maximum allowed size of ${MAX_FILE_SIZE / (1024 * 1024)} MB` });
      return;
    }

    // Server-side content-type allowlist
    if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
      res.status(400).json({ error: `File type '${contentType}' is not allowed` });
      return;
    }

    if (!blobStorageConfigured()) {
      res.status(503).json({ error: 'File storage is not set up: the Azure Blob Storage secrets (AZURE_STORAGE_*) are missing.' });
      return;
    }

    try {
      const upload = newAttachmentUpload(name);

      // Bind this upload to the requesting user and ETO
      recordPendingUpload(upload.storageKey, {
        userId: user.id,
        etoRequestId,
        contentType,
        fileSize: size,
      });

      res.json(
        RequestUploadUrlResponse.parse({
          uploadURL: `${req.protocol}://${req.get('host')}${upload.uploadPath}`,
          objectPath: upload.storageKey,
          metadata: { name, size, contentType, etoRequestId },
        }),
      );
    } catch (error) {
      req.log.error({ err: error }, 'Error preparing upload');
      res.status(500).json({ error: 'Failed to generate upload URL' });
    }
  },
);

/**
 * PUT /storage/uploads/:uploadId?name=<file name>
 *
 * Receives one file (raw body) and writes it to Azure Blob Storage. Only the user the upload was given to may
 * send it, once, up to the size and with the type they asked for.
 */
router.put(
  '/storage/uploads/:uploadId',
  requireAuth,
  async (req: Request, res: Response) => {
    const user = res.locals.dbUser as User;
    const name = typeof req.query.name === 'string' ? req.query.name : '';
    const storageKey = `${BLOB_PREFIX}eto-attachments/${String(req.params.uploadId)}/${name}`;
    const pending = name && safeFileName(name) === name && blobNameFor(storageKey) ? peekPendingUpload(storageKey) : null;
    if (!pending || pending.userId !== user.id) {
      res.status(400).json({ error: 'Unknown or expired upload — please attach the file again' });
      return;
    }
    const declared = Number(req.get('content-length'));
    const limit = Math.min(MAX_FILE_SIZE, pending.fileSize);
    if (Number.isFinite(declared) && declared > limit) {
      res.status(413).json({ error: 'File is larger than announced' });
      return;
    }
    try {
      const size = await uploadStream(storageKey, req, pending.contentType, limit);
      res.status(201).json({ ok: true, size });
    } catch (error) {
      if (error instanceof UploadTooLargeError) {
        res.status(413).json({ error: 'File is larger than announced' });
        return;
      }
      if ((error as { statusCode?: number }).statusCode === 409) {
        res.status(409).json({ error: 'This upload was already sent' });
        return;
      }
      req.log.error({ err: error }, 'Error storing upload');
      res.status(500).json({ error: 'Failed to store the file' });
    }
  },
);

export default router;
