// Custom handpan photos, re-encoded in the browser before upload: what's stored
// always displays everywhere (never HEIC), at a sensible size, with a small
// thumbnail beside it for lists and previews (`<name>_thumb.webp`).

import { supabase } from './supabase-client.js';

const MAX_SIDE = 2000;
const THUMB_SIDE = 320;

// Null when this browser can't read the photo (e.g. HEIC outside Safari)
async function reencode(blob, maxSide, type, quality) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise(resolve => canvas.toBlob(resolve, type, quality));
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const preparePhoto = (blob) => reencode(blob, MAX_SIDE, 'image/jpeg', 0.9);
// WebP keeps transparency small. Safari's canvas can't make WebP (it hands back PNG),
// so there: JPEG for JPEG photos, PNG only for cut-out ones that need transparency.
export async function makeThumbnail(blob) {
  const webp = await reencode(blob, THUMB_SIDE, 'image/webp', 0.85);
  if (webp?.type === 'image/webp') return webp;
  return reencode(blob, THUMB_SIDE, blob.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.85);
}

export function thumbnailUrl(url) {
  return url ? url.replace(/\.(png|jpe?g|webp|heic)$/i, '_thumb.webp') : url;
}

// Show the thumbnail, falling back to the full photo (older photos have none)
export function useThumbnail(img, url) {
  if (!img || !url) return;
  img.addEventListener('error', () => { img.src = url; }, { once: true });
  img.src = thumbnailUrl(url);
}

export const UNREADABLE_PHOTO = "This photo's format can't be used here. Please choose a JPEG or PNG. "
  + '(On iPhone: Settings → Camera → Formats → Most Compatible, or share the photo as JPEG.)';

// Upload a finished photo (and its thumbnail) as the player's; returns its public URL
export async function uploadHandpanPhoto(blob, userId, suffix) {
  const base = `${userId}_${Date.now()}_${suffix}`;
  const fileName = `${base}.${blob.type === 'image/jpeg' ? 'jpg' : 'png'}`;
  const bucket = supabase.storage.from('handpan-images');
  const { error } = await bucket.upload(fileName, blob, { contentType: blob.type || 'image/png' });
  if (error) throw error;
  // Lists show the thumbnail and fall back to the photo, so a failure here is harmless
  const thumb = await makeThumbnail(blob);
  if (thumb) {
    const { error: thumbError } = await bucket.upload(thumbnailUrl(fileName), thumb, { contentType: thumb.type });
    if (thumbError) console.warn('Thumbnail upload failed:', thumbError);
  }
  return bucket.getPublicUrl(fileName).data.publicUrl;
}
