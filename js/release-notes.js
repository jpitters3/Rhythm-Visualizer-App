// Release notes page (#release-notes), opened from the account menu. Content:
// js/release-notes-data.js. A switch picks the short summary or the detailed
// notes grouped by feature; both run newest week first.
import { RELEASES } from './release-notes-data.js';
import { navigate } from './router.js';
import { escapeHtml } from './utils.js';

const ROUTE = 'release-notes';
const DETAILED_KEY = 'panafide_release_notes_detailed';

let view = null;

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

function render() {
  const detailed = isDetailed();
  view.querySelector('#releaseNotesDetailed')?.setAttribute('aria-checked', String(detailed));
  view.querySelector('#releaseNotesList').innerHTML = RELEASES.map(release => `
    <section class="rn-week">
      <h3 class="rn-week-title"><time datetime="${release.week}">${escapeHtml(weekLabel(release.week))}</time></h3>
      ${detailed
        ? release.features.map(f => `
          <div class="rn-feature">
            <h4>${escapeHtml(f.title)}</h4>
            ${list(f.notes)}
          </div>`).join('')
        : list(release.summary)}
    </section>`).join('');
}
