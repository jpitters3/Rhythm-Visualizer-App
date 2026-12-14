// Globals from classic <script> tags in index.html
declare const MidiParser: {
  parse(input: Uint8Array | string | HTMLInputElement, callback?: (data: unknown) => void): any;
};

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
