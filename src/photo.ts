import { ShownError } from './api';

/** Long enough to read the small print on an ID card. */
const LONGEST_SIDE = 1600;
const JPEG_QUALITY = 0.82;

/**
 * Make a photo small enough to send, as a data: address. Phone cameras make files
 * several times larger than the server takes. Drawing it again also drops the place
 * and time a camera writes into the file.
 */
export async function shrinkPhoto(file: File): Promise<string> {
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(file);
  } catch {
    throw new ShownError(
      'That file is not a photo this browser can open. Use a JPEG or PNG.',
      'INVALID_PHOTO',
    );
  }
  const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  canvas.getContext('2d')?.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
}
