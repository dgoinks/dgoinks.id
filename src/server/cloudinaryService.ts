import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { mediaAssets } from '../db/schema';
import {
  buildMediaUploadValidationError,
  detectMediaUploadSignature,
  type DetectedMediaSignature,
} from '../shared/communications';
import type { DbInstance } from './stage2Routes';

export interface CloudinaryConfigStatus {
  configured: boolean;
  status: 'CONFIGURED' | 'NOT_CONFIGURED';
  cloudName: string | null;
  uploadFolder: string;
  requiredEnvVars: string[];
  message: string;
}

export function getCloudinaryConfigStatus(): CloudinaryConfigStatus {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim() || '';
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim() || '';
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim() || '';
  const uploadFolder = process.env.CLOUDINARY_UPLOAD_FOLDER?.trim() || 'dgoinks';

  const configured = Boolean(cloudName && apiKey && apiSecret);
  return {
    configured,
    status: configured ? 'CONFIGURED' : 'NOT_CONFIGURED',
    cloudName: cloudName || null,
    uploadFolder,
    requiredEnvVars: ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'],
    message: configured
      ? `Cloudinary aktif untuk cloud "${cloudName}" (folder: ${uploadFolder}).`
      : 'Cloudinary belum dikonfigurasi (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET belum disetel di environment server).',
  };
}

/**
 * Generates official Cloudinary upload signature:
 * sort non-empty signed parameters alphabetically, join as `k=v&...`, append apiSecret, SHA-1 hex.
 */
export function signCloudinaryParams(
  params: Record<string, string | number>,
  apiSecret: string
): string {
  const sortedEntries = Object.entries(params)
    .filter(([, val]) => val !== undefined && val !== null && String(val).length > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  return crypto.createHash('sha1').update(`${sortedEntries}${apiSecret}`, 'utf8').digest('hex');
}

export interface MediaUploadInput {
  db: DbInstance | null;
  ownerUserId: string | null;
  dataUrlOrBase64: string;
  originalFilename?: string | null;
  declaredMime?: string | null;
  entityType?: 'product' | 'category' | 'profile' | 'partner' | 'general';
  entityId?: string | null;
  allowLocalFallback?: boolean;
  localSubdir?: string;
  customFetch?: typeof fetch;
}

export interface MediaUploadResult {
  ok: boolean;
  statusCode: number;
  storageProvider: 'cloudinary' | 'local' | null;
  cloudinaryConfigured: boolean;
  secureUrl?: string;
  imageUrl?: string;
  storagePath?: string;
  publicId?: string | null;
  resourceType?: DetectedMediaSignature['resourceType'];
  mimeType?: string;
  fileSizeBytes?: number;
  width?: number | null;
  height?: number | null;
  durationSeconds?: number | null;
  assetId?: string | null;
  message: string;
}

export async function uploadMediaAsset(input: MediaUploadInput): Promise<MediaUploadResult> {
  const raw = String(input.dataUrlOrBase64 ?? '').trim();
  if (!raw) {
    return {
      ok: false,
      statusCode: 400,
      storageProvider: null,
      cloudinaryConfigured: getCloudinaryConfigStatus().configured,
      message: 'Data file tidak boleh kosong.',
    };
  }

  const dataUrlPrefixMatch = raw.match(/^data:([^;]+);base64,/i);
  const declaredMime = input.declaredMime || (dataUrlPrefixMatch ? dataUrlPrefixMatch[1].toLowerCase() : null);
  const stripped = raw.replace(/^data:[^;]+;base64,/i, '');

  let buf: Buffer;
  try {
    buf = Buffer.from(stripped, 'base64');
  } catch {
    return {
      ok: false,
      statusCode: 400,
      storageProvider: null,
      cloudinaryConfigured: getCloudinaryConfigStatus().configured,
      message: 'Format base64 file tidak valid.',
    };
  }

  if (buf.length === 0) {
    return {
      ok: false,
      statusCode: 400,
      storageProvider: null,
      cloudinaryConfigured: getCloudinaryConfigStatus().configured,
      message: 'Ukuran file tidak boleh 0 byte.',
    };
  }

  const detected = detectMediaUploadSignature(buf, declaredMime);
  if (!detected) {
    return {
      ok: false,
      statusCode: 400,
      storageProvider: null,
      cloudinaryConfigured: getCloudinaryConfigStatus().configured,
      message:
        'Format file tidak didukung. Hanya gambar (PNG, JPEG, WEBP, GIF), video (MP4, WEBM, MOV), atau dokumen PDF/CSV/TXT yang diizinkan.',
    };
  }

  const sizeError = buildMediaUploadValidationError(detected, buf.length);
  if (sizeError) {
    return {
      ok: false,
      statusCode: 400,
      storageProvider: null,
      cloudinaryConfigured: getCloudinaryConfigStatus().configured,
      message: sizeError,
    };
  }

  const cloudStatus = getCloudinaryConfigStatus();
  const assetId = crypto.randomUUID();
  const safeFilename = (input.originalFilename || `upload.${detected.ext}`)
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 120);

  if (cloudStatus.configured) {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME!.trim();
    const apiKey = process.env.CLOUDINARY_API_KEY!.trim();
    const apiSecret = process.env.CLOUDINARY_API_SECRET!.trim();
    const folder = `${cloudStatus.uploadFolder}/${input.entityType || 'general'}`;
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signCloudinaryParams({ folder, timestamp }, apiSecret);

    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(buf)], { type: detected.mime }), safeFilename);
    form.append('api_key', apiKey);
    form.append('timestamp', String(timestamp));
    form.append('folder', folder);
    form.append('signature', signature);

    const fetchFn = input.customFetch ?? fetch;
    const uploadEndpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${detected.resourceType}/upload`;

    try {
      const resp = await fetchFn(uploadEndpoint, {
        method: 'POST',
        body: form,
      });
      const json = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      if (!resp.ok || typeof json.secure_url !== 'string') {
        const errMsg =
          (json.error as Record<string, unknown> | undefined)?.message ||
          `Cloudinary upload gagal (HTTP ${resp.status}).`;
        return {
          ok: false,
          statusCode: 502,
          storageProvider: 'cloudinary',
          cloudinaryConfigured: true,
          message: String(errMsg),
        };
      }

      const secureUrl = String(json.secure_url);
      const publicId = typeof json.public_id === 'string' ? json.public_id : null;
      const width = typeof json.width === 'number' ? json.width : null;
      const height = typeof json.height === 'number' ? json.height : null;
      const durationSeconds =
        typeof json.duration === 'number' ? Math.round(json.duration) : null;

      if (input.db) {
        await input.db.insert(mediaAssets).values({
          id: assetId,
          ownerUserId: input.ownerUserId,
          entityType: input.entityType ?? 'general',
          entityId: input.entityId ?? null,
          resourceType: detected.resourceType,
          storageProvider: 'cloudinary',
          publicId,
          secureUrl,
          originalFilename: safeFilename,
          mimeType: detected.mime,
          bytes: buf.length,
          width,
          height,
          durationSeconds,
        });
      }

      return {
        ok: true,
        statusCode: 201,
        storageProvider: 'cloudinary',
        cloudinaryConfigured: true,
        secureUrl,
        imageUrl: secureUrl,
        storagePath: publicId ?? secureUrl,
        publicId,
        resourceType: detected.resourceType,
        mimeType: detected.mime,
        fileSizeBytes: buf.length,
        width,
        height,
        durationSeconds,
        assetId,
        message: 'Media berhasil diunggah ke Cloudinary.',
      };
    } catch (err) {
      return {
        ok: false,
        statusCode: 502,
        storageProvider: 'cloudinary',
        cloudinaryConfigured: true,
        message: err instanceof Error ? err.message : 'Gagal menghubungi server Cloudinary.',
      };
    }
  }

  // Honest fallback behavior when Cloudinary credentials are not yet configured
  if (!input.allowLocalFallback) {
    return {
      ok: false,
      statusCode: 503,
      storageProvider: null,
      cloudinaryConfigured: false,
      message:
        'Cloudinary belum dikonfigurasi (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET diperlukan).',
    };
  }

  const subdir = input.localSubdir || 'media';
  let uploadDir = path.resolve(process.cwd(), 'public', 'uploads', subdir);
  try {
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
  } catch {
    uploadDir = path.resolve('/tmp', 'dgoinks-uploads', subdir);
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
  }
  const filename = `${crypto.randomUUID()}.${detected.ext}`;
  const absPath = path.join(uploadDir, filename);
  fs.writeFileSync(absPath, buf);

  const publicUrl = `/uploads/${subdir}/${filename}`;
  if (input.db) {
    await input.db.insert(mediaAssets).values({
      id: assetId,
      ownerUserId: input.ownerUserId,
      entityType: input.entityType ?? 'general',
      entityId: input.entityId ?? null,
      resourceType: detected.resourceType,
      storageProvider: 'local',
      publicId: null,
      secureUrl: publicUrl,
      originalFilename: safeFilename,
      mimeType: detected.mime,
      bytes: buf.length,
    });
  }

  return {
    ok: true,
    statusCode: 201,
    storageProvider: 'local',
    cloudinaryConfigured: false,
    secureUrl: publicUrl,
    imageUrl: publicUrl,
    storagePath: publicUrl,
    publicId: null,
    resourceType: detected.resourceType,
    mimeType: detected.mime,
    fileSizeBytes: buf.length,
    assetId,
    message:
      'File tersimpan di penyimpanan lokal sementara (/uploads/) karena kredensial Cloudinary belum dikonfigurasi.',
  };
}
