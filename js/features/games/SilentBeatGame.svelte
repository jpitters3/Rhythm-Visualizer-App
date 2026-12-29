<!-- Silent Beat — Rhythm domain game. Each round a rhythm plays for a set
     number of measures, drops to silence while the beat keeps running, and
     comes back; in handpan mode the mic listens through the silence, in
     device mode the player keeps the pulse with the spacebar (desktop) or by
     tapping the screen (mobile). When the sound returns, the game reports how
     far the player's last silent measure drifted from the beat. Rhythms come
     from the Rhythm by Ear named-rhythm library
     (js/features/games/rhythm-ear-levels.js).

     Two ways to play:
     - Manual: one round, every setting chosen by the player.
     - Challenge: 3 rounds per level, a different rhythm each round, and each
       level rolls a random difficulty bump (slower BPM, fewer rhythm
       measures, or longer silences). -->

<script>
  import { onMount, onDestroy } from 'svelte';
  import { fly } from 'svelte/transition';
  import { Bus, BUS_EVENT } from '../../core/bus.js';
  import { unlockAudio, getAudioCtx, metroClick, playNoteByLabel } from '../../engine/noteplayer.js';
  import { turnOnMic, turnOffMic } from '../../audio/transcription.js';
  import { activeGrid, currentUser } from '../../core/state.js';
  import { renderAllMeasures } from '../../engine/notegrid.js';
  import { supabase } from '../../core/supabase-client.js';
  import { BASE_PATH } from '../../core/config.js';
  import { NAMED_RHYTHMS, BEATS_PER_MEASURE, libraryPhrase } from './rhythm-ear-levels.js';
  import { scoreHits, representativeDeviation } from './silent-beat-scoring.js';

  const DEFAULT_BPM = 80;
  const TEMPO_MIN = 40;
  const TEMPO_MAX = 240;
  const COUNT_IN = 4;
  // Notes are handed to Web Audio only this far ahead, so stopping playback
  // silences everything after the next ~0.1s.
  const LOOKAHEAD_SEC = 0.1;
  const SCHEDULER_MS = 25;

  const AUDIBLE_MIN = 1;
  const AUDIBLE_MAX = 4;
  const SILENT_MIN = 1;
  const SILENT_MAX = 8;
  const SILENCES_MIN = 1;
  const SILENCES_MAX = 4;

  const CHALLENGE_BPM_FLOOR = 90;   // level 1 range: 90–140 BPM…
  const CHALLENGE_BPM_CEIL = 140;
  const CHALLENGE_BPM_STEP = 10;    // …widening ±10 each level…
  const CHALLENGE_BPM_FLOOR_MIN = 50; // …within sane bounds
  const CHALLENGE_BPM_CEIL_MAX = 240;
  const CHALLENGE_ROUNDS = 3;
  const CHALLENGE_LEVELS = 12;

  const BPM_KEY = 'silentBeatBpm';
  const RHYTHM_KEY = 'silentBeatRhythm';
  const METRO_KEY = 'silentBeatMetro';
  const MUTE_METRO_KEY = 'silentBeatMuteMetro';
  const AUDIBLE_KEY = 'silentBeatAudible';
  const SILENT_KEY = 'silentBeatSilent';
  const SILENCES_KEY = 'silentBeatSilences';
  const MODE_KEY = 'silentBeatInputMode';
  const CHALLENGE_KEY = 'silentBeatChallenge';
  const REENTRY_KEY = 'silentBeatReentry';
  const PULSE_KEY = 'silentBeatPulse';
  const HOWTO_KEY = 'silentBeatHowToSeen';

  const MANUAL_STEPS = ['mode', 'rhythm', 'metro', 'mute', 'input', 'tempo', 'counts', 'save'];
  const CHALLENGE_STEPS = ['mode', 'style', 'metro', 'input', 'level', 'save'];
  /** @type {Record<string, string>} */
  const CONFIRM_LABELS = {
    mode: 'Continue ✓',
    style: 'Continue ✓',
    rhythm: 'Use this rhythm ✓',
    metro: 'Use this sound ✓',
    mute: 'Got it ✓',
    input: 'Use this ✓',
    tempo: 'Set the tempo ✓',
    counts: 'Looks good ✓',
    level: 'Play this level ✓',
  };

  const isTouchDevice = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

  /**
   * @template T
   * @param {string} key
   * @param {T} fallback
   * @returns {T}
   */
  function readStore(key, fallback) {
    try { return /** @type {T} */ (JSON.parse(/** @type {string} */ (localStorage.getItem(key)))) ?? fallback; } catch { return fallback; }
  }

  /** @param {string} key @param {*} value */
  function writeStore(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
  }

  /**
   * @param {*} value
   * @param {number} min
   * @param {number} max
   * @param {number} fallback
   */
  function clampInt(value, min, max, fallback) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  /** @param {number} deviationMs */
  function rating(deviationMs) {
    const abs = Math.abs(deviationMs);
    if (abs < 30) return 'Perfect!';
    if (abs < 60) return 'Great!';
    if (abs < 100) return 'Good';
    return deviationMs < 0 ? 'Early' : 'Late';
  }

  /** @param {number} deviationMs */
  function describeDeviation(deviationMs) {
    const abs = Math.abs(Math.round(deviationMs));
    const suffix = abs < 30 ? '' : ` ${deviationMs < 0 ? 'early' : 'late'}`;
    return `${rating(deviationMs)} (±${abs}ms${suffix})`;
  }

  /** @param {string} name */
  function rhythmByName(name) {
    return NAMED_RHYTHMS.find(r => r.name === name) ?? null;
  }

  /** Two-measure rhythms must return on a phrase boundary: only even silence lengths. */
  function selectedRhythmIsTwoMeasure() {
    const rhythm = rhythmName === 'none' ? null : rhythmByName(rhythmName);
    return !!rhythm && rhythm.steps === BEATS_PER_MEASURE * 2;
  }

  /** A named rhythm as mini pattern rows for its card (D/T/S per beat). */
  /** @param {typeof NAMED_RHYTHMS[number]} rhythm */
  function patternRows(rhythm) {
    const labels = libraryPhrase(rhythm).labels;
    /** @type {string[][]} */
    const rows = [];
    for (let m = 0; m < labels.length / BEATS_PER_MEASURE; m++) {
      rows.push(labels.slice(m * BEATS_PER_MEASURE, (m + 1) * BEATS_PER_MEASURE).map(l =>
        l === 'Ding' ? 'd' : (l === 'T' ? 't' : (l === 'S' ? 's' : ''))));
    }
    return rows;
  }

  /**
   * Challenge level spec — fully deterministic per level band:
   *   levels 1–4:  1-bar rhythms,  2 sound + 1–2 silence, 1 silence per round
   *   levels 5–6:  2-bar rhythms,  2 sound + 2 silence,   1 per round
   *   levels 7–8:  2-bar rhythms,  2 sound + 2 silence,   2 per round
   *   levels 9–10: 2-bar rhythms,  2 sound + 4 silence,   2 per round
   *   level 11:    6 bars of silence;  level 12: 8 bars
   * The BPM range widens ±10 per level; each round rolls its own tempo.
   * @param {number} level
   */
  function specForLevel(level) {
    const rhythmSteps = level <= 4 ? BEATS_PER_MEASURE : BEATS_PER_MEASURE * 2;
    const silence = level <= 2 ? 1 : level <= 6 ? 2 : level <= 10 ? 4 : (level === 11 ? 6 : 8);
    const silences = level <= 6 ? 1 : 2;
    const bpmFloor = Math.max(CHALLENGE_BPM_FLOOR_MIN, CHALLENGE_BPM_FLOOR - CHALLENGE_BPM_STEP * (level - 1));
    const bpmCeil = Math.min(CHALLENGE_BPM_CEIL_MAX, CHALLENGE_BPM_CEIL + CHALLENGE_BPM_STEP * (level - 1));
    return { bpmRange: [bpmFloor, bpmCeil], rhythmMeasures: 2, silence, silences, rhythmSteps };
  }

  /** @param {any[]} arr */
  function shuffled(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /**
   * @typedef {{ strikes: number, deviationMs?: number, rating?: string }} RoundResult
   * @typedef {{ startMs: number, endMs: number, reentryMs: number, reentryWallMs: number, beatsMs: number[], beatMs: number, silentBeats: number, wallBeatsMs: number[] }} SilenceWindow
   * @typedef {{ windows: SilenceWindow[], expectedBeatsMs: number[] }} StrikeWindow
   * @typedef {{ rhythm: string, audible: number, silent: number, silences: number, bpm: number }} RoundCfg
   * @typedef {{ rounds: RoundCfg[] }} Run
   */

  /** @type {{ onBack?: () => void }} */
  let { onBack } = $props();

  // Everything the wizard edits lives in memory; it is only written to (or
  // wiped from) localStorage by the final save step.
  let screen = $state('settings'); // 'settings' | 'play' | 'summary'
  let runActive = $state(false);
  let challenge = $state(Boolean(readStore(CHALLENGE_KEY, false)));
  let bpm = $state(clampInt(readStore(BPM_KEY, DEFAULT_BPM), TEMPO_MIN, TEMPO_MAX, DEFAULT_BPM));
  let rhythmName = $state(String(readStore(RHYTHM_KEY, 'none')));
  if (rhythmName !== 'none' && !rhythmByName(rhythmName)) rhythmName = 'none';
  const storedMetro = String(readStore(METRO_KEY, 'Click'));
  let metroSound = $state(/** @type {'Click' | 'Shaker'} */ (storedMetro === 'Shaker' ? 'Shaker' : 'Click'));
  let muteMetroToo = $state(Boolean(readStore(MUTE_METRO_KEY, true)));
  let audibleMeasures = $state(clampInt(readStore(AUDIBLE_KEY, 2), AUDIBLE_MIN, AUDIBLE_MAX, 2));
  let silentMeasures = $state(clampInt(readStore(SILENT_KEY, 2), SILENT_MIN, SILENT_MAX, 2));
  let silences = $state(clampInt(readStore(SILENCES_KEY, 1), SILENCES_MIN, SILENCES_MAX, 1));
  let inputMode = $state(/** @type {'handpan' | 'device'} */ (readStore(MODE_KEY, /** @type {string} */ ('handpan')) === 'device' ? 'device' : 'handpan'));
  // Re-entry mode: the whole test is one tap on the beat where the sound
  // returns — the bandmate "are we synced" exercise. Everything else is
  // judged across the whole silence.
  let reentryMode = $state(Boolean(readStore(REENTRY_KEY, false)));
  // Visual pulse during the silence: off by default — no cue, pure internal pulse.
  let pulseDuringSilence = $state(Boolean(readStore(PULSE_KEY, false)));
  let challengeLevel = $state(1);
  /** Rolled specs for the level picker, fresh each time the step is entered. */
  let levelSpecs = $state(/** @type {Record<number, { bpmRange: number[], rhythmMeasures: number, silence: number, silences: number, rhythmSteps: number }>} */ ({}));
  /** Level whose stats panel is expanded on the picker (0 = none). */
  let expandedStats = $state(0);

  let setupStep = $state('mode');
  let stepDir = $state(1);
  let phase = $state('Get ready…');
  let sub = $state('');
  let round = 0;
  let roundResults = $state(/** @type {(RoundResult | undefined)[]} */ ([]));
  let driftByRound = $state(/** @type {({ beatMs: number, lanes: { hits: { dev: number, stray: boolean, rel: number }[], durationMs: number, ticks: number[] }[] } | null)[]} */ ([]));
  let summaryLine = $state('');
  let beatKey = $state(0);
  let tapLabel = $state('Tap');
  let previewingRhythm = $state(/** @type {string | null} */ (null));
  // Live drift lane for the silence in progress: the line + dots as they
  // land; the pulse ticks are only revealed once the round is done.
  let liveWindow = $state(/** @type {{ durationMs: number } | null} */ (null));
  let liveHits = $state(/** @type {{ rel: number }[]} */ ([]));
  // The round's measures as a live strip: which are sound, which are silent,
  // and which one the game is on right now.
  let measures = $state(/** @type {('sound' | 'silence')[]} */ ([]));
  let liveMeasure = $state(-1);
  let roundDone = $state(false);
  // Autoplay-style countdown between rounds (0 = not counting).
  let countdownLeft = $state(0);
  let countdownCancelled = $state(false);
  const COUNTDOWN_SEC = 5;
  const COUNTDOWN_RING_C = 2 * Math.PI * 17;
  // Level-complete gap: longer, and it advances to the next level on its own.
  const LEVEL_COUNTDOWN_SEC = 15;
  // One replay per level: replayRound spends it, a fresh run restores it.
  let replaysLeft = $state(1);
  // Per-level score history from the DB: level → one entry per completed
  // run (avg drift, per-round detail, timestamp), oldest first.
  // localStorage is not used for scores on purpose.
  let levelHistory = $state(/** @type {Record<number, { avg: number, rounds: { bpm: number, deviationMs: number | null, strikes: number }[], at: string }[]>} */ ({}));

  const steps = $derived(challenge ? CHALLENGE_STEPS : MANUAL_STEPS);
  /** @type {{ name: string, about: string, rows?: string[][] }[]} */
  const rhythmCards = [
    { name: 'none', about: 'Just the metronome — pure pulse training.' },
    ...NAMED_RHYTHMS.map(r => ({ name: r.name, about: r.about, rows: patternRows(r) })),
  ];

  const stepIndex = $derived(steps.indexOf(setupStep));
  const isFirstStep = $derived(stepIndex <= 0);
  const tempoMinusDisabled = $derived(bpm <= TEMPO_MIN);
  const tempoPlusDisabled = $derived(bpm >= TEMPO_MAX);

  const chips = $derived(roundResults.map((r, i) => ({
    label: r && r.strikes > 0
      ? describeDeviation(/** @type {number} */ (r.deviationMs))
      : (r ? (reentryMode ? 'no tap heard' : 'no strikes heard') : `Round ${i + 1}`),
    cls: r ? (r.strikes > 0 ? 'sb-chip-done' : 'sb-chip-miss') : 'sb-chip-pending',
  })));

  // Non-reactive game internals.
  /** @type {Run | null} */
  let run = null;
  /** @type {(() => void) | null} */
  let playScheduler = null;
  /** @type {number[]} */
  let cueTimers = [];
  /** @type {{ time: number, wall?: number }[]} */
  let strikes = [];
  /** @type {StrikeWindow | null} */
  let strikeWindow = null;
  /** @type {{ labels: any[], measures: number } | null} */
  let gridSnapshot = null;
  /** @type {number[]} */
  let taps = [];
  let lastTapAt = 0;
  let cleanedUp = false;
  /** @type {number[]} */
  let previewTimers = [];
  /** @type {number | null} */
  let tempoPreviewTimer = null;
  let tempoPreviewToken = 0;
  // performance.now() → audio-clock ms offset, captured each round, so
  // device-mode taps can be scored against scheduled beat times.
  let tapClockOffset = 0;

  /** @type {HTMLDialogElement | null} */
  let howtoDialog = $state(null);

  function setPhase(/** @type {string} */ text, /** @type {string} */ subText = '') {
    phase = text;
    sub = subText;
  }

  // --- Run construction ---

  /** The run about to be played, from the current wizard choices. */
  function buildRun() {
    if (challenge) {
      const spec = levelSpecs[challengeLevel] ?? specForLevel(challengeLevel);
      const pool = NAMED_RHYTHMS.filter(r => r.steps === spec.rhythmSteps);
      const rhythms = shuffled(pool).slice(0, CHALLENGE_ROUNDS).map(r => r.name);
      const [bpmFloor, bpmCeil] = spec.bpmRange;
      return {
        rounds: rhythms.map((rhythm) => {
          // Every round rolls its own tempo inside the level's range; every
          // cycle of the round shares the level's sound:silence ratio.
          const bpm = bpmFloor + Math.floor(Math.random() * (bpmCeil - bpmFloor + 1));
          return {
            rhythm,
            audible: spec.rhythmMeasures,
            silent: spec.silence,
            silences: spec.silences,
            bpm,
          };
        }),
      };
    }
    return {
      rounds: [{ rhythm: rhythmName, audible: audibleMeasures, silent: silentMeasures, silences, bpm }],
    };
  }

  function roundLabel(/** @type {Run} */ r) {
    const roundCount = `Round ${round + 1} of ${r.rounds.length}`;
    const cfg = r.rounds[round];
    const name = cfg.rhythm === 'none' ? 'Metronome only' : cfg.rhythm;
    const level = challenge ? `Level ${challengeLevel} · ` : '';
    const mark = reentryMode ? ' · 🎯' : (challenge ? ' · 🎲' : '');
    return `${level}${roundCount} · ${name} · ${cfg.bpm} BPM${mark}`;
  }

  // --- Step previews ---

  // Rhythm previews stop the moment the wizard leaves the rhythm step.
  $effect(() => {
    if (screen === 'settings' && setupStep === 'rhythm') return;
    stopRhythmPreview();
  });

  // The tempo step plays a live metronome that re-times as bpm changes
  // (the scheduler reads bpm every beat).
  $effect(() => {
    if (screen === 'settings' && setupStep === 'tempo') {
      startTempoPreview();
      return () => stopTempoPreview();
    }
  });

  // Fresh difficulty rolls each time the level picker opens.
  $effect(() => {
    if (screen === 'settings' && setupStep === 'level') {
      levelSpecs = Object.fromEntries(
        Array.from({ length: CHALLENGE_LEVELS }, (_, i) => [i + 1, specForLevel(i + 1)]));
      loadLevelHistory();
    }
  });

  // The table is cast: the generated DB types only know tables that existed
  // when npm run db:types last ran.
  const SCORES_TABLE = /** @type {any} */ ('silent_beat_scores');

  async function loadLevelHistory() {
    if (!currentUser) {
      levelHistory = {};
      return;
    }
    try {
      const { data, error } = await supabase.from(SCORES_TABLE)
        .select('level, avg_drift_ms, rounds, created_at')
        .eq('user_id', currentUser.id)
        .order('created_at', { ascending: true })
        .limit(1000);
      if (error) {
        console.error('[silent-beat] Failed to load level history:', error.message);
        return;
      }
      if (!data) return;
      /** @type {Record<number, { avg: number, rounds: { bpm: number, deviationMs: number | null, strikes: number }[], at: string }[]>} */
      const hist = {};
      for (const row of /** @type {any} */ (data)) {
        (hist[row.level] ??= []).push({ avg: row.avg_drift_ms, rounds: row.rounds ?? [], at: row.created_at });
      }
      levelHistory = hist;
    } catch (err) {
      console.error('[silent-beat] Failed to load level history:', err);
    }
  }

  /**
   * Record a finished level in the DB and mirror it into the local history
   * so the picker updates without a refetch. Never blocks the game.
   * @param {number} avgDriftMs
   */
  async function saveLevelScore(avgDriftMs) {
    if (!currentUser || !run) return;
    const currentRun = run;
    const rounds = roundResults.map((r, i) => ({
      bpm: currentRun.rounds[i]?.bpm ?? 0,
      deviationMs: r?.deviationMs ?? null,
      strikes: r?.strikes ?? 0,
    }));
    try {
      const { error } = await supabase.from(SCORES_TABLE).insert({
        user_id: currentUser.id,
        level: challengeLevel,
        avg_drift_ms: avgDriftMs,
        rounds,
      });
      if (error) {
        console.error('[silent-beat] Failed to save level score:', error.message);
        return;
      }
      const entry = { avg: avgDriftMs, rounds, at: new Date().toISOString() };
      levelHistory = { ...levelHistory, [challengeLevel]: [...(levelHistory[challengeLevel] ?? []), entry] };
    } catch (err) {
      console.error('[silent-beat] Failed to save level score:', err);
    }
  }

  /** Points for the level-card sparkline: last 12 scores scaled into a 100×24 box. */
  function sparkPoints(/** @type {number[]} */ scores) {
    const recent = scores.slice(-12);
    const max = Math.max(...recent, 1);
    return recent.map((v, i) =>
      `${recent.length > 1 ? i * (100 / (recent.length - 1)) : 50},${22 - (v / max) * 18}`).join(' ');
  }

  /** @param {string} at */
  function formatRunAt(/** @type {string} */ at) {
    const d = new Date(at);
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  // Round-end sounds: Rhythm by Ear's success chime (public/assets/audio/
  // success.mp3); a lost round plays the same buffer pitched down.
  /** @type {AudioBuffer | null} */
  let chimeBuffer = null;
  /** @type {Promise<AudioBuffer | null> | null} */
  let chimeLoading = null;

  function loadChime() {
    const audioCtx = getAudioCtx();
    if (!audioCtx) return Promise.resolve(null);
    chimeLoading ??= fetch(`${BASE_PATH}assets/audio/success.mp3`)
      .then(res => res.arrayBuffer())
      .then(data => audioCtx.decodeAudioData(data))
      .then(buffer => { chimeBuffer = buffer; return buffer; })
      .catch(err => {
        chimeLoading = null; // retry next time
        console.warn('[silent-beat] Could not load round chime', err);
        return null;
      });
    return chimeLoading;
  }

  /** @param {boolean} won */
  async function playRoundSound(won) {
    await unlockAudio();
    const audioCtx = getAudioCtx();
    if (!audioCtx || cleanedUp) return;
    const buffer = chimeBuffer ?? await loadChime();
    if (!buffer) return;
    const src = audioCtx.createBufferSource();
    const gain = audioCtx.createGain();
    src.buffer = buffer;
    src.playbackRate.value = won ? 1 : 0.55;
    gain.gain.value = 0.6;
    src.connect(gain);
    gain.connect(audioCtx.destination);
    src.start();
  }

  // Device mode: the spacebar keeps the pulse on desktop.
  $effect(() => {
    if (screen === 'play' && inputMode === 'device') {
      /** @param {KeyboardEvent} e */
      const onKey = (e) => {
        if (e.code !== 'Space' || e.repeat) return;
        e.preventDefault();
        recordTap(performance.now());
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }
  });

  function stopRhythmPreview() {
    previewingRhythm = null;
    previewTimers.forEach(clearTimeout);
    previewTimers = [];
  }

  /** Preview a rhythm card: first tap plays, second tap stops. */
  async function toggleRhythmPreview(/** @type {string} */ name) {
    rhythmName = name;
    // A two-measure phrase can only come back on phrase boundaries: its
    // audible and silent stretches must each be a multiple of two measures.
    if (selectedRhythmIsTwoMeasure()) {
      if (silentMeasures % 2 === 1) silentMeasures += 1;
      if (audibleMeasures % 2 === 1) audibleMeasures += 1;
    }
    if (previewingRhythm === name) {
      stopRhythmPreview();
      return;
    }
    stopRhythmPreview();
    const rhythm = name === 'none' ? null : rhythmByName(name);
    const labels = rhythm ? libraryPhrase(rhythm).labels : null;
    const beats = labels ? labels.length : BEATS_PER_MEASURE;
    await unlockAudio();
    const audioCtx = getAudioCtx();
    if (!audioCtx || cleanedUp) return;
    const beatSec = 60 / bpm;
    const loops = 2;
    const totalBeats = beats * loops;
    const t0 = audioCtx.currentTime + 0.08;
    const endAt = t0 + totalBeats * beatSec;
    previewingRhythm = name;
    let next = t0;
    let step = 0;
    const tick = () => {
      const now = audioCtx.currentTime;
      while (next < now + LOOKAHEAD_SEC && step < totalBeats) {
        const d = Math.max(0, next - now);
        const idx = step % beats;
        if (labels) {
          if (labels[idx]) playNoteByLabel(labels[idx], idx, d);
        } else {
          metroClick(idx % 4 === 0 ? 'downbeat' : 'beat', d, metroSound);
        }
        next += beatSec;
        step++;
      }
      if (now >= endAt || previewingRhythm !== name) {
        if (previewingRhythm === name) previewingRhythm = null;
        return;
      }
      previewTimers.push(setTimeout(tick, SCHEDULER_MS));
    };
    tick();
  }

  async function startTempoPreview() {
    const token = ++tempoPreviewToken;
    await unlockAudio();
    const audioCtx = getAudioCtx();
    if (!audioCtx || cleanedUp || token !== tempoPreviewToken) return;
    let next = audioCtx.currentTime + 0.1;
    let step = 0;
    const tick = () => {
      if (token !== tempoPreviewToken) return;
      const now = audioCtx.currentTime;
      // bpm is read per beat, so stepper/tap changes apply immediately.
      while (next < now + 0.15) {
        metroClick(step % 4 === 0 ? 'downbeat' : 'beat', Math.max(0, next - now), metroSound);
        next += 60 / bpm;
        step++;
      }
      tempoPreviewTimer = setTimeout(tick, 40);
    };
    tick();
  }

  function stopTempoPreview() {
    tempoPreviewToken++;
    if (tempoPreviewTimer) clearTimeout(tempoPreviewTimer);
    tempoPreviewTimer = null;
  }

  /** Tap a metronome-sound card: preview four clicks with that sound. */
  function pickMetro(/** @type {'Click' | 'Shaker'} */ sound) {
    metroSound = sound;
    const beatSec = 60 / bpm;
    for (let i = 0; i < 4; i++) {
      metroClick(i % 4 === 0 ? 'downbeat' : 'beat', i * beatSec, sound);
    }
  }

  // --- Wizard ---

  function confirmStep() {
    stopRhythmPreview();
    stepDir = 1;
    setupStep = steps[Math.min(stepIndex + 1, steps.length - 1)];
  }

  function stepBack() {
    stopRhythmPreview();
    stepDir = -1;
    setupStep = steps[Math.max(stepIndex - 1, 0)];
  }

  /** Reopen the wizard near the end (stop/summary), at the last real step. */
  function goToSetup() {
    stopPlayback(); // also cancels a running level countdown
    stopRhythmPreview();
    stopTempoPreview();
    setupStep = steps[steps.length - 2];
    stepDir = -1;
    screen = 'settings';
  }

  /** @param {'manual' | 'challenge'} m */
  function pickSetupMode(m) {
    challenge = m === 'challenge';
    // Challenge is always played in total silence.
    if (challenge) muteMetroToo = true;
  }

  /** @param {boolean} on */
  function pickReentry(on) {
    reentryMode = on;
  }

  /** @param {boolean} save */
  function finishSetup(save) {
    const keys = [BPM_KEY, RHYTHM_KEY, METRO_KEY, MUTE_METRO_KEY, AUDIBLE_KEY, SILENT_KEY, SILENCES_KEY,
      MODE_KEY, CHALLENGE_KEY, REENTRY_KEY, PULSE_KEY];
    if (save) {
      writeStore(BPM_KEY, bpm);
      writeStore(RHYTHM_KEY, rhythmName);
      writeStore(METRO_KEY, metroSound);
      writeStore(MUTE_METRO_KEY, muteMetroToo);
      writeStore(AUDIBLE_KEY, audibleMeasures);
      writeStore(SILENT_KEY, silentMeasures);
      writeStore(SILENCES_KEY, silences);
      writeStore(MODE_KEY, inputMode);
      writeStore(CHALLENGE_KEY, challenge);
      writeStore(REENTRY_KEY, reentryMode);
      writeStore(PULSE_KEY, pulseDuringSilence);
    } else {
      keys.forEach(k => { try { localStorage.removeItem(k); } catch { /* private mode */ } });
    }
    startGame();
  }

  /**
   * @param {'tempo' | 'audible' | 'silent' | 'silences'} setting
   * @param {number} delta
   */
  function changeSetting(setting, delta) {
    if (setting === 'tempo') bpm = clampInt(bpm + delta, TEMPO_MIN, TEMPO_MAX, DEFAULT_BPM);
    // Two-measure rhythms step audible/silence two measures at a time so the
    // phrase always comes back on a boundary.
    const pair = selectedRhythmIsTwoMeasure();
    if (setting === 'audible') {
      audibleMeasures = pair
        ? clampInt(audibleMeasures + delta * 2, 2, AUDIBLE_MAX, 2)
        : clampInt(audibleMeasures + delta, AUDIBLE_MIN, AUDIBLE_MAX, 2);
    }
    if (setting === 'silent') {
      silentMeasures = pair
        ? clampInt(silentMeasures + delta * 2, 2, SILENT_MAX, 2)
        : clampInt(silentMeasures + delta, SILENT_MIN, SILENT_MAX, 2);
    }
    if (setting === 'silences') silences = clampInt(silences + delta, SILENCES_MIN, SILENCES_MAX, 1);
  }

  function onTapTempo() {
    const now = performance.now();
    if (now - lastTapAt > 2000) taps = [];
    lastTapAt = now;
    taps.push(now);
    if (taps.length > 5) taps.shift();
    if (taps.length < 2) {
      tapLabel = 'Tap';
      return;
    }
    const intervals = taps.slice(1).map((t, i) => t - taps[i]);
    const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    bpm = clampInt(Math.round(60000 / avg), TEMPO_MIN, TEMPO_MAX, DEFAULT_BPM);
    tapLabel = `Tap (${bpm})`;
  }

  // --- Cleanup ---

  onMount(() => {
    if (!readStore(HOWTO_KEY, false)) howtoDialog?.showModal();
  });

  /** @param {{ detail: { route: string } }} e */
  function onRouteChanged(e) {
    if (e.detail.route !== 'games') cleanup();
  }

  onMount(() => {
    window.addEventListener('routeChanged', onRouteChanged);
    return () => window.removeEventListener('routeChanged', onRouteChanged);
  });

  onDestroy(cleanup);

  // Idempotent: stops the run, releases the mic and restores the grid.
  export function cleanup() {
    if (cleanedUp) return;
    cleanedUp = true;
    runActive = false;
    stopPlayback();
    stopRhythmPreview();
    stopTempoPreview();
    turnOffMic();
    Bus.off(BUS_EVENT.NOTE_DETECTED, onNoteDetected);
    Bus.off(BUS_EVENT.ACCENT_DETECTED, onAccentDetected);
    restoreGrid();
  }

  function goBack() {
    cleanup();
    onBack?.();
  }

  // The mic writes detected strikes into the Studio grid whenever it is on
  // (transcription's recordNoteToGrid). Snapshot the open phrase before a run
  // and put it back when the game closes.
  function snapshotGrid() {
    if (gridSnapshot) return;
    gridSnapshot = { labels: activeGrid.innerLabels.slice(), measures: activeGrid.measures };
  }

  function restoreGrid() {
    const snap = gridSnapshot;
    gridSnapshot = null;
    if (!snap) return;
    activeGrid.innerLabels = snap.labels.slice();
    if (activeGrid.measures !== snap.measures && typeof activeGrid.setMeasures === 'function') {
      activeGrid.setMeasures(snap.measures);
    }
    renderAllMeasures(activeGrid);
  }

  // --- Game flow ---

  async function startGame() {
    screen = 'play';
    runActive = true;
    round = 0;
    roundResults = [];
    driftByRound = [];
    replaysLeft = 1; // one replay per level
    liveWindow = null;
    liveHits = [];
    roundDone = false;
    countdownLeft = 0;
    countdownCancelled = false;
    tapLabel = 'Tap';
    stopRhythmPreview();
    stopTempoPreview();
    snapshotGrid();
    run = buildRun();

    Bus.off(BUS_EVENT.NOTE_DETECTED, onNoteDetected);
    Bus.off(BUS_EVENT.ACCENT_DETECTED, onAccentDetected);
    if (inputMode === 'handpan') {
      Bus.on(BUS_EVENT.NOTE_DETECTED, onNoteDetected);
      Bus.on(BUS_EVENT.ACCENT_DETECTED, onAccentDetected);
      try {
        await turnOnMic();
      } catch {
        // No mic (or permission denied): the game still runs, rounds just
        // score "no strikes heard".
      }
    }

    startRound();
  }

  function onStopBtn() {
    if (runActive) {
      stopRun();
    } else {
      goToSetup();
    }
  }

  function stopRun() {
    runActive = false;
    stopPlayback();
    turnOffMic();
    countdownLeft = 0;
    countdownCancelled = false;
    setPhase('Stopped', 'Back to the setup, or start again.');
  }

  function startRound() {
    if (!runActive || cleanedUp || !run) return;
    stopPlayback();
    strikes = [];
    strikeWindow = null;
    liveWindow = null;
    liveHits = [];
    liveMeasure = -1;
    roundDone = false;
    countdownLeft = 0;
    countdownCancelled = false;

    const roundSub = roundLabel(/** @type {Run} */ (run));
    setPhase('Get ready…', roundSub);

    playRound(/** @type {Run} */ (run), roundSub).then(() => finishRound());
  }

  /**
   * Plays one round of the run: count-in, audible measures, then
   * `cfg.silences` cycles of silent measures followed by a re-entry measure.
   * Resolves when the last event has sounded.
   * @param {Run} r
   * @param {string} roundSub
   * @returns {Promise<void>}
   */
  async function playRound(r, roundSub) {
    await unlockAudio();
    const audioCtx = getAudioCtx();
    if (!audioCtx || cleanedUp) return;

    const cfg = r.rounds[round];
    const labels = cfg.rhythm === 'none' ? null : libraryPhrase(/** @type {any} */ (rhythmByName(cfg.rhythm))).labels;
    const beatSec = 60 / cfg.bpm;
    const t0 = audioCtx.currentTime + 0.15;
    tapClockOffset = t0 * 1000 - performance.now();
    const beatsPerMeasure = BEATS_PER_MEASURE;
    const audibleBeats = cfg.audible * beatsPerMeasure;
    const silentBeats = cfg.silent * beatsPerMeasure;
    // A two-measure phrase must return on a phrase boundary, so its re-entry
    // is two measures; one-measure rhythms return after one.
    const reentryBeats = (labels && labels.length === beatsPerMeasure * 2 ? 2 : 1) * beatsPerMeasure;
    const reentryMeasures = reentryBeats / beatsPerMeasure;
    // The measure strip for this round: the audible measures, then per
    // silence the silent measures followed by the re-entry measures.
    /** @type {('sound' | 'silence')[]} */
    const measureMap = [];
    for (let m = 0; m < cfg.audible; m++) measureMap.push('sound');
    for (let k = 0; k < cfg.silences; k++) {
      for (let m = 0; m < cfg.silent; m++) measureMap.push('silence');
      for (let m = 0; m < reentryMeasures; m++) measureMap.push('sound');
    }
    measures = measureMap;
    liveMeasure = -1;
    const cycleBeats = silentBeats + reentryBeats;
    const totalBeats = COUNT_IN + audibleBeats + cfg.silences * cycleBeats;

    /** Rhythm notes and metronome, or just the metronome. */
    const metro = (/** @type {'downbeat' | 'beat'} */ kind, /** @type {number} */ d) => {
      metroClick(kind, d, metroSound);
    };

    /** @type {{ at: number, beatIdx: number, window: SilenceWindow | null, play: (d: number) => void, cue: (() => void) | null }[]} */
    const events = [];
    /** @type {number[]} */
    const expectedBeatsMs = [];
    /** @type {SilenceWindow[]} */
    const windows = [];
    for (let k = 0; k < cfg.silences; k++) {
      const startBeat = COUNT_IN + audibleBeats + k * cycleBeats;
      const endBeat = startBeat + silentBeats;
      windows.push({
        startMs: (t0 + startBeat * beatSec) * 1000,
        endMs: (t0 + endBeat * beatSec) * 1000,
        // The beat where the sound returns is part of the test: taps on it
        // are judged against it, not against the last silent beat.
        reentryMs: (t0 + endBeat * beatSec) * 1000,
        reentryWallMs: 0,
        beatsMs: [],
        beatMs: beatSec * 1000,
        silentBeats,
        wallBeatsMs: [],
      });
    }

    for (let i = 0; i < totalBeats; i++) {
      const at = t0 + i * beatSec;
      const beatIdx = i - COUNT_IN; // -COUNT_IN..-1 during the count-in
      const inCount = beatIdx < 0;
      const inAudible = beatIdx >= 0 && beatIdx < audibleBeats;
      const rem = beatIdx - audibleBeats;
      const cyclePos = rem >= 0 ? rem % cycleBeats : 0;
      const cycle = rem >= 0 ? Math.floor(rem / cycleBeats) : 0;
      const inSilent = rem >= 0 && cyclePos < silentBeats;
      const soundOn = inAudible || (rem >= 0 && !inSilent);
      const label = labels ? labels[((beatIdx % labels.length) + labels.length) % labels.length] : '';
      const isDownbeat = !inCount && beatIdx % beatsPerMeasure === 0;

      const win = beatIdx >= 0 ? windows.find(w => {
        const ms = at * 1000;
        return ms >= w.startMs && ms < w.endMs;
      }) ?? null : null;

      events.push({
        at,
        beatIdx,
        window: win,
        play: (/** @type {number} */ d) => {
          if (inCount) {
            metroClick('beat', d, 'Shaker');
          } else if (soundOn) {
            metro(isDownbeat ? 'downbeat' : 'beat', d);
            if (label) playNoteByLabel(label, beatIdx, d);
          } else if (!muteMetroToo) {
            metro(isDownbeat ? 'downbeat' : 'beat', d);
          }
        },
        cue: inCount ? null : () => {
          // The wall-clock time this beat actually fired. Device taps are
          // scored against these, so taps and the pulse always share one
          // observation timeline — even where the audio clock drifts from
          // the wall clock (headless browsers without an audio device).
          if (win) win.wallBeatsMs.push(performance.now());
          // Advance the measure strip.
          liveMeasure = Math.max(liveMeasure, Math.min(measureMap.length - 1, Math.floor(beatIdx / beatsPerMeasure)));
          // The pulse light stays dark through the silence unless the
          // player asked for it — no visual cue, pure internal pulse.
          if (soundOn || pulseDuringSilence) beatKey++;
          if (beatIdx === 0) setPhase('Listen & play along', roundSub);
          if (inSilent && cyclePos === 0) {
            setPhase(`Silent — keep playing! (${cycle + 1}/${cfg.silences})`, roundSub);
            // No live dots in re-entry mode: the reveal IS the result.
            if (!reentryMode) liveWindow = { durationMs: (silentBeats + 1) * beatSec * 1000 };
            liveHits = [];
          }
          if (soundOn && !inAudible && cyclePos === silentBeats) {
            setPhase('Sound back!', roundSub);
            // This beat is this window's re-entry: remember when it fired so
            // taps on it are judged against it. The beat itself sits OUTSIDE
            // the window (win is null here) — address the window by cycle.
            const reentryWindow = windows[cycle];
            if (reentryWindow) {
              reentryWindow.reentryWallMs = performance.now();
              reentryWindow.wallBeatsMs.push(reentryWindow.reentryWallMs);
            }
          }
        },
      });
      if (!inCount) {
        const beatMs = at * 1000;
        expectedBeatsMs.push(beatMs);
        if (win) win.beatsMs.push(beatMs);
      }
    }
    // The re-entry beat is a reference too: append it to each window's beats.
    for (const w of windows) w.beatsMs.push(w.reentryMs);

    strikeWindow = { windows, expectedBeatsMs };

    const endAt = t0 + totalBeats * beatSec;
    let next = 0;
    /** @type {Promise<void>} */
    const done = new Promise((resolve) => {
      const tick = () => {
        const now = audioCtx.currentTime;
        while (next < events.length && events[next].at < now + LOOKAHEAD_SEC) {
          const ev = events[next++];
          const delay = Math.max(0, ev.at - now);
          ev.play(delay);
          if (ev.cue) cueTimers.push(setTimeout(ev.cue, delay * 1000));
        }
        if (now >= endAt || cleanedUp || !runActive || playScheduler !== tick) {
          if (playScheduler === tick) playScheduler = null;
          resolve();
          return;
        }
        playScheduler = tick;
        cueTimers.push(setTimeout(tick, SCHEDULER_MS));
      };
      playScheduler = tick;
      tick();
    });
    await done;
  }

  function stopPlayback() {
    playScheduler = null;
    cueTimers.forEach(clearTimeout);
    cueTimers = [];
  }

  function finishRound() {
    if (cleanedUp || !runActive || screen !== 'play') return;

    const win = strikeWindow;
    const beatMs = 60000 / /** @type {Run} */ (run).rounds[round].bpm;
    /** @type {RoundResult} */
    let result;
    /** @type {{ beatMs: number, lanes: { hits: { dev: number, stray: boolean, rel: number }[], durationMs: number, ticks: number[] }[] } | null} */
    let drift = null;
    if (!win) {
      result = { strikes: 0 };
    } else {
      // Each strike is matched against the pulse beats of ITS OWN silence
      // window — including the re-entry beat, where a comeback tap belongs.
      // Strikes are matched on the clock they were recorded in (audio for
      // mic strikes, wall for device taps — the two can drift apart).
      const inWindow = strikes.filter(s => win.windows.some(w => inSilence(w, s)));
      const lanes = win.windows.map((w) => {
        const useWall = strikes.length ? strikes[0].wall !== undefined : false;
        if (reentryMode) {
          // The bandmate test: only the tap nearest the re-entry beat counts.
          const reentryT = useWall ? w.reentryWallMs : w.reentryMs;
          const half = beatMs / 2;
          const candidates = strikes
            .map(s => ({ s, t: s.wall ?? s.time }))
            .filter(c => Math.abs(c.t - reentryT) <= half);
          const chosen = candidates.length
            ? candidates.reduce((a, b) => (Math.abs(a.t - reentryT) <= Math.abs(b.t - reentryT) ? a : b))
            : null;
          const hits = chosen ? [{
            dev: chosen.t - reentryT,
            stray: Math.abs(chosen.t - reentryT) > half * 0.9,
            rel: half + (chosen.t - reentryT),
          }] : [];
          return { hits, durationMs: beatMs, ticks: [half] };
        }
        const beats = useWall ? w.wallBeatsMs : w.beatsMs;
        const hits = strikes.filter(s => inSilence(w, s)).map((s) => {
          const t = s.wall ?? s.time;
          let nearest = beats[0] ?? (useWall ? wallStart(w) : w.startMs);
          for (const b of beats) {
            if (Math.abs(b - t) < Math.abs(nearest - t)) nearest = b;
          }
          const dev = t - nearest;
          return { dev, stray: Math.abs(dev) > beatMs * 0.45, rel: relInWindow(w, s) };
        });
        return {
          hits,
          durationMs: (w.silentBeats + 1) * beatMs,
          ticks: Array.from({ length: w.silentBeats + 1 }, (_, i) => i * beatMs),
        };
      });
      drift = { beatMs, lanes };
      // Magnitude from mean |deviation| (never cancels), direction from the
      // median (robust to strikes that snapped to the next beat mid-drift).
      const score = scoreHits(lanes.flatMap(l => l.hits));
      if (!score) {
        result = { strikes: 0 };
      } else {
        const rep = representativeDeviation(score);
        result = { strikes: inWindow.length, deviationMs: rep, rating: rating(rep) };
      }
    }
    roundResults[round] = result;
    driftByRound[round] = drift;
    roundDone = true;
    playRoundSound(result.strikes > 0);
    setPhase(
      result.strikes > 0 ? describeDeviation(/** @type {number} */ (result.deviationMs)) : (reentryMode ? 'No tap near the comeback' : 'No strikes heard'),
      result.strikes > 0 ? 'That was your silence.' : (reentryMode ? 'Tap the spacebar right when the sound returns.' : 'We could not hear you — check the mic permission.')
    );

    round++;
    const total = /** @type {Run} */ (run).rounds.length;
    if (round < total) {
      startCountdown();
    } else {
      cueTimers.push(setTimeout(showSummary, 1800));
    }
  }

  // Autoplay-style gap between rounds: a 5s ring the player can cancel to
  // linger on the results and move on manually.
  function startCountdown() {
    countdownLeft = COUNTDOWN_SEC;
    countdownCancelled = false;
    const iv = setInterval(() => {
      countdownLeft = Math.max(0, countdownLeft - 0.1);
      if (countdownLeft <= 0) {
        clearInterval(iv);
        startRound();
      }
    }, 100);
    cueTimers.push(iv);
  }

  function cancelCountdown() {
    stopPlayback(); // clears the countdown interval too
    countdownLeft = 0;
    countdownCancelled = true;
  }

  // Skip the wait and jump straight into the next round / level.
  function skipToNextRound() {
    stopPlayback();
    countdownLeft = 0;
    countdownCancelled = false;
    startRound();
  }

  // Replay the round that just ended, replacing its result. One per level.
  function replayRound() {
    if (!run || cleanedUp || replaysLeft <= 0) return;
    replaysLeft--;
    stopPlayback(); // clears the countdown interval too
    countdownLeft = 0;
    countdownCancelled = false;
    round = Math.max(0, round - 1); // finishRound already advanced past it
    roundResults = roundResults.slice(0, round);
    driftByRound = driftByRound.slice(0, round);
    startRound();
  }

  function skipToNextLevel() {
    stopPlayback();
    countdownLeft = 0;
    countdownCancelled = false;
    nextLevel();
  }

  function showSummary() {
    if (cleanedUp) return;
    turnOffMic(); // the run is over; nothing listens until "Play again"
    const scored = /** @type {RoundResult[]} */ (roundResults.filter(r => r && r.strikes > 0));
    const level = challenge ? `Level ${challengeLevel} complete. ` : '';
    const avg = scored.length
      ? scored.reduce((a, r) => a + Math.abs(/** @type {number} */ (r.deviationMs)), 0) / scored.length
      : null;
    if (scored.length === 0) {
      summaryLine = `${level}No strikes were heard — grant mic access and try again.`;
    } else {
      const best = scored.reduce((a, r) => (Math.abs(/** @type {number} */ (r.deviationMs)) < Math.abs(/** @type {number} */ (a.deviationMs)) ? r : a));
      summaryLine = `${level}Average drift ±${Math.round(/** @type {number} */ (avg))}ms across ${scored.length} round${scored.length === 1 ? '' : 's'} · best round: ${describeDeviation(/** @type {number} */ (best.deviationMs))}`;
    }
    screen = 'summary';
    if (challenge && avg !== null) saveLevelScore(avg);
    if (challenge && challengeLevel < CHALLENGE_LEVELS) startLevelCountdown();
  }

  // After a level: a longer countdown that advances to the next level on its
  // own — the player can cancel to linger on their results.
  function startLevelCountdown() {
    countdownLeft = LEVEL_COUNTDOWN_SEC;
    countdownCancelled = false;
    const iv = setInterval(() => {
      countdownLeft = Math.max(0, countdownLeft - 0.1);
      if (countdownLeft <= 0) {
        clearInterval(iv);
        nextLevel();
      }
    }, 100);
    cueTimers.push(iv);
  }

  function nextLevel() {
    if (cleanedUp) return;
    stopPlayback();
    challengeLevel = Math.min(challengeLevel + 1, CHALLENGE_LEVELS);
    countdownLeft = 0;
    countdownCancelled = false;
    startGame();
  }

  // --- Mic / tap events ---

  /** @param {CustomEvent} e */
  function onNoteDetected(e) {
    recordStrike(/** @type {number} */ (/** @type {{ time?: number }} */ (e.detail)?.time));
  }

  /** @param {CustomEvent} e */
  function onAccentDetected(e) {
    recordStrike(/** @type {number} */ (/** @type {{ time?: number }} */ (e.detail)?.time));
  }

  /** Wall-clock start of a silence window (first beat's cue time). */
  /** @param {SilenceWindow} w */
  function wallStart(w) {
    return w.wallBeatsMs[0] ?? Infinity;
  }

  /** Wall-clock end of a silence window (first beat + the window's beats). */
  /** @param {SilenceWindow} w */
  function wallEnd(w) {
    const s = w.wallBeatsMs[0];
    return s === undefined ? -Infinity : s + w.silentBeats * w.beatMs;
  }

  /** @param {SilenceWindow} w @param {{ time: number, wall?: number }} s */
  function inSilence(w, s) {
    // The window closes half a beat past its end so a tap ON the re-entry
    // beat is recorded (and matched against that beat, not the last silent one).
    return s.wall !== undefined
      ? (s.wall >= wallStart(w) && s.wall < wallEnd(w) + w.beatMs / 2)
      : (s.time >= w.startMs && s.time < w.endMs + w.beatMs / 2);
  }

  /** Position (ms) of a strike relative to the start of its silence window. */
  /** @param {SilenceWindow} w @param {{ time: number, wall?: number }} s */
  function relInWindow(w, s) {
    const useWall = s.wall !== undefined;
    const t = useWall ? /** @type {number} */ (s.wall) : s.time;
    return t - (useWall ? wallStart(w) : w.startMs);
  }

  /** Record a strike and mirror it onto the live drift lane. */
  /** @param {{ time: number, wall?: number }} s */
  function pushStrike(s) {
    strikes.push(s);
    const win = strikeWindow;
    const w = win?.windows.find(win => inSilence(win, s));
    if (w && liveWindow) liveHits = [...liveHits, { rel: relInWindow(w, s) }];
  }

  /** @param {number} time */
  function recordStrike(time) {
    const win = strikeWindow;
    if (!win || !Number.isFinite(time)) return;
    const s = { time };
    if (win.windows.some(w => inSilence(w, s))) pushStrike(s);
  }

  /** Device mode: a spacebar press or screen tap becomes a scored strike. */
  function recordTap(/** @type {number} */ perfMs) {
    if (!runActive || screen !== 'play') return;
    const win = strikeWindow;
    if (!win) return;
    const s = { time: perfMs + tapClockOffset, wall: perfMs };
    if (win.windows.some(w => inSilence(w, s))) pushStrike(s);
  }

  /** @param {PointerEvent} e */
  function onPlayPointerDown(e) {
    if (inputMode !== 'device' || !runActive) return;
    if (e.target instanceof Element && e.target.closest('button')) return;
    recordTap(performance.now());
  }
</script>

<div class="hg-container sb-container">
  <div class="sb-topbar">
    <button class="hg-back" type="button" onclick={goBack}>← Games</button>
    <span class="sb-topbar-title">🔇 Silent Beat</span>
    <button class="sb-icon-btn" type="button" data-action="howto" aria-label="How to play" onclick={() => howtoDialog?.showModal()}>?</button>
  </div>

  <dialog bind:this={howtoDialog} class="sb-howto" aria-labelledby="sbHowToTitle"
    onclose={() => writeStore(HOWTO_KEY, true)}>
    <h2 class="sb-howto-title" id="sbHowToTitle">How to play</h2>
    <ol class="sb-howto-list">
      <li><strong>Pick a mode.</strong> Manual: one round, every setting yours. Challenge: 3 rounds per level, different rhythms, rising difficulty — judged across the whole silence (🎲) or on the single tap when the sound returns (🎯, the bandmate sync test).</li>
      <li><strong>Listen &amp; play along</strong> while the rhythm sounds.</li>
      <li><strong>Keep the pulse when it drops out</strong> — on your handpan, with the spacebar, or by tapping the screen.</li>
      <li><strong>Score.</strong> When the sound comes back, the app checks your last silent measure against the beat and tells you how close you were.</li>
    </ol>
    <p class="sb-howto-note">Challenge mode is always total silence, and the game picks how each level gets harder: slower BPM, fewer rhythm measures, or longer silences.</p>
    <form method="dialog" class="sb-howto-actions">
      <button class="sb-btn sb-btn-primary" type="submit" data-action="howto-close">Got it</button>
    </form>
  </dialog>

  {#if screen === 'settings'}
    <div class="sb-wizard">
      <div class="sb-progress" data-role="progress">
        {#each steps as _, i (i)}
          <span class="sb-dot" class:sb-dot-on={i <= stepIndex} class:sb-dot-current={i === stepIndex}></span>
        {/each}
      </div>

      {#key setupStep}
        <div class="sb-step" in:fly={{ x: 48 * stepDir, duration: 220 }}>
          {#if setupStep === 'mode'}
            <header class="sb-step-header">
              <p class="hg-eyebrow">Silent Beat · Set up</p>
              <h1 class="hg-title">How do you want to play?</h1>
              <p class="hg-subtitle">Set everything yourself, or take on the challenge.</p>
            </header>
            <div class="sb-cards sb-cards-metro">
              <button type="button" class="sb-metro-card" class:sb-selected={!challenge}
                data-action="pick-setupmode" data-setup="manual" onclick={() => pickSetupMode('manual')}>
                <span class="sb-metro-icon">🎚️</span>
                <span class="sb-metro-name">Manual</span>
                <span class="sb-metro-blurb">One round. You pick the rhythm, tempo, and every measure.</span>
                <span class="sb-card-check" aria-hidden="true">✓</span>
              </button>
              <button type="button" class="sb-metro-card" class:sb-selected={challenge}
                data-action="pick-setupmode" data-setup="challenge" onclick={() => pickSetupMode('challenge')}>
                <span class="sb-metro-icon">🎲</span>
                <span class="sb-metro-name">Challenge</span>
                <span class="sb-metro-blurb">3 rounds per level, different rhythms, rising difficulty. Levels advance on their own.</span>
                <span class="sb-card-check" aria-hidden="true">✓</span>
              </button>
            </div>
          {:else if setupStep === 'style'}
            <header class="sb-step-header">
              <p class="hg-eyebrow">Silent Beat · Challenge</p>
              <h1 class="hg-title">How should you be judged?</h1>
              <p class="hg-subtitle">Both styles play the same levels — only the scoring differs.</p>
            </header>
            <div class="sb-cards sb-cards-metro">
              <button type="button" class="sb-metro-card" class:sb-selected={!reentryMode}
                data-action="pick-style" data-style="silence" onclick={() => pickReentry(false)}>
                <span class="sb-metro-icon">🎲</span>
                <span class="sb-metro-name">Whole silence</span>
                <span class="sb-metro-blurb">Keep the pulse the entire time. Every strike counts.</span>
                <span class="sb-card-check" aria-hidden="true">✓</span>
              </button>
              <button type="button" class="sb-metro-card" class:sb-selected={reentryMode}
                data-action="pick-style" data-style="reentry" onclick={() => pickReentry(true)}>
                <span class="sb-metro-icon">🎯</span>
                <span class="sb-metro-name">Re-entry</span>
                <span class="sb-metro-blurb">Count in your head, tap once when the sound returns. The bandmate test.</span>
                <span class="sb-card-check" aria-hidden="true">✓</span>
              </button>
            </div>
          {:else if setupStep === 'rhythm'}
            <header class="sb-step-header">
              <p class="hg-eyebrow">Silent Beat · Manual</p>
              <h1 class="hg-title">Pick your rhythm</h1>
              <p class="hg-subtitle">Tap a card to hear it, then lock it in.</p>
            </header>
            <div class="sb-cards">
              {#each rhythmCards as card (card.name)}
                <button type="button"
                  class="sb-rhythm-card"
                  class:sb-selected={rhythmName === card.name}
                  class:sb-previewing={previewingRhythm === card.name}
                  data-action="pick-rhythm"
                  data-rhythm={card.name}
                  onclick={() => toggleRhythmPreview(card.name)}>
                  <span class="sb-rhythm-card-body">
                    <span class="sb-rhythm-card-name">{card.name === 'none' ? 'None — metronome only' : card.name}</span>
                    {#if card.rows}
                      <span class="sb-pattern" aria-hidden="true">
                        {#each card.rows as row}
                          <span class="sb-pattern-row">
                            {#each row as kind}
                              <span class="sb-pattern-cell" data-kind={kind}>{kind ? kind.toUpperCase() : ''}</span>
                            {/each}
                          </span>
                        {/each}
                      </span>
                    {/if}
                    <span class="sb-rhythm-card-about">{card.about}</span>
                  </span>
                  <span class="sb-card-check" aria-hidden="true">✓</span>
                </button>
              {/each}
            </div>
          {:else if setupStep === 'metro'}
            <header class="sb-step-header">
              <p class="hg-eyebrow">Silent Beat · Set up</p>
              <h1 class="hg-title">Metronome sound</h1>
              <p class="hg-subtitle">Tap to hear each one.</p>
            </header>
            <div class="sb-cards sb-cards-metro">
              <button type="button" class="sb-metro-card" class:sb-selected={metroSound === 'Click'}
                data-action="pick-metro" data-sound="Click" onclick={() => pickMetro('Click')}>
                <span class="sb-metro-icon">📢</span>
                <span class="sb-metro-name">Beep</span>
                <span class="sb-metro-blurb">The classic click.</span>
                <span class="sb-card-check" aria-hidden="true">✓</span>
              </button>
              <button type="button" class="sb-metro-card" class:sb-selected={metroSound === 'Shaker'}
                data-action="pick-metro" data-sound="Shaker" onclick={() => pickMetro('Shaker')}>
                <span class="sb-metro-icon">🥁</span>
                <span class="sb-metro-name">Shaker</span>
                <span class="sb-metro-blurb">A softer "tss" pulse.</span>
                <span class="sb-card-check" aria-hidden="true">✓</span>
              </button>
            </div>
          {:else if setupStep === 'mute'}
            <header class="sb-step-header">
              <p class="hg-eyebrow">Silent Beat · Manual</p>
              <h1 class="hg-title">During the silence</h1>
              <p class="hg-subtitle">The rhythm drops out — what should you hear?</p>
            </header>
            <div class="sb-cards sb-cards-metro">
              <button type="button" class="sb-metro-card" class:sb-selected={muteMetroToo}
                data-action="pick-mute" data-mute="true" onclick={() => { muteMetroToo = true; }}>
                <span class="sb-metro-icon">🤫</span>
                <span class="sb-metro-name">Total silence</span>
                <span class="sb-metro-blurb">Just you and your internal pulse.</span>
                <span class="sb-card-check" aria-hidden="true">✓</span>
              </button>
              <button type="button" class="sb-metro-card" class:sb-selected={!muteMetroToo}
                data-action="pick-mute" data-mute="false" onclick={() => { muteMetroToo = false; }}>
                <span class="sb-metro-icon">🎵</span>
                <span class="sb-metro-name">Keep the metronome</span>
                <span class="sb-metro-blurb">It ticks through the silence.</span>
                <span class="sb-card-check" aria-hidden="true">✓</span>
              </button>
            </div>
            <div class="sb-sub-setting">
              <span class="sb-sub-setting-label">Pulse light during the silence</span>
              <span class="sb-stepper">
                <button type="button" class="sb-pulse-btn" class:sb-pulse-sel={!pulseDuringSilence}
                  data-action="pick-pulse" data-pulse="off" onclick={() => { pulseDuringSilence = false; }}>Off</button>
                <button type="button" class="sb-pulse-btn" class:sb-pulse-sel={pulseDuringSilence}
                  data-action="pick-pulse" data-pulse="on" onclick={() => { pulseDuringSilence = true; }}>On</button>
              </span>
            </div>
          {:else if setupStep === 'input'}
            <header class="sb-step-header">
              <p class="hg-eyebrow">Silent Beat · Set up</p>
              <h1 class="hg-title">How will you keep the pulse?</h1>
              <p class="hg-subtitle">The game listens differently for each.</p>
            </header>
            <div class="sb-cards sb-cards-metro">
              <button type="button" class="sb-metro-card" class:sb-selected={inputMode === 'handpan'}
                data-action="pick-input" data-input="handpan" onclick={() => { inputMode = 'handpan'; }}>
                <span class="sb-metro-icon">🛸</span>
                <span class="sb-metro-name">On my handpan</span>
                <span class="sb-metro-blurb">Play the real thing — the app listens for your strikes.</span>
                <span class="sb-card-check" aria-hidden="true">✓</span>
              </button>
              <button type="button" class="sb-metro-card" class:sb-selected={inputMode === 'device'}
                data-action="pick-input" data-input="device" onclick={() => { inputMode = 'device'; }}>
                <span class="sb-metro-icon">👆</span>
                <span class="sb-metro-name">On this device</span>
                <span class="sb-metro-blurb">{isTouchDevice ? 'Tap the screen on each beat.' : 'Press the spacebar on each beat.'}</span>
                <span class="sb-card-check" aria-hidden="true">✓</span>
              </button>
            </div>
          {:else if setupStep === 'level'}
            <header class="sb-step-header">
              <p class="hg-eyebrow">Silent Beat · Challenge</p>
              <h1 class="hg-title">Pick a level</h1>
              <p class="hg-subtitle">3 rounds each, a different rhythm per round. Every level rolls its own twist.</p>
            </header>
            <div class="sb-cards">
              {#each Array(CHALLENGE_LEVELS) as _, i (i)}
                {@const spec = levelSpecs[i + 1]}
                <div class="sb-level-row">
                  <button type="button" class="sb-level-card" class:sb-selected={challengeLevel === i + 1}
                    data-action="pick-level" data-level={i + 1} onclick={() => { challengeLevel = i + 1; }}>
                    <span class="sb-level-topline">
                      <span class="sb-level-num">Level {i + 1}</span>
                      {#if levelHistory[i + 1]}
                        <span class="sb-level-best">Best ±{Math.round(Math.min(...levelHistory[i + 1].map(h => h.avg)))}ms</span>
                      {/if}
                    </span>
                    {#if spec}
                      <span class="sb-level-spec">{spec.bpmRange[0]}–{spec.bpmRange[1]} BPM · {spec.silences} silence{spec.silences === 1 ? '' : 's'} per round</span>
                    {/if}
                    <span class="sb-card-check" aria-hidden="true">✓</span>
                  </button>
                  <button type="button" class="sb-level-stats-btn" data-action="level-stats" data-level={i + 1}
                    aria-label={`Level ${i + 1} stats`} aria-expanded={expandedStats === i + 1}
                    onclick={() => { expandedStats = expandedStats === i + 1 ? 0 : i + 1; }}>📈</button>
                  {#if expandedStats === i + 1}
                    <div class="sb-level-stats" data-role="level-stats">
                      {#if levelHistory[i + 1]}
                        {@const hist = levelHistory[i + 1]}
                        <svg class="sb-level-spark sb-level-spark-big" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">
                          <polyline points={sparkPoints(hist.map(h => h.avg))} />
                        </svg>
                        <div class="sb-level-stat-rows">
                          <span>Best <strong>±{Math.round(Math.min(...hist.map(h => h.avg)))}ms</strong></span>
                          <span>Latest <strong>±{Math.round(hist[hist.length - 1].avg)}ms</strong></span>
                          <span>First <strong>±{Math.round(hist[0].avg)}ms</strong></span>
                          <span>Played <strong>{hist.length}×</strong></span>
                        </div>
                        <div class="sb-level-history">
                          {#each hist.slice(-8).reverse() as run, ri (run.at + ':' + ri)}
                            <div class="sb-level-run">
                              <span class="sb-level-run-head">{formatRunAt(run.at)} · avg ±{Math.round(run.avg)}ms</span>
                              <span class="sb-level-run-rounds">
                                {#each run.rounds as r, k (k)}
                                  <span class="sb-level-run-round">R{k + 1} · {r.bpm} BPM · {r.deviationMs === null || r.deviationMs === undefined ? 'no strikes' : `±${Math.round(Math.abs(r.deviationMs))}ms`}</span>
                                {/each}
                              </span>
                            </div>
                          {/each}
                        </div>
                      {:else}
                        <span class="sb-level-new">Not played yet — finish the level to start your trend.</span>
                      {/if}
                    </div>
                  {/if}
                </div>
              {/each}
            </div>
          {:else if setupStep === 'tempo'}
            <header class="sb-step-header">
              <p class="hg-eyebrow">Silent Beat · Manual</p>
              <h1 class="hg-title">Set the tempo</h1>
              <p class="hg-subtitle">It's already playing — adjust and it follows.</p>
            </header>
            <div class="sb-card sb-tempo-card">
              <div class="sb-tempo-value"><span data-value="tempo">{bpm}</span><span class="sb-tempo-unit">BPM</span></div>
              <div class="sb-tempo-controls">
                <button type="button" class="sb-stepper-btn sb-tempo-big" data-action="tempo" data-delta="-1" aria-label="Tempo down" disabled={tempoMinusDisabled} onclick={() => changeSetting('tempo', -1)}>−</button>
                <button type="button" class="sb-tap-btn sb-tempo-big" data-action="tap-tempo" onclick={onTapTempo}>{tapLabel}</button>
                <button type="button" class="sb-stepper-btn sb-tempo-big" data-action="tempo" data-delta="1" aria-label="Tempo up" disabled={tempoPlusDisabled} onclick={() => changeSetting('tempo', 1)}>+</button>
              </div>
            </div>
          {:else if setupStep === 'counts'}
            <header class="sb-step-header">
              <p class="hg-eyebrow">Silent Beat · Manual</p>
              <h1 class="hg-title">Almost there</h1>
              <p class="hg-subtitle">One round — how long should it play?</p>
            </header>
            <div class="sb-card">
              <div class="sb-setting">
                <span class="sb-setting-label">Measures you hear</span>
                <span class="sb-stepper">
                  <button type="button" class="sb-stepper-btn" data-action="audible" data-delta="-1" aria-label="Measures you hear down" disabled={audibleMeasures <= (selectedRhythmIsTwoMeasure() ? 2 : AUDIBLE_MIN)} onclick={() => changeSetting('audible', -1)}>−</button>
                  <span class="sb-stepper-value" data-value="audible">{audibleMeasures}</span>
                  <button type="button" class="sb-stepper-btn" data-action="audible" data-delta="1" aria-label="Measures you hear up" disabled={audibleMeasures >= AUDIBLE_MAX} onclick={() => changeSetting('audible', 1)}>+</button>
                </span>
              </div>
              <div class="sb-setting">
                <span class="sb-setting-label">Silent measures{selectedRhythmIsTwoMeasure() ? ' (pairs)' : ''}</span>
                <span class="sb-stepper">
                  <button type="button" class="sb-stepper-btn" data-action="silent" data-delta="-1" aria-label="Silent measures down" disabled={silentMeasures <= (selectedRhythmIsTwoMeasure() ? 2 : SILENT_MIN)} onclick={() => changeSetting('silent', -1)}>−</button>
                  <span class="sb-stepper-value" data-value="silent">{silentMeasures}</span>
                  <button type="button" class="sb-stepper-btn" data-action="silent" data-delta="1" aria-label="Silent measures up" disabled={silentMeasures >= SILENT_MAX} onclick={() => changeSetting('silent', 1)}>+</button>
                </span>
              </div>
              <div class="sb-setting">
                <span class="sb-setting-label">Silences</span>
                <span class="sb-stepper">
                  <button type="button" class="sb-stepper-btn" data-action="silences" data-delta="-1" aria-label="Silences down" disabled={silences <= SILENCES_MIN} onclick={() => changeSetting('silences', -1)}>−</button>
                  <span class="sb-stepper-value" data-value="silences">{silences}</span>
                  <button type="button" class="sb-stepper-btn" data-action="silences" data-delta="1" aria-label="Silences up" disabled={silences >= SILENCES_MAX} onclick={() => changeSetting('silences', 1)}>+</button>
                </span>
              </div>
            </div>
          {:else}
            <header class="sb-step-header">
              <p class="hg-eyebrow">Silent Beat · Set up</p>
              <h1 class="hg-title">Save these settings?</h1>
              <p class="hg-subtitle">Skip the setup next time, or start fresh every visit.</p>
            </header>
            <div class="sb-cards sb-cards-metro">
              <button type="button" class="sb-metro-card" data-action="save-prefs" data-save="yes" onclick={() => finishSetup(true)}>
                <span class="sb-metro-icon">💾</span>
                <span class="sb-metro-name">Save &amp; play</span>
                <span class="sb-metro-blurb">Remember this setup next time.</span>
              </button>
              <button type="button" class="sb-metro-card" data-action="save-prefs" data-save="no" onclick={() => finishSetup(false)}>
                <span class="sb-metro-icon">▶️</span>
                <span class="sb-metro-name">Just play</span>
                <span class="sb-metro-blurb">Don't save anything.</span>
              </button>
            </div>
          {/if}
        </div>
      {/key}

      {#if setupStep !== 'save'}
        <div class="sb-confirm-bar">
          <button class="sb-btn sb-btn-secondary sb-confirm-back" type="button" data-action="step-back" disabled={isFirstStep} onclick={stepBack}>← Back</button>
          <button class="sb-btn sb-btn-primary" type="button" data-action="confirm-step" onclick={confirmStep}>{CONFIRM_LABELS[setupStep]}</button>
        </div>
      {/if}
    </div>
  {/if}

  {#if screen === 'play'}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="sb-play" class:sb-device-mode={inputMode === 'device'} onpointerdown={onPlayPointerDown}>
      <div class="sb-status">
        <div class="sb-phase" data-role="phase">{phase}</div>
        <div class="sb-sub" data-role="sub">{sub}</div>
      </div>
      {#if measures.length}
        <div class="sb-measure-wrap" data-role="measures">
          <div class="sb-measure-strip">
            {#each measures as kind, i (i)}
              <span
                class="sb-measure"
                class:sb-m-sound={kind === 'sound'}
                class:sb-m-silence={kind === 'silence'}
                class:sb-m-now={i === liveMeasure}
                class:sb-m-past={i < liveMeasure}></span>
            {/each}
          </div>
          <div class="sb-measure-label">Measure {Math.min(liveMeasure + 1, measures.length)} of {measures.length}</div>
        </div>
      {/if}
      <div class="sb-stage" class:sb-stage-silent={phase.includes('Silent')} class:sb-stage-tappable={inputMode === 'device'}>
        {#key beatKey}
          <div class="sb-pulse sb-pulse-on" data-role="pulse"></div>
        {/key}
      </div>
      {#if inputMode === 'device'}
        <div class="sb-tap-hint" data-role="tap-hint">{isTouchDevice ? '👆 Tap anywhere on each beat' : '⌨️ Press SPACE on each beat'}</div>
      {/if}
      <div class="sb-rounds" data-role="round-chips">
        {#each chips as chip, i (i)}
          <span class="sb-chip {chip.cls}">{i + 1}. {chip.label}</span>
        {/each}
      </div>
      {#if roundDone && driftByRound[round - 1]}
        {@render driftChart(driftByRound[round - 1])}
      {:else if liveWindow}
        <div class="sb-drift sb-drift-live" data-role="drift-live">
          <div class="sb-drift-lane">
            <svg class="sb-drift-svg" viewBox="0 0 320 56" aria-hidden="true">
              <line x1="12" y1="28" x2="308" y2="28" class="sb-drift-axis" />
              {#each liveHits as h, i (i)}
                {@const x = 12 + Math.max(0, Math.min(296, h.rel * (296 / liveWindow.durationMs)))}
                <circle cx={x} cy="28" r="6.5" class="sb-drift-dot sb-drift-dot-live" />
              {/each}
              <text x="12" y="53" class="sb-drift-text">silence start</text>
              <text x="308" y="53" text-anchor="end" class="sb-drift-text">sound back →</text>
            </svg>
            <span class="sb-drift-legend">Your strikes as you play — the pulse is revealed when the round ends</span>
          </div>
        </div>
      {/if}
      {#if countdownLeft > 0}
        <div class="sb-next" data-role="countdown">
          <svg class="sb-next-ring" viewBox="0 0 44 44" aria-hidden="true">
            <circle cx="22" cy="22" r="17" class="sb-next-ring-bg" />
            <circle cx="22" cy="22" r="17" class="sb-next-ring-fg"
              stroke-dasharray={COUNTDOWN_RING_C}
              stroke-dashoffset={COUNTDOWN_RING_C * (1 - countdownLeft / COUNTDOWN_SEC)} />
            <text x="22" y="26" text-anchor="middle" class="sb-next-num">{Math.ceil(countdownLeft)}</text>
          </svg>
          <span class="sb-next-label">Next round</span>
          <button class="sb-btn sb-btn-primary sb-next-go" type="button" data-action="skip-countdown" onclick={skipToNextRound}>Next round →</button>
          <button class="sb-btn sb-btn-secondary sb-next-replay" type="button" data-action="replay-round" disabled={replaysLeft <= 0}
            title={replaysLeft <= 0 ? 'Replay used — one per level' : 'Replay this round (1 per level)'}
            onclick={replayRound}>↺ Replay</button>
          <button class="sb-btn sb-btn-secondary sb-next-cancel" type="button" data-action="cancel-countdown" onclick={cancelCountdown}>Cancel</button>
        </div>
      {:else if countdownCancelled}
        <div class="sb-next" data-role="countdown-paused">
          <span class="sb-next-label">Take your time — ready when you are.</span>
          <button class="sb-btn sb-btn-primary" type="button" data-action="next-round" onclick={startRound}>Next round →</button>
          <button class="sb-btn sb-btn-secondary sb-next-replay" type="button" data-action="replay-round" disabled={replaysLeft <= 0}
            title={replaysLeft <= 0 ? 'Replay used — one per level' : 'Replay this round (1 per level)'}
            onclick={replayRound}>↺ Replay round</button>
        </div>
      {/if}
      <div class="sb-play-actions">
        <button class="sb-btn sb-btn-secondary" type="button" data-action="stop" onclick={onStopBtn}>{runActive ? 'Stop' : 'Back to setup'}</button>
      </div>
    </div>
  {/if}

  {#if screen === 'summary'}
    <div class="sb-summary">
      <header class="hg-header">
        <p class="hg-eyebrow">Rhythm · Silent Beat</p>
        <h1 class="hg-title">Results</h1>
        <p class="hg-subtitle" data-role="summary-line">{summaryLine}</p>
      </header>
      <div class="sb-rounds" data-role="summary-chips">
        {#each chips as chip, i (i)}
          <span class="sb-chip {chip.cls}">{i + 1}. {chip.label}</span>
        {/each}
      </div>
      {#each driftByRound as d, i (i)}
        {#if d}
          <div class="sb-drift-round">
            <span class="sb-drift-round-label">Round {i + 1} — your strikes vs the pulse</span>
            {@render driftChart(d)}
          </div>
        {/if}
      {/each}
      <div class="sb-play-actions">
        {#if challenge}
          {#if countdownLeft > 0}
            <div class="sb-next sb-next-wide" data-role="countdown">
              <svg class="sb-next-ring" viewBox="0 0 44 44" aria-hidden="true">
                <circle cx="22" cy="22" r="17" class="sb-next-ring-bg" />
                <circle cx="22" cy="22" r="17" class="sb-next-ring-fg"
                  stroke-dasharray={COUNTDOWN_RING_C}
                  stroke-dashoffset={COUNTDOWN_RING_C * (1 - countdownLeft / LEVEL_COUNTDOWN_SEC)} />
                <text x="22" y="26" text-anchor="middle" class="sb-next-num">{Math.ceil(countdownLeft)}</text>
              </svg>
              <span class="sb-next-label">Next: Level {challengeLevel + 1}</span>
              <button class="sb-btn sb-btn-primary sb-next-go" type="button" data-action="skip-countdown" onclick={skipToNextLevel}>Next level →</button>
              <button class="sb-btn sb-btn-secondary sb-next-cancel" type="button" data-action="cancel-countdown" onclick={cancelCountdown}>Cancel</button>
            </div>
          {:else if countdownCancelled}
            <button class="sb-btn sb-btn-primary" type="button" data-action="next-level" onclick={nextLevel}>Next level →</button>
            <button class="sb-btn sb-btn-secondary" type="button" data-action="change-settings" onclick={() => goToSetup()}>Back to levels</button>
          {:else if challengeLevel >= CHALLENGE_LEVELS}
            <span class="sb-all-done">🎉 You finished every level!</span>
            <button class="sb-btn sb-btn-secondary" type="button" data-action="change-settings" onclick={() => goToSetup()}>Back to levels</button>
          {/if}
        {:else}
          <button class="sb-btn sb-btn-primary" type="button" data-action="play-again" onclick={startGame}>Play again</button>
          <button class="sb-btn sb-btn-secondary" type="button" data-action="change-settings" onclick={goToSetup}>Change settings</button>
        {/if}
      </div>
    </div>
  {/if}
</div>

{#snippet driftChart(/** @type {{ beatMs: number, lanes: { hits: { dev: number, stray: boolean, rel: number }[], durationMs: number, ticks: number[] }[] } | null} */ d)}
  {#if d}
    <div class="sb-drift" data-role="drift">
      {#each d.lanes as lane, li (li)}
        <div class="sb-drift-lane">
          {#if d.lanes.length > 1}
            <span class="sb-drift-lane-label">Silence {li + 1}</span>
          {/if}
          {#if lane.hits.length === 0}
            <span class="sb-drift-empty">{reentryMode ? 'no tap on the comeback' : 'no strikes heard'}</span>
          {:else}
            <svg class="sb-drift-svg" viewBox="0 0 320 56" aria-hidden="true">
              <!-- the pulse, revealed once the round is done; the highlighted
                   tick is the beat where the sound returns -->
              <g class="sb-drift-ticks">
                {#each lane.ticks as tickRel, i (i)}
                  <line
                    x1={12 + tickRel * (296 / lane.durationMs)}
                    x2={12 + tickRel * (296 / lane.durationMs)}
                    y1={i === lane.ticks.length - 1 ? 6 : 16} y2="40"
                    class="sb-drift-tick" class:sb-drift-tick-down={i === lane.ticks.length - 1} />
                {/each}
              </g>
              <line x1="12" y1="28" x2="308" y2="28" class="sb-drift-axis" />
              <!-- the player's strikes, positioned at the moment they played -->
              {#each lane.hits as h, hi (hi)}
                {@const x = 12 + Math.max(0, Math.min(296, h.rel * (296 / lane.durationMs)))}
                <circle
                  cx={x} cy="28" r="6.5"
                  class="sb-drift-dot"
                  class:sb-drift-dot-stray={h.stray}
                  data-acc={h.stray ? 'stray' : (Math.abs(h.dev) < 30 ? 'good' : (Math.abs(h.dev) < 100 ? 'ok' : 'off'))} />
              {/each}
              <text x="12" y="53" class="sb-drift-text">{reentryMode ? '← early' : 'silence start'}</text>
              <text x="308" y="53" text-anchor="end" class="sb-drift-text">{reentryMode ? 'late →' : 'sound back →'}</text>
            </svg>
            <span class="sb-drift-legend">
              {reentryMode ? 'Tick = the comeback beat · dot = your tap' : 'Ticks = the pulse · dots = your strikes'}
              · <span class="sb-legend-swatch" data-acc="good"></span> ±30ms
              <span class="sb-legend-swatch" data-acc="ok"></span> ±100ms
              <span class="sb-legend-swatch" data-acc="off"></span> beyond
            </span>
          {/if}
        </div>
      {/each}
    </div>
  {/if}
{/snippet}
