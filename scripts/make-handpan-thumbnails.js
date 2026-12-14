/**
 * make-handpan-thumbnails.js
 *
 * Adds `<name>_thumb.webp` beside every custom handpan photo that doesn't have
 * one (new uploads get theirs in the app: js/features/handpan/handpan-photo.js). Lists fall back
 * to the full photo without it, so this only speeds things up.
 *
 * Resizes in Playwright's Chromium (no image library needed). Photos Chromium
 * can't read (HEIC) are skipped and listed.
 *
 * Usage:
 *   node scripts/make-handpan-thumbnails.js            # production
 *   node scripts/make-handpan-thumbnails.js --staging
 *   add --dry-run to only list what's missing
 */

require('./load-env');
const { createClient } = require('@supabase/supabase-js');
const { chromium } = require('@playwright/test');

const admin = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const bucket = admin.storage.from('handpan-images');
const dryRun = process.argv.includes('--dry-run');
const THUMB_SIDE = 320; // same as js/features/handpan/handpan-photo.js

const thumbName = (name) => name.replace(/\.(png|jpe?g|webp|heic)$/i, '_thumb.webp');

async function main() {
  const { data: handpans, error } = await admin.from('user_handpans').select('top_image_url, bottom_image_url');
  if (error) throw error;
  const names = [...new Set(handpans.flatMap(h => [h.top_image_url, h.bottom_image_url])
    .filter(u => u && u.includes('/handpan-images/'))
    .map(u => decodeURIComponent(u.split('/handpan-images/')[1])))];

  const { data: files } = await bucket.list('', { limit: 10000 });
  const existing = new Set((files || []).map(f => f.name));
  const missing = names.filter(n => existing.has(n) && !existing.has(thumbName(n)));
  console.log(`${names.length} photos in use, ${missing.length} without a thumbnail.`);
  if (dryRun || !missing.length) return;

  const browser = await chromium.launch();
  const page = await browser.newPage();
  const skipped = [];
  let made = 0;
  try {
    for (const name of missing) {
      const { data: blob, error: dlError } = await bucket.download(name);
      if (dlError) { skipped.push(`${name} (download: ${dlError.message})`); continue; }
      const dataUrl = `data:${blob.type || 'image/png'};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`;
      const thumb = await page.evaluate(async ({ dataUrl, side }) => {
        const img = new Image();
        img.src = dataUrl;
        try { await img.decode(); } catch { return null; }
        const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/webp', 0.85);
      }, { dataUrl, side: THUMB_SIDE });
      if (!thumb) { skipped.push(`${name} (not readable)`); continue; }
      const bytes = Buffer.from(thumb.split(',')[1], 'base64');
      const { error: upError } = await bucket.upload(thumbName(name), bytes, { contentType: 'image/webp' });
      if (upError) { skipped.push(`${name} (upload: ${upError.message})`); continue; }
      made++;
      console.log(`  ✓ ${thumbName(name)} (${Math.round(bytes.length / 1024)} KB, was ${Math.round(blob.size / 1024)} KB)`);
    }
  } finally {
    await browser.close();
  }
  console.log(`\nMade ${made} thumbnail(s).`);
  if (skipped.length) console.log(`Skipped ${skipped.length}:\n  ${skipped.join('\n  ')}`);
}

main().catch(err => { console.error(err); process.exit(1); });
