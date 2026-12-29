// The Handpan Games — a fullscreen hub (route #games) for skill-sharpening
// games grouped by competency domain. Phase 0: the home + the 10 domain
// tiles. Individual games, the competency graph and progress tracking come
// later; see the plan / project_handpan_games memo.

import { navigate, getCurrentRoute } from '../../core/router.js';
import { guardBeforeReplacingGrid } from '../courses/lesson-settings.js';

// The ten domains of the Handpan Pathway. `status`: 'soon' until a domain
// has at least one playable game.
const DOMAINS = [
  { id: 'technique',     name: 'Technique',             icon: '🎯', blurb: 'Cleaner strikes, better tone, more control.',    status: 'soon' },
  { id: 'rhythm',        name: 'Rhythm',                icon: '🥁', blurb: 'Lock the pulse, subdivide, displace, groove.',    status: 'live' },
  { id: 'coordination',  name: 'Coordination',          icon: '🤹', blurb: 'Hand independence and interplay.',                status: 'soon' },
  { id: 'patterns',      name: 'Patterns & Vocabulary', icon: '🧩', blurb: 'Build a library of go-to phrases.',               status: 'soon' },
  { id: 'harmony',       name: 'Harmony',               icon: '🎶', blurb: 'Chords, tension, and resolution.',                status: 'live' },
  { id: 'melody',        name: 'Melody',                icon: '🎵', blurb: 'Sing on the pan; shape a line.',                  status: 'soon' },
  { id: 'composition',   name: 'Composition',           icon: '✍️', blurb: 'Turn ideas into finished pieces.',                status: 'soon' },
  { id: 'improvisation', name: 'Improvisation',         icon: '⚡', blurb: 'Play freely without freezing up.',                status: 'soon' },
  { id: 'expression',    name: 'Expression',            icon: '💫', blurb: 'Dynamics, phrasing, feel.',                       status: 'soon' },
  { id: 'collaboration', name: 'Collaboration',         icon: '👥', blurb: 'Play with others and hold your part.',            status: 'soon' },
];

let pendingGame = null; // a game to open once #games has rendered (see openGame)

export function initHandpanGames() {
  const view = document.getElementById('view-games');
  if (!view) return;

  // Always re-render on navigation to #games — a domain game can leave
  // #view-games's markup stale (e.g. Send to Studio navigates away without
  // going through this hub's own Back button).
  window.addEventListener('routeChanged', (e) => {
    if (e.detail.route !== 'games') return;
    render(view);
    if (pendingGame) {
      const gameId = pendingGame;
      pendingGame = null;
      launchGame(view, gameId);
    }
  });
  if (document.body.classList.contains('route-games')) render(view);
}

// Straight into one game, e.g. from a lesson's "Play Rhythm by Ear" button.
export function openGame(gameId) {
  const view = document.getElementById('view-games');
  if (!view || !findGame(gameId)) return;
  if (getCurrentRoute() === 'games') {
    launchGame(view, gameId);
  } else {
    pendingGame = gameId;
    navigate('games');
  }
}

/** @param {string} gameId */
export const findGame = (gameId) => Object.values(DOMAIN_GAMES).flat().find(g => g.id === gameId) ?? null;

/** @param {HTMLElement} view */
function render(view) {
  const tiles = DOMAINS.map(d => `
    <button class="hg-tile" data-domain="${d.id}" data-status="${d.status}" type="button">
      <span class="hg-tile-icon" aria-hidden="true">${d.icon}</span>
      <span class="hg-tile-body">
        <span class="hg-tile-topline">
          <span class="hg-tile-name">${d.name}</span>
          ${d.status === 'soon' ? '<span class="hg-tile-pill">Soon</span>' : ''}
        </span>
        <span class="hg-tile-blurb">${d.blurb}</span>
      </span>
    </button>
  `).join('');

  view.innerHTML = `
    <div class="hg-container">
      <button class="hg-back" type="button" aria-label="Back">← Back</button>
      <header class="hg-header">
        <p class="hg-eyebrow">The Handpan Games</p>
        <h1 class="hg-title">Sharpen your handpan game</h1>
        <p class="hg-subtitle">A growing set of games across ten skills. Pick a domain to begin.</p>
      </header>
      <div class="hg-grid">${tiles}</div>
    </div>
  `;

  view.querySelector('.hg-back')?.addEventListener('click', () => {
    if (window.history.length > 1) window.history.back();
    else navigate('dashboard');
  });

  view.querySelectorAll('.hg-tile').forEach(tile => {
    tile.addEventListener('click', () => {
      if (tile.dataset.status === 'soon') {
        tile.classList.remove('hg-nudge');
        void tile.offsetWidth; // restart the animation
        tile.classList.add('hg-nudge');
        return;
      }
      openDomainGame(view, tile.dataset.domain);
    });
  });
}

// Domains with more than one game show a small in-domain choice screen
// instead of jumping straight into a single game.
export const DOMAIN_GAMES = {
  rhythm: [
    { id: 'create-rhythm', name: 'Create Your Own Rhythm', icon: '🥁', blurb: 'Clap or tap an 8-beat rhythm, then harmonize it.' },
    { id: 'rhythm-ear', name: 'Rhythm by Ear', icon: '👂', blurb: 'Hear a rhythm, then build it on the grid.' },
    { id: 'silent-beat', name: 'Silent Beat', icon: '🔇', blurb: 'Keep the beat while the sound drops out.' },
  ],
  harmony: [
    { id: 'chord-wheel', name: 'Chord Wheel', icon: '🎡', blurb: 'Spin chords, reorder them, build a progression.' },
    { id: 'chord-play-along', name: 'Chord Play Along', icon: '🎧', blurb: 'Listen to a chord, then play it back by ear.' },
  ],
};

/** @param {string | number} domainId */
async function openDomainGame(view, domainId) {
  const games = DOMAIN_GAMES[domainId];
  if (games) {
    renderDomainChoice(view, domainId, games);
  }
}

/** @param {string} domainId */
function renderDomainChoice(view, domainId, games) {
  const domain = DOMAINS.find(d => d.id === domainId);
  if (!domain) return;
  const cards = games.map(g => `
    <button class="hg-tile" data-game="${g.id}" type="button">
      <span class="hg-tile-icon" aria-hidden="true">${g.icon}</span>
      <span class="hg-tile-body">
        <span class="hg-tile-topline"><span class="hg-tile-name">${g.name}</span></span>
        <span class="hg-tile-blurb">${g.blurb}</span>
      </span>
    </button>
  `).join('');

  view.innerHTML = `
    <div class="hg-container">
      <button class="hg-back" type="button" aria-label="Back">← Back</button>
      <header class="hg-header">
        <p class="hg-eyebrow">${domain.name}</p>
        <h1 class="hg-title">${domain.name} games</h1>
        <p class="hg-subtitle">${domain.blurb}</p>
      </header>
      <div class="hg-grid">${cards}</div>
    </div>
  `;

  view.querySelector('.hg-back')?.addEventListener('click', () => render(view));
  view.querySelectorAll('[data-game]').forEach(card => {
    card.addEventListener('click', () => launchGame(view, card.dataset.game));
  });
}

/**
 * @param {HTMLElement} view
 * @param {string} gameId
 */
async function launchGame(view, gameId) {
  if (gameId === 'create-rhythm' || gameId === 'rhythm-ear' || gameId === 'silent-beat') {
    if (!await guardBeforeReplacingGrid('You have unsaved changes in the studio. Discard them and start a new rhythm?')) return;
  }
  if (gameId === 'create-rhythm') {
    const { renderCreateRhythmGame } = await import('./create-rhythm-game.js');
    renderCreateRhythmGame(view, { onBack: () => render(view) });
  }
  if (gameId === 'rhythm-ear') {
    const { renderRhythmEarGame } = await import('./rhythm-ear-game.js');
    renderRhythmEarGame(view, { onBack: () => render(view) });
  }
  if (gameId === 'silent-beat') {
    const { renderSilentBeatGame } = await import('./silent-beat-game.js');
    renderSilentBeatGame(view, { onBack: () => render(view) });
  }
  if (gameId === 'chord-wheel') {
    const { renderChordWheelGame } = await import('./chord-wheel-game.js');
    renderChordWheelGame(view, { onBack: () => render(view) });
  }
  if (gameId === 'chord-play-along') {
    const { renderChordPlayAlong } = await import('./chord-play-along.js');
    renderChordPlayAlong(view, { onBack: () => render(view) });
  }
}
