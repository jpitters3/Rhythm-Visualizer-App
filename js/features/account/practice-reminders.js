// Dashboard "Set/Manage Reminders" — recurring practice reminders, configured
// like a recurring calendar event (frequency, days, time, lead time).
// Sending is handled server-side (send-practice-reminders edge function,
// on a cron schedule) — this module only saves the configuration and, for
// push, subscribes this device.

import { supabase } from '../../core/supabase-client.js';
import { currentUser, requireUser } from '../../core/state.js';
import { alert, confirm } from '../../ui/alert.js';
import { Modal } from '../../ui/modal.js';
import { subscribeToPush, isPushSupported } from './push-notifications.js';
import { qsa, targetEl, byId, qs } from '../../core/dom.js';

const DAY_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const DAY_NAMES  = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const LEAD_LABELS = { 0: 'at the scheduled time', 15: '15 min before', 30: '30 min before', 60: '1 hour before' };

let reminders = [];
let editingId = null;
let selectedDays = new Set();
let modal = null;

// The time picker is three <select>s (hour / 15-min-step minute / AM-PM)
// rather than a native <input type="time"> — that guarantees only :00/:15/
// :30/:45 are ever selectable (the cron job only ticks every 15 min, so
// anything else would just never fire), and lets it be styled to match the
// rest of the app instead of each browser's own time-input chrome.
/**
 * @param {string} hour12
 * @param {string} minute
 * @param {string} ampm
 */
function to24h(hour12, minute, ampm) {
  let h = Number(hour12) % 12;
  if (ampm === 'PM') h += 12;
  return `${String(h).padStart(2, '0')}:${minute}`;
}

function from24h(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  // Defensive rounding in case a row predates the 15-min constraint.
  const minute = String(Math.round(m / 15) * 15 % 60).padStart(2, '0');
  return { hour12, minute, ampm };
}

function timeLabel(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

function summarize(r) {
  const days = r.frequency === 'daily'
    ? 'Every day'
    : (r.days_of_week || []).slice().sort().map(/** @type {string | number} */ d => DAY_LABELS[d]).join(', ') || 'No days selected';
  const channels = [r.notify_email && 'Email', r.notify_push && 'Push'].filter(Boolean).join(' + ') || 'No channel selected';
  return `${days} · ${timeLabel(r.time_of_day.slice(0, 5))} (${LEAD_LABELS[r.lead_minutes] ?? `${r.lead_minutes} min before`}) · ${channels}`;
}

async function fetchReminders() {
  if (!currentUser) { reminders = []; return; }
  const { data, error } = await supabase
    .from('practice_reminders')
    .select('*')
    .eq('user_id', currentUser.id)
    .order('time_of_day', { ascending: true });
  if (error) { console.error('[Reminders] fetch error:', error); reminders = []; return; }
  reminders = data || [];
}

export async function refreshRemindersButton(hidden = false) {
  const btn = document.getElementById('dashRemindersBtn');
  if (!btn) return;
  if (hidden || !currentUser) { btn.style.display = 'none'; return; }
  btn.style.display = '';
  await fetchReminders();
  btn.textContent = reminders.length ? 'Manage Reminders' : 'Set Reminders';
}

function renderList() {
  const list = document.getElementById('remindersList');
  if (!list) return;
  if (!reminders.length) {
    list.innerHTML = '<div class="dash-list-empty">No reminders set yet.</div>';
    return;
  }
  list.innerHTML = reminders.map(r => `
    <div class="reminder-row${r.enabled ? '' : ' reminder-row--disabled'}" data-id="${r.id}">
      <label class="reminder-toggle">
        <input type="checkbox" class="reminder-enabled-check" ${r.enabled ? 'checked' : ''} />
        <span class="reminder-toggle-slider"></span>
      </label>
      <span class="reminder-summary">${summarize(r)}</span>
      <button type="button" class="reminder-edit-btn" title="Edit">✏️</button>
      <button type="button" class="reminder-delete-btn" title="Delete">🗑️</button>
    </div>
  `).join('');

  qsa('.reminder-row', list).forEach(row => {
    const id = row.dataset.id;
    qs('.reminder-enabled-check', row).addEventListener('change', (e) => toggleEnabled(id, targetEl(e, HTMLInputElement).checked));
    qs('.reminder-edit-btn', row).addEventListener('click', () => openEditor(reminders.find(r => r.id === id)));
    qs('.reminder-delete-btn', row).addEventListener('click', () => deleteReminder(id));
  });
}

/** @param {string} view */
function showView(view) {
  byId('remindersListView').style.display = view === 'list' ? '' : 'none';
  byId('reminderEditorView').style.display = view === 'editor' ? '' : 'none';
}

function openEditor(existing) {
  editingId = existing?.id ?? null;
  selectedDays = new Set(existing?.days_of_week ?? []);

  byId('reminderFrequency', HTMLSelectElement).value = existing?.frequency ?? 'daily';
  const { hour12, minute, ampm } = from24h(existing?.time_of_day?.slice(0, 5) ?? '18:00');
  byId('reminderHour', HTMLSelectElement).value = String(hour12);
  byId('reminderMinute', HTMLSelectElement).value = minute;
  byId('reminderAmPm', HTMLSelectElement).value = ampm;
  byId('reminderLead', HTMLSelectElement).value = String(existing?.lead_minutes ?? 0);
  byId('reminderNotifyEmail', HTMLInputElement).checked = existing?.notify_email ?? true;
  byId('reminderNotifyPush', HTMLInputElement).checked = existing?.notify_push ?? false;
  byId('reminderDeleteInEditorBtn', HTMLButtonElement).style.display = existing ? '' : 'none';

  syncDayPills();
  syncFrequencyUI();
  showView('editor');
}

function syncFrequencyUI() {
  const isWeekly = byId('reminderFrequency', HTMLSelectElement).value === 'weekly';
  byId('reminderDaysRow').style.display = isWeekly ? '' : 'none';
}

function syncDayPills() {
  qsa('.reminder-day-pill').forEach(btn => {
    btn.classList.toggle('active', selectedDays.has(Number(btn.dataset.day)));
  });
}

async function saveReminder() {
  const frequency = byId('reminderFrequency', HTMLSelectElement).value;
  const time_of_day = to24h(
    byId('reminderHour', HTMLSelectElement).value,
    byId('reminderMinute', HTMLSelectElement).value,
    byId('reminderAmPm', HTMLSelectElement).value,
  );
  const lead_minutes = Number(byId('reminderLead', HTMLSelectElement).value);
  const notify_email = byId('reminderNotifyEmail', HTMLInputElement).checked;
  const notify_push = byId('reminderNotifyPush', HTMLInputElement).checked;

  if (frequency === 'weekly' && selectedDays.size === 0) {
    await alert('Please choose at least one day.');
    return;
  }
  if (!notify_email && !notify_push) {
    await alert('Please choose at least one way to be notified.');
    return;
  }

  const row = {
    user_id: requireUser().id,
    frequency,
    days_of_week: frequency === 'weekly' ? Array.from(selectedDays).sort() : [],
    time_of_day,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    lead_minutes,
    notify_email,
    notify_push,
    enabled: true,
  };

  const query = editingId
    ? supabase.from('practice_reminders').update(row).eq('id', editingId)
    : supabase.from('practice_reminders').insert(row);

  const { error } = await query;
  if (error) {
    console.error('[Reminders] save error:', error);
    await alert('Could not save reminder.');
    return;
  }

  await fetchReminders();
  renderList();
  await refreshRemindersButton();
  showView('list');
}

/** @param {string | undefined} id */
async function deleteReminder(id) {
  if (!await confirm('Delete this reminder?')) return;
  const { error } = await supabase.from('practice_reminders').delete().eq('id', id);
  if (error) { await alert('Could not delete reminder.'); return; }
  await fetchReminders();
  renderList();
  await refreshRemindersButton();
}

/**
 * @param {string | undefined} id
 * @param {boolean} enabled
 */
async function toggleEnabled(id, enabled) {
  const { error } = await supabase.from('practice_reminders').update({ enabled }).eq('id', id);
  if (error) { await alert('Could not update reminder.'); return; }
  const r = reminders.find(x => x.id === id);
  if (r) r.enabled = enabled;
  const row = document.querySelector(`.reminder-row[data-id="${id}"]`);
  row?.classList.toggle('reminder-row--disabled', !enabled);
}

export function initPracticeReminders() {
  const overlay = document.getElementById('remindersModal');
  if (!overlay) return;
  modal = new Modal(overlay);

  document.getElementById('dashRemindersBtn')?.addEventListener('click', async () => {
    await fetchReminders();
    renderList();
    showView('list');
    modal.open();
  });

  overlay.querySelectorAll('.close-modal-btn').forEach(btn => btn.addEventListener('click', () => modal.close()));

  document.getElementById('addReminderBtn')?.addEventListener('click', () => openEditor(null));
  document.getElementById('reminderCancelBtn')?.addEventListener('click', () => showView('list'));
  document.getElementById('reminderSaveBtn')?.addEventListener('click', saveReminder);
  document.getElementById('reminderDeleteInEditorBtn')?.addEventListener('click', async () => {
    if (!editingId) return;
    await deleteReminder(editingId);
    showView('list');
  });

  document.getElementById('reminderFrequency')?.addEventListener('change', syncFrequencyUI);

  const pushCheck = document.getElementById('reminderNotifyPush');
  pushCheck?.addEventListener('change', async (e) => {
    if (!targetEl(e, HTMLInputElement).checked) return;
    if (!isPushSupported()) {
      await alert("Push notifications aren't supported in this browser.");
      targetEl(e, HTMLInputElement).checked = false;
      return;
    }
    targetEl(e, HTMLInputElement).disabled = true;
    const ok = await subscribeToPush();
    targetEl(e, HTMLInputElement).disabled = false;
    if (!ok) {
      await alert(
        Notification.permission === 'denied'
          ? 'Notifications are blocked for this site. Enable them in your browser settings to use push reminders.'
          : "Couldn't enable push notifications. Please try again."
      );
      targetEl(e, HTMLInputElement).checked = false;
    }
  });

  qsa('.reminder-day-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      const day = Number(btn.dataset.day);
      selectedDays.has(day) ? selectedDays.delete(day) : selectedDays.add(day);
      syncDayPills();
    });
  });
}
