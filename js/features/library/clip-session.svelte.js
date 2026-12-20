// Recording and playback for the Clips tab. Module state, so a recording keeps going across tab switches.
import { startRawAudioRecording, stopRawAudioRecording } from '../../audio/audio-recorder.js';
import { alert } from '../../ui/alert.js';
import { uploadClip, clipTitle, clipSignedUrl } from './clips.js';

/** @import { Clip } from '../../types/app' */

export const recorder = $state({ recording: false, seconds: 0 });
/** state: which clip is fetching its audio or playing */
export const player = $state({ clipId: /** @type {string | null} */ (null), state: /** @type {'loading' | 'playing'} */ ('loading') });

let startedAt = 0;
/** @type {number | undefined} */
let ticker;
/** @type {HTMLAudioElement | undefined} */
let audio;

function stopTicker() {
  clearInterval(ticker);
  recorder.recording = false;
  recorder.seconds = 0;
}

/** @param {() => void} onSaved called once the new clip is stored */
export async function startRecording(onSaved) {
  startedAt = Date.now();
  recorder.recording = true;
  recorder.seconds = 0;
  ticker = setInterval(() => { recorder.seconds = Math.floor((Date.now() - startedAt) / 1000); }, 1000);

  /** @param {Blob} blob */
  async function save(blob) {
    const durationSecs = Math.round((Date.now() - startedAt) / 1000);
    const { error } = await uploadClip(blob, { title: clipTitle(), durationSecs });
    if (error) { await alert(error); return; }
    onSaved();
  }
  if (!await startRawAudioRecording(save)) stopTicker();
}

export function stopRecording() {
  stopTicker();
  stopRawAudioRecording();
}

/** Plays a clip, or stops it if it's the one playing. @param {Clip} clip */
export async function togglePlay(clip) {
  const wasThis = player.clipId === clip.id;
  stopPlayback();
  if (wasThis) return;

  player.clipId = clip.id;
  player.state = 'loading';
  const url = await clipSignedUrl(clip);
  if (player.clipId !== clip.id) return; // another clip was picked meanwhile
  if (!url) {
    player.clipId = null;
    await alert('Could not load audio.');
    return;
  }
  audio ??= new Audio();
  audio.src = url;
  audio.onended = () => { player.clipId = null; };
  audio.play();
  player.state = 'playing';
}

export function stopPlayback() {
  audio?.pause();
  player.clipId = null;
}
