// The Studio places tonefields as % of the pan photo *plus* the padding around
// it (#handpanOverlay fills .handpan-wrap, see js/features/handpan/handpan-overlays.css), and
// Adjust Tonefields saves positions in that frame. The calibration screens
// draw on a bigger photo, so they pad it by the same share and place
// tonefields in the same frame (.cal-layer, js/features/calibration/calibration.css).

const FALLBACK_STUDIO_PHOTO_PX = 225; // the Studio's photo width when it isn't on screen

function studioPadding() {
  const wrap = document.getElementById('handpanWrap');
  const pad = wrap ? parseFloat(getComputedStyle(wrap).paddingLeft) : NaN;
  return Number.isFinite(pad) ? pad : 22;
}

// The padding (px) around a calibration photo `photoWidth` px wide that matches
// the Studio's padding around its own photo.
/** @param {number} photoWidth */
export function studioFramePad(photoWidth) {
  const studioPhoto = document.getElementById('handpanImg')?.getBoundingClientRect().width;
  return studioPadding() * photoWidth / (studioPhoto || FALLBACK_STUDIO_PHOTO_PX);
}

// Sets --cal-frame-pad on a calibration canvas from its photo's current size.
/** @param {GlobalEventHandlers} photo */
export function applyStudioFrame(container, photo) {
  const width = photo?.getBoundingClientRect().width;
  if (container && width) container.style.setProperty('--cal-frame-pad', `${studioFramePad(width)}px`);
}
