// The player a transcription follows: its time, transport and events behind one
// interface (MediaClock), so the t-grid needn't know whether an audio file, a video
// or, later, an embedded YouTube player is playing.

/**
 * An <audio> or <video> as a MediaClock. A video shows its frames' own times
 * (requestVideoFrameCallback), so the playhead changes with the picture.
 * @param {HTMLMediaElement} el
 * @returns {import('../../types/app').MediaClock}
 */
export function elementClock(el) {
  const video = el instanceof HTMLVideoElement && 'requestVideoFrameCallback' in el ? el : null;
  let frame = 0;
  let onVideo = false; // frame is a video frame callback's id, not an animation frame's
  return {
    el,
    get time() { return el.currentTime; },
    set time(secs) { el.currentTime = secs; },
    get paused() { return el.paused; },
    get muted() { return el.muted; },
    set muted(on) { el.muted = on; },
    get duration() { return Number.isFinite(el.duration) ? el.duration : 0; },
    play: () => el.play(),
    pause: () => el.pause(),
    on(type, fn) { el.addEventListener(type, () => fn()); },
    onFrame(fn) {
      this.cancelFrame();
      // A hidden video draws no frames, so it has no frame callbacks
      onVideo = !!video && video.getClientRects().length > 0;
      if (video && onVideo) frame = video.requestVideoFrameCallback((_, meta) => fn(meta.mediaTime));
      else frame = requestAnimationFrame(() => fn(el.currentTime));
    },
    cancelFrame() {
      if (video && onVideo) video.cancelVideoFrameCallback(frame);
      else cancelAnimationFrame(frame);
    },
    destroy() {
      this.cancelFrame();
      el.pause();
      el.remove();
    },
  };
}
