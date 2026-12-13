// Globals from classic <script> tags in index.html
declare const MidiParser: {
  parse(input: Uint8Array | string | HTMLInputElement, callback?: (data: unknown) => void): any;
};
