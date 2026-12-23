const tabs = [...document.querySelectorAll('.nav-tab')];

function selectTab(selectedTab, focus = false) {
  for (const tab of tabs) {
    const selected = tab === selectedTab;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
  }
  if (focus) selectedTab.focus();
}

tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', (event) => {
    let nextIndex;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = tabs.length - 1;
    else return;
    event.preventDefault();
    selectTab(tabs[nextIndex], true);
  });
});

const checklistForm = document.querySelector('.checklist');
const checklistPanel = document.getElementById('checklist-panel');
const completionOverlay = document.getElementById('checklist-complete-overlay');

function updateChecklistCompletion() {
  const checks = [...checklistForm.querySelectorAll('.task-check')];
  const complete = checks.length > 0 && checks.every((checkbox) => checkbox.checked);
  checklistPanel.classList.toggle('is-complete', complete);
  completionOverlay.hidden = !complete;
}

checklistForm.addEventListener('change', updateChecklistCompletion);
checklistForm.addEventListener('reset', () => queueMicrotask(updateChecklistCompletion));
document.getElementById('completion-reset').addEventListener('click', () => checklistForm.reset());
updateChecklistCompletion();

const schedule = globalThis.GiftsplosionSchedule;
const countdown = globalThis.GiftsplosionCountdown;
const rows = [...document.querySelectorAll('[data-unwrapping]')];
const liveIndicator = document.getElementById('live-indicator');
const giftCountdown = document.getElementById('gift-countdown');
const currentGift = document.getElementById('current-gift');
const concertCountdown = document.getElementById('concert-countdown');
const concertStatus = document.getElementById('concert-status');
const concertCard = document.querySelector('.concert-card');
const concertClosedMessage = document.getElementById('concert-closed-message');
const concertEnabled = schedule.concert.enabled !== false;
const invalidSchedules = new Set();

function calculateSchedule(name, calculate) {
  if (invalidSchedules.has(name)) return undefined;
  try {
    return calculate();
  } catch (error) {
    invalidSchedules.add(name);
    console.error('Invalid countdown schedule: ' + name, error);
    return undefined;
  }
}

const targets = schedule.unwrapping.map((day) =>
  calculateSchedule('Unwrapping ' + day.label, () =>
    day.startsAt === null ? null : countdown.localTimestamp(day.startsAt, schedule.timeZone)
  )
);
const concertReference = concertEnabled
  ? calculateSchedule('Concert', () =>
      countdown.localTimestamp(schedule.concert.referenceConcertStart, schedule.timeZone)
    )
  : null;

document.getElementById('gift-reference-note').hidden = schedule.giftbox.confirmed;
document.getElementById('concert-reference-note').hidden = !concertEnabled || schedule.concert.confirmed;
concertCard.classList.toggle('is-closed', !concertEnabled);
concertClosedMessage.hidden = concertEnabled;
rows.forEach((row, index) => {
  row.querySelector('h3').textContent = schedule.unwrapping[index].label;
});

// A server timestamp plus a monotonic clock keeps time consistent across devices.
let clockAnchor = null;
let syncing = false;

function currentTime() {
  return clockAnchor
    ? clockAnchor.epoch + performance.now() - clockAnchor.monotonic
    : Date.now();
}

async function syncTime() {
  if (syncing || location.protocol === 'file:') return;
  syncing = true;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 4000);
  try {
    let bestRoundTrip = Infinity;
    for (let sample = 0; sample < 2; sample++) {
      const sent = performance.now();
      const response = await fetch('/.netlify/functions/time', {
        cache: 'no-store',
        signal: controller.signal
      });
      if (!response.ok) throw new Error('Time service unavailable');
      const data = await response.json();
      const received = performance.now();
      if (!Number.isFinite(data.now)) throw new Error('Invalid server time');
      const roundTrip = received - sent;
      if (roundTrip < bestRoundTrip) {
        bestRoundTrip = roundTrip;
        clockAnchor = { epoch: data.now + roundTrip / 2, monotonic: received };
        renderCountdowns();
      }
    }
  } catch {
    // Local previews and other hosts can continue using the device clock.
  } finally {
    window.clearTimeout(timeout);
    syncing = false;
  }
}

function setStatus(element, live) {
  const text = live ? 'Happening Right Now' : 'Unavailable';
  if (element.textContent !== text) element.textContent = text;
  element.classList.toggle('is-live', live);
  element.classList.toggle('is-unavailable', !live);
}

function renderCountdowns() {
  const now = currentTime();
  rows.forEach((row, index) => {
    const target = targets[index];
    const live = target === null || (target !== undefined && now >= target);
    const countdownElement = row.querySelector('[data-countdown]');
    countdownElement.textContent = countdown.formatCountdown(
      live || target === undefined ? 0 : target - now, 'days'
    );
    row.querySelector('.unwrapping-countdown').classList.toggle('is-expired', live);
    setStatus(row.querySelector('[data-status]'), live);
  });
  liveIndicator.classList.toggle('is-live-active', targets.some((target) =>
    target !== null && target !== undefined && now < target
  ));

  const gift = calculateSchedule('Giftbox', () => countdown.giftState(now, schedule.giftbox, schedule.timeZone));
  giftCountdown.textContent = countdown.formatCountdown(gift ? gift.remaining : 0, 'hours');
  currentGift.textContent = gift ? String(gift.gift) : '—';

  const concert = concertReference === undefined ? undefined : calculateSchedule('Concert', () =>
    countdown.concertState(now, concertReference, schedule.concert)
  );
  concertCountdown.textContent = countdown.formatCountdown(concert ? concert.remaining : 0, 'minutes');
  setStatus(concertStatus, Boolean(concert && concert.live));
}

renderCountdowns();
syncTime();
window.setInterval(renderCountdowns, 1000);
window.setInterval(syncTime, 300000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    renderCountdowns();
    syncTime();
  }
});
