// Import CSS
import './css/layout.css';
import './css/controls.css';
import './css/theme.css';
import './css/grid-and-labels.css';
import './css/hand-icons.css';
import './css/legend.css';
import './css/dual-grid.css';
import './css/modal.css';
import './js/features/studio/song-library.css';
import './css/transport-controls.css';
import './js/features/studio/presentation-mode.css';
import './js/features/handpan/handpanmap.css';
import './js/features/handpan/handpan-overlays.css';
import './css/hand-cursors.css';
import './css/shared-pattern-banner.css';
import './css/action-bar.css';
import './js/features/studio/measure-actions.css';
import './js/features/studio/measure-sections.css';
import './js/features/courses/course-creator.css';
import './js/features/courses/courses.css';
import './css/mic-mode.css';
import './js/features/ai-assistant/ai-assistant.css';
import './js/features/account/profile.css';
import './js/features/community/feed.css';
import './js/features/courses/course-marketplace.css';
import './js/features/calibration/calibration.css';
import './css/error.css';
import './js/features/practice/pattern-of-the-week.css';
import './js/features/games/games.css';
import './js/features/calibration/calibration.css';
import './js/features/compose/compose-wizard.css';
import './js/features/courses/glossary.css';
import './js/features/teaching/assignments.css';
import './js/audio/cal-profiles.css';

// Import JS (Ordered Dependencies)
// Using raw imports for side-effect scripts that populate 'window'
// import './js/supabase-config.js'; // Removed: File does not exist
// import './js/constants.js'; // Removed: File does not exist

// Core Logic
import './js/ui/alert.js';
import './js/engine/rhythm-core.js';
import './js/engine/grid-context.js';
import './js/engine/transport-ui.js';
import './js/engine/range-selection.js';
import './js/features/studio/measure-actions.js';
import './js/engine/notegrid.js';
import './js/engine/noteplayer.js';
import './js/features/handpan/handpanmap.js';
import './js/features/handpan/virtual-hands.js';
import './js/features/studio/compose-mode.js';
import './js/audio/transcription.js';
import './js/audio/audio-storage.js';
import './js/audio/audio-recorder.js';
import './js/features/compose/compose-wizard.js';
import './js/features/studio/groove-generator.js';
import './js/features/studio/presentation-mode.js';
import './js/engine/pattern-crud.js';
import './js/features/studio/controls.js';
import './js/features/studio/share-patterns.js';
import './js/features/studio/keyboard-shortcuts.js';
import './js/core/profile.js';
import './js/core/auth.js';
import './js/features/courses/course-creator.js';
import './js/features/courses/courses.js';
import './js/engine/history.js';
import './js/engine/chord-analyzer.js';
import './js/features/chords/chord-ui.js';

// Initialization
// Note: init.js is deferred in HTML, but here it runs last in the bundle which is correct.
import './js/core/init.js';

// Features
import './js/features/ai-assistant/ai-assistant.js';
import './js/features/community/feed.js';
import './js/features/community/community-posts.js';
import './js/features/courses/course-marketplace.js';
import './js/features/calibration/calibration.js';
import './js/features/practice/practice.js';
import './js/ui/mobile-menu.js';
import './js/features/practice/pattern-of-the-week.js';
import './js/features/studio/midi-importer.js';
import './js/features/studio/song-library.js';
import './js/features/games/games.js';
import './js/features/composer/song-composer.css';
import './js/features/composer/song-composer.js';
import './js/features/admin/admin.css'; // Admin Styles
import './js/features/admin/admin.js';   // Admin Logic
import './js/features/teaching/assignments.js';
import './js/features/practice/exercises.css';
import './js/features/practice/exercises.js';
import './js/features/practice/technique-flash-cards.css';
import './js/features/practice/technique-flash-cards.js';
import './js/features/studio/free-record.css';
import './js/features/studio/free-record.js';

// Re-exported so Playwright (tests/pan-hero.spec.js,
// tests/measure-duplicate-chord.spec.js) can reach the live singletons by
// dynamically importing this entry chunk's actual deployed URL (discovered
// at runtime via document.querySelector('script[type="module"]').src) — ES
// module caching returns the same running instances, not fresh ones. This
// works identically against Vite's dev server and a production build, where
// a plain import of the source file path (e.g. '/js/engine/grid-context.js') would
// 404 once everything is bundled into hashed /assets/*.js chunks.
export { gridA, gridB } from './js/engine/grid-context.js';
export { renderAllMeasures } from './js/engine/notegrid.js';
export { duplicateSelection } from './js/features/studio/measure-actions.js';
export { setRange } from './js/engine/range-selection.js';
export { HistoryManager } from './js/engine/history.js';
