// Shared app types, used from JS through JSDoc: /** @type {import('./types/app').PhraseState} */
import type { User } from '@supabase/supabase-js';
import type { Tables } from './database';

/** A cell: one note, a chord/multi (array), or empty */
export type StepLabel = string | string[] | null;

export type MeasureSection = {
  label?: string;
  color?: string;
};

/** One grid as saved: patterns.data, lesson pattern_json, composition snapshots.
 *  Type aliases (not interfaces) so they're assignable to the database's Json. */
export type GridState = {
  beats: number;
  subdivision: number;
  bpm: number;
  measures: number;
  labels: StepLabel[];
  hands: (string | string[] | null)[];
  flams: string[];
  measureSections?: (MeasureSection | null)[];
};

/** What serializePattern() returns */
export type PhraseState = GridState & {
  version: string;
  handSplit: boolean;
  steps: number;
  tags: string[];
  /** Dual mode only */
  gridB?: GridState;
  /** Set when saved from a composition (js/features/composer/song-composer.js) */
  source?: string;
  composition_id?: string;
};

/** The saved phrase the Studio grid holds (js/engine/open-phrase.js). id and
 *  updatedAt are null for a signed-out phrase kept in localStorage. */
export type OpenPhrase = {
  name: string;
  id: string | null;
  updatedAt: string | null;
};

/** One note on a calibrated handpan map */
export type Tonefield = {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  note: string;
  octave: number;
  /** 'Ding', '1', '2'… */
  assignedNumber: string;
  side?: 'top' | 'bottom';
  audio_url?: string | null;
  /** Older maps: a radius instead of width/height */
  r?: number;
};

/** A composition section row; the snapshot is a saved phrase */
export type CompositionSection = Omit<Tables<'composition_sections'>, 'pattern_snapshot'> & {
  pattern_snapshot: PhraseState | null;
};

/** A composition with its sections, in order (js/features/composer/song-composer.js) */
export type Composition = Tables<'compositions'> & { sections: CompositionSection[] };

/** A player's own handpan: the row, with its calibrated note map */
export type UserHandpan = Omit<Tables<'user_handpans'>, 'note_map'> & { note_map: Tonefield[] | null };

/** An assignment, with its item count from the list query */
export type Assignment = Tables<'assignments'> & { item_count?: number };

export type QuizOption = { id: string; label: string; correct: boolean };
export type QuizQuestion = { id: string; text: string; options?: QuizOption[] };

/** assignment_items.config; which fields are set depends on item_type */
export type AssignmentItemConfig = {
  /** quiz */
  questions?: QuizQuestion[];
  /** phrase */
  pattern_name?: string;
  pattern_json?: PhraseState;
  /** composition: a snapshot copy of the teacher's original */
  composition_id?: string;
  original_composition_id?: string;
  sections?: Pick<CompositionSection, 'id' | 'type' | 'title' | 'phrase_name' | 'color' | 'position'>[];
};

export type AssignmentItem = Omit<Tables<'assignment_items'>, 'config'> & { config: AssignmentItemConfig | null };

/** An item in the editor; id is null until saved */
export type AssignmentItemDraft = Omit<AssignmentItem, 'id' | 'assignment_id' | 'created_at' | 'config'> & {
  id: string | null;
  config: AssignmentItemConfig;
};

export type Profile = Tables<'profiles'>;

/** Payload (event.detail) of each Bus event, keyed by event name */
export interface BusEvents {
  'course:open': { courseId: string };
  'course:unlocked': any; // listened for, never emitted
  'lesson:load': { lessonId: string };
  'sidebar:close-all': { reason?: string; source?: string } | undefined;
  'state:change': undefined;
  'course:data-changed': undefined;
  'playback:start': undefined;
  'playback:stop': undefined;
  'pattern:refresh-needed': undefined;
  'profile:load-needed': undefined;
  'coaching:evaluate': any; // listened for, never emitted
  'transcription:set-accent-sensitivity': { threshold: number };
  'transcription:note-detected': { label: string; step: number; time: number };
  'transcription:accent-detected': { step: number; time: number };
  'grid:rendered': { gridId: string };
  'grid:changed': undefined;
  // checkpoint: a manual Save kept a new version, or there was no change to keep
  'pattern:saved': { name: string; fromSave?: boolean; auto?: boolean; checkpoint?: 'new' | 'unchanged' };
  'pattern:kept-as-copy': { from: string; to: string };
  'pattern:autosave-toggled': { on: boolean };
  'pattern:autosave-failed': { name: string };
  'library:open-tab': { tab: string };
  'listen:open-clip': { clip: unknown };
  'scale:applied': { name: string };
  'transcription:challenge-correction': { targetNote: string };
  'monetization:show-upgrade-modal': { feature: string | { slug: string; name: string; tier: string }; featureId?: string } | undefined;
  'monetization:show-congrats-modal': any; // listened for, never emitted
  'monetization:show-manage-subscription': undefined;
  'auth:open-modal': undefined;
  'caret-changed': undefined;
  'grid:cell-clicked': undefined;
  'assignments:open-student': undefined;
  'assignments:open': undefined;
  'handpans:open-share': { handpanId: string };
  'practice:items-changed': undefined;
  'grid:zoom-changed': { ctx: unknown };
  'studio:mode-changed': { editing: boolean };
  'handpan:set-label-pref': { value: string };
  'transcription:calibration-done': undefined;
}

export type BusEventName = keyof BusEvents;

// ===== Phrases (js/data/phrases.js) =====

/** patterns.data is a PhraseState; js/data/phrases.js casts it once */
export type PhraseWithData = { name: string; data: PhraseState };
export type PhraseRow = PhraseWithData & { updated_at: string };
export type SavedPhrase = Pick<Tables<'patterns'>, 'id' | 'name' | 'updated_at'>;
export type PhraseVersion = Pick<Tables<'pattern_versions'>, 'id' | 'saved_at' | 'kind'>;

// ===== Lesson player (js/features/courses/courses.js) =====

export type CourseLesson = Pick<Tables<'lessons'>,
  'id' | 'title' | 'description' | 'video_url' | 'pattern_json' | 'pattern_name' | 'app_link' | 'order_index' | 'section_id'>;
export type CourseSection = Pick<Tables<'sections'>, 'id' | 'title' | 'order_index' | 'is_published'> & { lessons: CourseLesson[] };
export type PlayerCourse = Pick<Tables<'courses'>, 'id' | 'title' | 'description' | 'owner_id' | 'is_published' | 'thumbnail_url'>
  & { sections: CourseSection[] };
/** A section with the course it belongs to */
export type PlayerSection = CourseSection & { courseTitle: string; courseId: string };

// ===== Library (js/features/library/) =====

export type LibraryFolderTab = 'phrases' | 'compositions';
export type LibraryFolder = Pick<Tables<'library_folders'>, 'id' | 'name' | 'parent_id'>;
export type Clip = Pick<Tables<'clips'>, 'id' | 'title' | 'audio_url' | 'duration_secs' | 'created_at'>;

export type CompositionRow = Pick<Tables<'compositions'>, 'id' | 'title' | 'created_at'> & {
  composition_sections: Pick<Tables<'composition_sections'>, 'position' | 'type' | 'pattern_snapshot'>[];
};

/** A card in the Library grid */
type LibraryCardBase = { key: string; title: string; date: string | null };
export type PhraseItem = LibraryCardBase & { kind: 'phrase'; name: string; patternData: PhraseState };
export type CompositionItem = LibraryCardBase & { kind: 'composition'; id: string; patternData: PhraseState | null };
export type LibraryItem = PhraseItem | CompositionItem;

/** The folder picker (js/features/library/FolderPicker.svelte): null = top level */
export type FolderChoice = (folderId: string | null) => void;
/** movingFolder: a folder being moved can't go inside itself */
export type FolderPickOptions = { movingFolder?: string };
export type PickFolder = (tab: LibraryFolderTab, onSelect: FolderChoice, options?: FolderPickOptions) => Promise<void>;

// Transcribing a recording (js/audio/strike-detector.js)
/** One note on the pan: its grid label ('Ding', '1'…) and pitch */
export type PanNote = { label: string; midi: number };
/** Why a strike is worth checking by ear */
export type StrikeFlag = { kind: 'slap' | 'weak' } | { kind: 'also'; label: string };
/** time in seconds from the start; label 'S' is a slap */
export type Strike = { time: number; label: string; flags: StrikeFlag[] };
/** Transcribe → Record audio: a take under way, and its metronome's clicks */
export type AudioTake = {
  recorder: MediaRecorder; stream: MediaStream; chunks: Blob[]; started: number; timer: number;
  discard: boolean; click: number; clickAt: number; bpm: number; metro: boolean;
};
/** A note tapped on the borrowed pan (alt: write without advancing, as in the Studio) */
export type PanTap = (label: string, alt: boolean) => void;
/** A note of a Transcribe take: ms on the take's clock; flags only from a recording */
export type TakeNote = { label: string; at: number; flags?: StrikeFlag[] };
/** A t-grid edit: the take's notes in, the new notes out */
export type NotesEdit = (notes: TakeNote[]) => TakeNote[];
export type QuantizeResult = ReturnType<typeof import('../features/listen/transcribe-quantize.js').quantize>;
/** Transcribe's state (js/features/listen/listen-transcribe.js) */
export type TranscribeTake = {
  source: 'live' | 'recording'; recordingName: string; takeMode: '' | 'audio' | 'live'; typedBpm: boolean; editing: boolean;
  bpm: number; beatsPerBar: number; click: boolean; metro: boolean; nextClick: number;
  lag: number; shift: number; moves: number[]; history: TakeNote[][]; take: number; played: TakeNote[];
  phase: 'setup' | 'countin' | 'recording' | 'done'; downbeat: number; notes: TakeNote[];
  grid: 'auto' | number; result: QuantizeResult | null;
  raf: number | null; shownBeat: number | null; taps: number[]; lit: Map<string, number>;
};
/** Transcribe's open recording (js/features/listen/listen-recording.js) */
export type OpenRecording = { file: File; samples: Float32Array; gainDb: number; notes: PanNote[]; strikes: Strike[] };
/** The player a transcription follows (js/features/listen/media-clock.js) */
export type MediaClock = {
  el: HTMLElement;
  time: number; paused: boolean; muted: boolean; duration: number;
  play(): Promise<void>; pause(): void;
  on(type: 'play' | 'pause' | 'seeked' | 'timeupdate' | 'loadedmetadata', fn: () => void): void;
  /** Once, at the next shown frame (a video) or animation frame, with the player's time then */
  onFrame(fn: (time: number) => void): void;
  cancelFrame(): void;
  destroy(): void;
};
/** A recording's take as a session keeps it */
export type TakeSnapshot = Pick<TranscribeTake, 'bpm' | 'downbeat' | 'typedBpm' | 'beatsPerBar' | 'shift' | 'moves' | 'grid' | 'notes' | 'played'>;
/** A saved Transcribe session (clips.transcription): the recording's options, strikes and take */
export type TranscribeSession = {
  v: 1; scale: string;
  options: { grid: 'auto' | number; bpm: number; gapMs: number; syncMs?: number };
  strikes: Strike[]; take: TakeSnapshot;
};
/** uploadClip's result: the new clip, or a message to show */
export type ClipUpload = { clip: Clip; error?: undefined } | { error: string; clip?: undefined };
/** A clip saved as a Transcribe session */
export type SessionClip = Clip & { transcription: TranscribeSession };
