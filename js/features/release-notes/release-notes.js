// Release notes page (#release-notes), opened from the account menu. Content:
// js/features/release-notes/release-notes-data.js. A switch picks the short summary or the detailed
// notes grouped by feature; both run newest week first. A feature's `images`
// show under its notes (Detailed) or as thumbnails under the week (Summary).
import { RELEASES } from './release-notes-data.js';
import { BASE_PATH } from '../../core/config.js';
import { escapeHtml } from '../../core/utils.js';
import { qs, byId } from '../../core/dom.js';
import { Modal } from '../../ui/modal.js';
import './release-notes.css';

const ROUTE = 'release-notes';
const DETAILED_KEY = 'panafide_release_notes_detailed';

/** @type {HTMLElement} */
let view;

export function initReleaseNotes() {
  view = byId('view-release-notes');
  if (!view) return;

  view.querySelector('#releaseNotesDetailed')?.addEventListener('click', () => {
    setDetailed(!isDetailed());
  });
  window.addEventListener('routeChanged', (e) => {
    if (e.detail.route === ROUTE) render();
  });
  initViewer();
}

// ── Screenshot viewer: a click opens it over the page instead of in a new tab ──
const SWIPE_PX = 50;

/** @type {{ src: string, alt: string, caption: string }[]} */
let shown = [];
let at = 0;
/** @type {Modal} */
let viewer;

function initViewer() {
  const dialog = byId('rnViewer');
  if (!(dialog instanceof HTMLDialogElement)) return;
  viewer = new Modal(dialog);

  // Ctrl/⌘-click and middle-click still open the image in a tab
  qs('#releaseNotesList', view).addEventListener('click', (e) => {
    const link = /** @type {Element} */ (e.target).closest('figure a');
    if (!(link instanceof HTMLAnchorElement) || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    const links = [...(link.closest('.rn-week')?.querySelectorAll('figure a') ?? [link])];
    shown = links.map(a => ({
      src: a.getAttribute('href') ?? '',
      alt: a.querySelector('img')?.alt ?? '',
      caption: a.closest('figure')?.querySelector('figcaption')?.textContent ?? '',
    }));
    show(links.indexOf(link));
    viewer.open();
  });

  qs('.rn-viewer-close', dialog).addEventListener('click', () => viewer.close());
  qs('.rn-viewer-prev', dialog).addEventListener('click', () => show(at - 1));
  qs('.rn-viewer-next', dialog).addEventListener('click', () => show(at + 1));
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') show(at - 1);
    else if (e.key === 'ArrowRight') show(at + 1);
  });
  let startX = 0;
  dialog.addEventListener('pointerdown', (e) => { startX = e.clientX; });
  dialog.addEventListener('pointerup', (e) => {
    const dx = e.clientX - startX;
    if (e.pointerType !== 'mouse' && Math.abs(dx) > SWIPE_PX) show(at + (dx < 0 ? 1 : -1));
  });
}

/** @param {number} i */
function show(i) {
  if (i < 0 || i >= shown.length) return;
  at = i;
  const dialog = viewer.el;
  const img = qs('img', dialog, HTMLImageElement);
  const shot = shown[i];
  img.src = shot.src;
  img.alt = shot.alt;
  qs('.rn-viewer-caption', dialog).textContent = shot.caption;
  qs('.rn-viewer-count', dialog).textContent = shown.length > 1 ? `${i + 1} of ${shown.length}` : '';
  const prev = qs('.rn-viewer-prev', dialog);
  const next = qs('.rn-viewer-next', dialog);
  prev.hidden = next.hidden = shown.length < 2;
  prev.toggleAttribute('disabled', i === 0);
  next.toggleAttribute('disabled', i === shown.length - 1);
}

const isDetailed = () => localStorage.getItem(DETAILED_KEY) === '1';

function setDetailed(on) {
  localStorage.setItem(DETAILED_KEY, on ? '1' : '0');
  render();
}

function weekLabel(monday) {
  const date = new Date(`${monday}T12:00:00`);
  return `Week of ${date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}`;
}

const list = (items) => `<ul>${items.map(t => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`;

const imageUrl = (src) => `${BASE_PATH}assets/images/${src}`;

function shot(image, cls) {
  const url = escapeHtml(imageUrl(image.src));
  return `
    <figure class="${cls}${image.phone ? ' rn-shot-phone' : ''}">
      <a href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="${escapeHtml(image.alt)}" loading="lazy"></a>
      ${image.caption ? `<figcaption>${escapeHtml(image.caption)}</figcaption>` : ''}
    </figure>`;
}

const shots = (images = [], cls = 'rn-shot') => images.map(i => shot(i, cls)).join('');

function gallery(release) {
  const images = release.features.flatMap(f => f.images ?? []);
  return images.length ? `<div class="rn-gallery">${shots(images, 'rn-thumb')}</div>` : '';
}

function render() {
  const detailed = isDetailed();
  view.querySelector('#releaseNotesDetailed')?.setAttribute('aria-checked', String(detailed));
  qs('#releaseNotesList', view).innerHTML = RELEASES.map(release => `
    <section class="rn-week">
      <h3 class="rn-week-title"><time datetime="${release.week}">${escapeHtml(weekLabel(release.week))}</time></h3>
      ${detailed
        ? release.features.map(f => `
          <div class="rn-feature">
            <h4>${escapeHtml(f.title)}</h4>
            ${list(f.notes)}
            ${shots(f.images)}
          </div>`).join('')
        : list(release.summary) + gallery(release)}
    </section>`).join('');
}
