const tabs = [...document.querySelectorAll('.nav-tab')];
const checklistPanel = document.getElementById('checklist-panel');
const checklistForm = document.querySelector('.checklist');
const checklistBox = document.getElementById('checklist-box');
const taskChecks = [...checklistForm.querySelectorAll('.task-check')];
const completionOverlay = document.getElementById('checklist-complete-overlay');
const completionRing = document.getElementById('completion-ring');
const completionPercent = document.getElementById('completion-percent');
const progressCount = document.getElementById('progress-count');
const completionResetButton = document.getElementById('completion-reset');
const completionUndoButton = document.getElementById('completion-undo');
const privateInventoryOverlay = document.getElementById('private-inventory-overlay');
const badgeCheckingOverlay = document.getElementById('badge-checking-overlay');
const badgeCheckerToggle = document.getElementById('badge-checker-toggle');
const badgeLookupForm = document.getElementById('badge-lookup-form');
const badgeUsernameInput = document.getElementById('badge-username');
const badgeCheckerStatus = document.getElementById('badge-checker-status');
const checkBadgesButton = document.getElementById('check-badges-button');
const checkBadgesControl = document.getElementById('check-badges-control');
const checkBadgesTooltip = document.getElementById('check-badges-tooltip');
const backToTop = document.getElementById('back-to-top');
let badgeTooltipTimer = 0;
let versionTooltipTimer = 0;
const manualStorageKey = 'giftsplosion-checklist-manual-v1';
const manualHistoryStorageKey = 'giftsplosion-checklist-history-v1';
const checkerStorageKey = 'giftsplosion-badge-checker-v1';
const badgeRefreshInterval = 5 * 60 * 1000;

function readSavedValue(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function saveValue(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    setCheckerMessage('This browser is blocking local storage, so checklist settings cannot be saved.', 'error');
  }
}

function emptyTaskResults() {
  return Object.fromEntries(taskChecks.map((checkbox) => [checkbox.id, null]));
}

const savedManualState = readSavedValue(manualStorageKey, {});
const manualTaskState = Object.fromEntries(taskChecks.map((checkbox) => [
  checkbox.id,
  savedManualState && savedManualState[checkbox.id] === true
]));
const savedManualHistory = readSavedValue(manualHistoryStorageKey, []);
let manualCompletionOrder = Array.isArray(savedManualHistory)
  ? savedManualHistory.filter((id, index, ids) => taskChecks.some((checkbox) => checkbox.id === id) && manualTaskState[id] && ids.indexOf(id) === index)
  : [];
for (const checkbox of taskChecks) {
  if (manualTaskState[checkbox.id] && !manualCompletionOrder.includes(checkbox.id)) manualCompletionOrder.push(checkbox.id);
}
let savedCheckerState = readSavedValue(checkerStorageKey, {});
if (!savedCheckerState || typeof savedCheckerState !== 'object' || Array.isArray(savedCheckerState)) {
  savedCheckerState = {};
}
let badgeResults = emptyTaskResults();
if (savedCheckerState.results && typeof savedCheckerState.results === 'object') {
  for (const checkbox of taskChecks) {
    const result = savedCheckerState.results[checkbox.id];
    if (result === true || result === false) badgeResults[checkbox.id] = result;
  }
}
let checkerActive = savedCheckerState.enabled === true;
let checkerUsername = typeof savedCheckerState.username === 'string' ? savedCheckerState.username : '';
let resultsUsername = typeof savedCheckerState.resultsUsername === 'string' ? savedCheckerState.resultsUsername : '';
let privateInventory = false;
let badgeRequestInProgress = false;
let badgeRequestGeneration = 0;
let lastBadgeRequestAt = 0;

for (const checkbox of taskChecks) checkbox.checked = manualTaskState[checkbox.id];
badgeCheckerToggle.checked = checkerActive;
badgeUsernameInput.value = checkerUsername;

function saveManualChecklist(changedCheckbox = null) {
  for (const checkbox of taskChecks) manualTaskState[checkbox.id] = checkbox.checked;
  if (changedCheckbox) {
    manualCompletionOrder = manualCompletionOrder.filter((id) => id !== changedCheckbox.id);
    if (changedCheckbox.checked) manualCompletionOrder.push(changedCheckbox.id);
  }
  manualCompletionOrder = manualCompletionOrder.filter((id) => manualTaskState[id]);
  saveValue(manualStorageKey, manualTaskState);
  saveValue(manualHistoryStorageKey, manualCompletionOrder);
}

function saveCheckerSettings() {
  saveValue(checkerStorageKey, {
    enabled: checkerActive,
    username: checkerUsername,
    results: checkerActive ? badgeResults : {},
    resultsUsername: checkerActive ? resultsUsername : ''
  });
}

function setCheckerMessage(message, state = '') {
  badgeCheckerStatus.textContent = message;
  if (state) badgeCheckerStatus.dataset.state = state;
  else delete badgeCheckerStatus.dataset.state;
}

function renderBadgeIndicators() {
  for (const checkbox of taskChecks) {
    const taskLabel = checkbox.closest('.task-label');
    let indicator = taskLabel.querySelector('.badge-check-result');
    if (!indicator) {
      indicator = document.createElement('span');
      indicator.className = 'badge-check-result';
      taskLabel.insertBefore(indicator, taskLabel.querySelector('.game-name'));
    }

    const result = badgeResults[checkbox.id];
    indicator.classList.toggle('is-owned', result === true);
    indicator.classList.toggle('is-missing', result === false);
    indicator.classList.toggle('is-unknown', result !== true && result !== false);
    indicator.replaceChildren();
    indicator.hidden = result !== true && result !== false;
    if (result === true || result === false) {
      const icon = document.createElement('img');
      icon.src = result ? 'badge-check.png' : 'badge-cross.png';
      icon.alt = '';
      indicator.append(icon);
    }
  }
}

function updateChecklistCompletion() {
  const completedCount = taskChecks.filter((checkbox) => checkbox.checked).length;
  const percent = Math.round((completedCount / taskChecks.length) * 100);
  completionPercent.textContent = `${percent}%`;
  completionRing.style.setProperty('--completion-progress', `${percent}%`);
  completionRing.style.setProperty('--completion-fade-end', `${Math.min(8, percent)}%`);
  completionRing.classList.toggle('is-complete', percent === 100);
  completionRing.setAttribute('aria-valuenow', String(percent));
  progressCount.textContent = `${completedCount}/${taskChecks.length} Finished`;
  const complete = taskChecks.length > 0 && taskChecks.every((checkbox) => checkbox.checked);
  if (complete) checklistBox.scrollTop = 0;
  checklistBox.classList.toggle('is-complete', complete);
  completionOverlay.hidden = !complete;
}

function setPrivateInventory(isPrivate) {
  privateInventory = isPrivate;
  checklistBox.classList.toggle('is-private', isPrivate);
  privateInventoryOverlay.hidden = !isPrivate;
  if (isPrivate) checklistBox.scrollTop = 0;
  for (const checkbox of taskChecks) checkbox.disabled = checkerActive || isPrivate;
}

function setBadgeChecking(isChecking) {
  checklistBox.classList.toggle('is-checking', isChecking);
  badgeCheckingOverlay.hidden = !isChecking;
  if (isChecking) checklistBox.scrollTop = 0;
}

function applyCheckerMode() {
  badgeLookupForm.hidden = !checkerActive;
  document.querySelector('.auto-badge-box').classList.toggle('is-enabled', checkerActive);
  checklistBox.classList.toggle('badge-checker-active', checkerActive);
  checkBadgesControl.hidden = !checkerActive || !resultsUsername;
  checkBadgesButton.disabled = !checkerActive;
  completionResetButton.textContent = 'Reset?';
  setPrivateInventory(privateInventory);

  if (checkerActive) {
    for (const checkbox of taskChecks) checkbox.checked = badgeResults[checkbox.id] === true;
    renderBadgeIndicators();
    if (checkerUsername && resultsUsername) {
      setCheckerMessage('Last confirmed results are for @' + resultsUsername + '.', 'success');
    } else {
      setCheckerMessage('');
    }
  } else {
    for (const checkbox of taskChecks) checkbox.checked = manualTaskState[checkbox.id];
    privateInventory = false;
    checklistBox.classList.remove('is-private');
    privateInventoryOverlay.hidden = true;
    badgeResults = emptyTaskResults();
    resultsUsername = '';
    badgeUsernameInput.value = '';
    checkerUsername = '';
    setCheckerMessage('');
  }
  updateChecklistCompletion();
}

function setBadgeResults(results, username) {
  for (const checkbox of taskChecks) {
    const result = results[checkbox.id];
    if (result !== true && result !== false) throw new Error('The badge service returned incomplete results.');
  }
  badgeResults = Object.fromEntries(taskChecks.map((checkbox) => [checkbox.id, results[checkbox.id]]));
  resultsUsername = username;
  for (const checkbox of taskChecks) checkbox.checked = badgeResults[checkbox.id] === true;
  renderBadgeIndicators();
  checkBadgesControl.hidden = !checkerActive || !resultsUsername;
  updateChecklistCompletion();
}

async function runBadgeCheck(username = checkerUsername) {
  const cleanUsername = username.trim();
  if (!checkerActive || badgeRequestInProgress || checklistPanel.hidden || document.hidden) return;
  if (!cleanUsername) {
    setCheckerMessage('Enter a Roblox username before checking badges.', 'error');
    badgeUsernameInput.focus();
    return;
  }

  setPrivateInventory(false);
  setBadgeChecking(true);
  checkerUsername = cleanUsername;
  badgeUsernameInput.value = cleanUsername;
  saveCheckerSettings();
  badgeRequestInProgress = true;
  const requestGeneration = ++badgeRequestGeneration;
  lastBadgeRequestAt = Date.now();
  checkBadgesButton.disabled = true;
  setCheckerMessage('Checking badges for @' + cleanUsername + '…');

  try {
    const response = await fetch('/.netlify/functions/roblox-badges', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: cleanUsername })
    });
    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error('The badge service returned an unreadable response.');
    }
    if (requestGeneration !== badgeRequestGeneration || !checkerActive) return;

    if (data.code === 'private-inventory') {
      setPrivateInventory(true);
      setCheckerMessage('Badge results are paused because this account’s inventory is private.', 'error');
      return;
    }
    if (!response.ok) {
      const messages = {
        'checker-not-configured': 'The badge checker is not configured on this Netlify site yet.',
        'username-not-found': 'Roblox could not find that username. Check the spelling and try again.',
        'rate-limited': 'Roblox is rate limiting badge checks. The last confirmed results are unchanged; try again later.',
        'inventory-permission': 'Roblox did not allow this badge lookup. Check the Open Cloud inventory permission and API key.'
      };
      throw new Error(messages[data.code] || 'Roblox badge lookup failed. The last confirmed results are unchanged.');
    }

    if (!data.results || typeof data.results !== 'object') throw new Error('Roblox returned an invalid badge response. The last confirmed results are unchanged.');
    setPrivateInventory(false);
    setBadgeResults(data.results, data.username || cleanUsername);
    setCheckerMessage('Checked all 29 game badges for @' + (data.username || cleanUsername) + '.', 'success');
    saveCheckerSettings();
  } catch (error) {
    if (requestGeneration !== badgeRequestGeneration || !checkerActive) return;
    const detail = error.message || 'Badge lookup failed.';
    let message = detail.includes('unchanged') ? detail : detail + ' The last confirmed results are unchanged.';
    if (resultsUsername && resultsUsername.toLowerCase() !== cleanUsername.toLowerCase()) {
      message += ' Those results are for @' + resultsUsername + '.';
    }
    setCheckerMessage(message, 'error');
  } finally {
    if (requestGeneration === badgeRequestGeneration) {
      badgeRequestInProgress = false;
      checkBadgesButton.disabled = !checkerActive;
      setBadgeChecking(false);
    }
  }
}

function maybeRefreshBadges() {
  if (checkerActive && checkerUsername && !checklistPanel.hidden && !document.hidden && Date.now() - lastBadgeRequestAt >= badgeRefreshInterval) {
    runBadgeCheck(checkerUsername);
  }
}

function selectTab(selectedTab, focus = false) {
  for (const tab of tabs) {
    const selected = tab === selectedTab;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
  }
  if (focus) selectedTab.focus();
  if (selectedTab.id === 'checklist-tab') maybeRefreshBadges();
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

checklistForm.addEventListener('change', (event) => {
  if (!checkerActive && event.target.matches('.task-check')) saveManualChecklist(event.target);
  updateChecklistCompletion();
});
checklistForm.addEventListener('reset', () => queueMicrotask(() => {
  if (!checkerActive) saveManualChecklist();
  updateChecklistCompletion();
}));
completionResetButton.addEventListener('click', () => {
  if (checkerActive) {
    for (const checkbox of taskChecks) manualTaskState[checkbox.id] = false;
    saveValue(manualStorageKey, manualTaskState);
    setCheckerMessage('Manual checklist progress was reset. Confirmed badge results remain active.', 'success');
  } else {
    checklistForm.reset();
  }
});
completionUndoButton.addEventListener('click', () => {
  if (checkerActive) return;
  const lastTaskId = manualCompletionOrder.pop() || [...taskChecks].reverse().find((checkbox) => checkbox.checked)?.id;
  const lastTask = taskChecks.find((checkbox) => checkbox.id === lastTaskId);
  if (!lastTask) return;
  lastTask.checked = false;
  saveManualChecklist();
  updateChecklistCompletion();
});
badgeCheckerToggle.addEventListener('change', () => {
  checkerActive = badgeCheckerToggle.checked;
  privateInventory = false;
  if (!checkerActive) {
    badgeRequestGeneration++;
    badgeRequestInProgress = false;
    setBadgeChecking(false);
  }
  applyCheckerMode();
  saveCheckerSettings();
  if (checkerActive) maybeRefreshBadges();
});
badgeLookupForm.addEventListener('submit', (event) => {
  event.preventDefault();
  runBadgeCheck(badgeUsernameInput.value);
});
checkBadgesButton.addEventListener('click', () => runBadgeCheck(badgeUsernameInput.value));
function showBadgeTooltipAfterDelay() {
  clearTimeout(badgeTooltipTimer);
  checkBadgesTooltip.hidden = true;
  badgeTooltipTimer = window.setTimeout(() => {
    checkBadgesTooltip.hidden = false;
  }, 2000);
}
function hideBadgeTooltip() {
  clearTimeout(badgeTooltipTimer);
  checkBadgesTooltip.hidden = true;
}
checkBadgesButton.addEventListener('pointerenter', showBadgeTooltipAfterDelay);
checkBadgesButton.addEventListener('pointerleave', hideBadgeTooltip);
checkBadgesButton.addEventListener('pointercancel', hideBadgeTooltip);
checkBadgesButton.addEventListener('pointerup', (event) => {
  if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
  clearTimeout(badgeTooltipTimer);
  if (checkBadgesTooltip.hidden) return;
  badgeTooltipTimer = window.setTimeout(hideBadgeTooltip, 4000);
});
checkBadgesButton.addEventListener('focus', showBadgeTooltipAfterDelay);
checkBadgesButton.addEventListener('blur', hideBadgeTooltip);
const versionLabel = document.querySelector('.site-version');
versionLabel.addEventListener('pointerdown', (event) => {
  if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
  clearTimeout(versionTooltipTimer);
  versionLabel.classList.remove('is-tooltip-open');
  versionTooltipTimer = window.setTimeout(() => versionLabel.classList.add('is-tooltip-open'), 600);
});
function closeVersionTooltip(event) {
  if (event?.pointerType && event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
  clearTimeout(versionTooltipTimer);
  if (versionLabel.classList.contains('is-tooltip-open')) {
    versionTooltipTimer = window.setTimeout(() => versionLabel.classList.remove('is-tooltip-open'), 4000);
  }
}
versionLabel.addEventListener('pointerup', closeVersionTooltip);
versionLabel.addEventListener('pointercancel', closeVersionTooltip);
versionLabel.addEventListener('pointerleave', closeVersionTooltip);
versionLabel.addEventListener('blur', () => versionLabel.classList.remove('is-tooltip-open'));
backToTop.addEventListener('click', () => {
  window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
});
function updateBackToTopVisibility() {
  const atPageBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24;
  backToTop.hidden = !atPageBottom;
}
window.addEventListener('scroll', updateBackToTopVisibility, { passive: true });
window.addEventListener('resize', updateBackToTopVisibility);
new MutationObserver(updateBackToTopVisibility).observe(checklistPanel, { attributes: true, attributeFilter: ['hidden'] });
updateBackToTopVisibility();
window.setInterval(maybeRefreshBadges, 30000);
document.addEventListener('visibilitychange', maybeRefreshBadges);
applyCheckerMode();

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
const countdownGrid = document.getElementById('countdown-grid');
const featuredItemsPanel = document.getElementById('featured-items-panel');
const countdownRevealButtons = [...document.querySelectorAll('[data-countdown-reveal]')];
const countdownPanels = [...document.querySelectorAll('[data-countdown-panel]')];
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
const concertButton = countdownRevealButtons.find((button) => button.dataset.countdownReveal === 'concert');
if (concertButton) concertButton.disabled = !concertEnabled;
countdownRevealButtons.forEach((button) => {
  button.addEventListener('click', () => {
    const panelName = button.dataset.countdownReveal;
    if (panelName === 'concert' && !concertEnabled) return;
    const showFeaturedItems = panelName === 'featured-items';
    featuredItemsPanel.hidden = !showFeaturedItems;
    countdownGrid.hidden = showFeaturedItems;
    if (!showFeaturedItems) {
      for (const panel of countdownPanels) panel.hidden = panel.dataset.countdownPanel !== panelName;
    }
    for (const selectorButton of countdownRevealButtons) {
      selectorButton.setAttribute('aria-expanded', String(selectorButton === button));
    }
    if (showFeaturedItems) globalThis.GiftsplosionFeaturedItems?.open();
  });
});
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
