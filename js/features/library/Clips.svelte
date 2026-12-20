<script>
  import { recorder, player, startRecording, stopRecording, togglePlay } from './clip-session.svelte.js';

  /** @import { Clip } from '../../types/app' */
  /**
   * @typedef {{ clips: Clip[], onmenu: (anchor: HTMLElement, clip: Clip) => void, onsaved: () => void }} Props
   */
  /** @type {Props} */
  let { clips, onmenu, onsaved } = $props();

  /** @param {number} secs */
  function mmss(secs) {
    const s = Math.round(secs);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  /** @param {string} date */
  const dayText = (date) => new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  /** @param {Clip} clip */
  function playIcon(clip) {
    if (player.clipId !== clip.id) return '▶';
    return player.state === 'loading' ? '⏳' : '▮▮';
  }

  // Ten minutes in, the timer warns
  const long = $derived(recorder.seconds >= 600);
</script>

<div class="clips-toolbar">
  <button class="clips-record-btn" id="clipsRecordBtn" class:recording={recorder.recording}
    onclick={() => recorder.recording ? stopRecording() : startRecording(onsaved)}>
    {recorder.recording ? '⏹ Stop' : '● Record'}
  </button>
  <span class="clips-record-timer" id="clipsRecordTimer" class:warn={long}>
    {#if recorder.recording && recorder.seconds > 0}{long ? '⚠ ' : ''}{mmss(recorder.seconds)}{/if}
  </span>
</div>

{#if clips.length === 0}
  <div class="library-empty clips-empty"><p>No clips yet.</p><span>Hit Record to capture your playing.</span></div>
{:else}
  <div class="clips-list">
    {#each clips as clip (clip.id)}
      <div class="clip-row" data-id={clip.id}>
        <button class="clip-play-btn" class:playing={player.clipId === clip.id && player.state === 'playing'}
          title="Play" aria-label="Play {clip.title}" onclick={() => togglePlay(clip)}>{playIcon(clip)}</button>
        <div class="clip-info">
          <div class="clip-title">{clip.title}</div>
          <div class="clip-meta">{clip.duration_secs ? mmss(clip.duration_secs) : '—'} &nbsp;·&nbsp; {dayText(clip.created_at)}</div>
        </div>
        <button class="lib-menu-btn clip-menu-btn" title="More options"
          onclick={(e) => { e.stopPropagation(); onmenu(e.currentTarget, clip); }}>⋯</button>
      </div>
    {/each}
  </div>
{/if}
