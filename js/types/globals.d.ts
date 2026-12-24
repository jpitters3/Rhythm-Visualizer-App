// Globals from classic <script> tags in index.html
declare const MidiParser: {
  parse(input: Uint8Array | string | HTMLInputElement, callback?: (data: unknown) => void): any;
};

// Set at build time by vite-plugins/build-version.js
declare const __PANAFIDE_BUILD__: string;
declare const __PANAFIDE_NOTES__: string;

// Browser APIs missing from TypeScript's DOM types (prefixed or too new)
interface Window {
  SpeechRecognition?: new () => any;
  webkitSpeechRecognition?: new () => any;
  webkitAudioContext?: typeof AudioContext;
}

interface Navigator {
  /** Safari 16.4+ audio session (playback vs play-and-record) */
  audioSession?: { type: string };
  /** iOS Safari: true when launched from the home screen */
  standalone?: boolean;
}

// Fired by js/core/router.js on every screen change
interface WindowEventMap {
  routeChanged: CustomEvent<{ route: string }>;
}
