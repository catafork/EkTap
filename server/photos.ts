/** Photos of ID cards, in private storage. They are kept only until an admin has decided. */

import { createClient } from '@supabase/supabase-js';
import { PHOTO_LINK_SECONDS, PHOTO_MAX_BYTES } from './config.js';
import { ApiProblem } from './errors.js';

export interface PhotoStore {
  save(path: string, bytes: Buffer, type: PhotoType): Promise<void>;
  /** An address that shows the photo for a few minutes, to whoever has it. */
  link(path: string): Promise<string>;
  /** Fine when there is no such photo any more. */
  remove(path: string): Promise<void>;
}

const BUCKET = 'verification-photos';

type PhotoType = 'image/jpeg' | 'image/png' | 'image/webp';

/** Supabase Storage. Only the server has the key for it, so the browser cannot reach it. */
export function supabasePhotoStore(url: string, secretKey: string): PhotoStore {
  const { storage } = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const settings = {
    public: false,
    fileSizeLimit: PHOTO_MAX_BYTES,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] satisfies PhotoType[],
  };
  let isReady = false;

  /** Make the bucket the first time, and make sure that one already there is private. */
  async function prepare(): Promise<void> {
    if (isReady) return;
    const { error } = await storage.updateBucket(BUCKET, settings);
    if (error) {
      const created = await storage.createBucket(BUCKET, settings);
      if (created.error) throw created.error;
    }
    isReady = true;
  }

  return {
    async save(path, bytes, type) {
      await prepare();
      const { error } = await storage.from(BUCKET).upload(path, bytes, {
        contentType: type,
        // No copy may outlive the photo in a cache.
        cacheControl: '0',
      });
      if (error) throw error;
    },
    async link(path) {
      const { data, error } = await storage.from(BUCKET).createSignedUrl(path, PHOTO_LINK_SECONDS);
      if (error) throw error;
      return data.signedUrl;
    },
    async remove(path) {
      const { error } = await storage.from(BUCKET).remove([path]);
      if (error) throw error;
    },
  };
}

/** Refuses when the server was started without a key for storage. */
export function requirePhotos(photos: PhotoStore | null): PhotoStore {
  if (photos === null) {
    throw new ApiProblem('PHOTOS_NOT_AVAILABLE', 'Photos cannot be stored on this server yet.');
  }
  return photos;
}

/** What the first bytes of a file say it is. Its name and what the sender calls it prove nothing. */
function typeOf(bytes: Buffer): PhotoType | null {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (bytes.subarray(0, 8).equals(png)) return 'image/png';
  const isWebp =
    bytes.subarray(0, 4).toString('latin1') === 'RIFF' &&
    bytes.subarray(8, 12).toString('latin1') === 'WEBP';
  return isWebp ? 'image/webp' : null;
}

/** Check a photo sent as base64, with or without the "data:image/...;base64," a browser puts first. */
export function requirePhoto(value: unknown): { bytes: Buffer; type: PhotoType } {
  const text = typeof value === 'string' ? value.replace(/^data:[a-z/]+;base64,/, '') : '';
  if (text === '' || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) {
    throw new ApiProblem('INVALID_PHOTO', 'photo must be the picture as base64 text.');
  }
  const bytes = Buffer.from(text, 'base64');
  if (bytes.length > PHOTO_MAX_BYTES) {
    throw new ApiProblem(
      'INVALID_PHOTO',
      `The photo may be up to ${PHOTO_MAX_BYTES / (1024 * 1024)} MB.`,
    );
  }
  const type = typeOf(bytes);
  if (type === null) throw new ApiProblem('INVALID_PHOTO', 'The photo must be a JPEG, PNG or WebP.');
  return { bytes, type };
}
