// Release notes page (#release-notes), opened from the account menu. Content:
// js/features/release-notes/release-notes-data.js. A switch picks the short summary or the detailed
// notes grouped by feature; both run newest week first. A feature's `images`
// show under its notes (Detailed) or as thumbnails under the week (Summary).
import { RELEASES } from './release-notes-data.js';
import { BASE_PATH } from '../../core/config.js';
import { navigate } from '../../core/router.js';
import { escapeHtml } from '../../core/utils.js';
import { qs } from '../../core/dom.js';

const ROUTE = 'release-notes';
const DETAILED_KEY = 'panafide_release_notes_detailed';

/** @type {HTMLElement} */
let view = /** @type {any} */ (null);

export function initReleaseNotes() {
  view = document.getElementById('view-release-notes');
  if (!view) return;

  document.getElementById('releaseNotesBtn')?.addEventListener('click', () => {
    document.getElementById('accountDropdownMenu')?.classList.remove('show');
    navigate(ROUTE);
  });
  view.querySelector('#releaseNotesDetailed')?.addEventListener('click', () => {
    setDetailed(!isDetailed());
  });
  window.addEventListener('routeChanged', (e) => {
    if (e.detail.route === ROUTE) render();
  });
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
