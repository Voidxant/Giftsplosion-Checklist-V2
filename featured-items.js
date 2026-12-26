(() => {
  const panel = document.getElementById('featured-items-panel');
  if (!panel) return;

  const statusLine = document.getElementById('featured-tracker-status');
  const checkedAt = document.getElementById('featured-catalog-checked');
  const sourcesCheckedAt = document.getElementById('featured-sources-checked');
  const itemList = document.getElementById('featured-item-list');
  const candidateSection = document.getElementById('featured-candidate-section');
  const candidateList = document.getElementById('featured-candidate-list');
  const mysteryCard = document.getElementById('featured-mystery-card');
  const historyContent = document.getElementById('featured-history-content');
  const sourceStatusList = document.getElementById('featured-source-status');
  const coverageNote = document.getElementById('featured-coverage-note');
  const liveLabel = document.getElementById('featured-live-label');
  let snapshot = null;
  let requestPromise = null;
  let clientRefreshFailed = false;
  const deadlineRefreshes = new Set();

  function element(tag, className = '', text = '') {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== '') node.textContent = text;
    return node;
  }

  function safeLink(url, label, className = '') {
    const link = element('a', className, label);
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:') throw new Error('Unsupported URL');
      link.href = parsed.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    } catch {
      link.removeAttribute('href');
      link.setAttribute('aria-disabled', 'true');
    }
    return link;
  }

  function parseDate(value) {
    if (typeof value !== 'string') return null;
    const parsed = new Date(value);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }

  function dateText(value, includeTime = true) {
    const dateOnly = !includeTime && typeof value === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    const parsed = dateOnly
      ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
      : parseDate(value);
    if (!parsed) return 'Not available';
    return new Intl.DateTimeFormat(undefined, includeTime
      ? { dateStyle: 'medium', timeStyle: 'short' }
      : { dateStyle: 'medium' }).format(parsed);
  }

  function assignTime(node, value) {
    const parsed = parseDate(value);
    node.textContent = parsed ? dateText(parsed.toISOString()) : 'Not available yet';
    if (parsed) node.dateTime = parsed.toISOString();
    else node.removeAttribute('datetime');
  }

  function makeStatus(text, tone) {
    return element('span', `featured-status-pill ${tone}`, text);
  }

  function saleText(item) {
    if (item.saleState === 'on-sale') return ['On sale', 'is-on-sale'];
    if (item.saleState === 'off-sale') return ['Off sale', 'is-off-sale'];
    return ['Status unknown', 'is-unknown'];
  }

  function priceText(value) {
    return Number.isFinite(value) ? `${new Intl.NumberFormat().format(value)} Robux` : 'Price unavailable';
  }

  function makeItemCard(item) {
    const card = element('article', 'featured-item-card');
    if (item.dataState === 'stale' || clientRefreshFailed) card.classList.add('is-stale');
    if (item.dataState === 'unavailable' || item.dataState === 'invalid-data') card.classList.add('is-unavailable');

    const header = element('div', 'featured-item-header');
    const imageFrame = element('div', 'featured-item-image');
    if (item.thumbnailUrl) {
      const image = element('img');
      image.src = item.thumbnailUrl;
      image.alt = `${item.name || 'Roblox item'} catalog image`;
      image.loading = 'lazy';
      image.width = 112;
      image.height = 112;
      image.addEventListener('error', () => {
        image.remove();
        imageFrame.append(element('span', 'featured-image-placeholder', 'Image unavailable'));
      }, { once: true });
      imageFrame.append(image);
    } else {
      imageFrame.append(element('span', 'featured-image-placeholder', 'Image unavailable'));
    }
    header.append(imageFrame);

    const heading = element('div', 'featured-item-heading');
    heading.append(element('h3', '', item.name || 'Name unavailable'));
    heading.append(element('p', 'featured-item-id', `Asset ID ${item.assetId}`));
    if (item.wave) heading.append(element('p', 'featured-item-wave', item.wave));
    header.append(heading);
    card.append(header);

    const statusList = element('div', 'featured-item-statuses');
    const [saleLabel, saleTone] = saleText(item);
    statusList.append(makeStatus(saleLabel, saleTone));
    if (item.isLimited === true) statusList.append(makeStatus('Now Limited', 'is-limited'));
    else if (item.isLimited === null || item.isLimited === undefined) statusList.append(makeStatus('Limited status unknown', 'is-unknown'));
    if (item.resaleAvailable === true && item.isForSale === false) statusList.append(makeStatus('Resale only', 'is-resale'));
    else if (item.resaleAvailable === true) statusList.append(makeStatus('Resale available', 'is-resale'));
    else if (item.resaleAvailable === false && item.isLimited === true) statusList.append(makeStatus('No reseller listed', 'is-unknown'));
    card.append(statusList);

    const facts = element('dl', 'featured-item-facts');
    const addFact = (label, value) => {
      const row = element('div', 'featured-item-fact');
      row.append(element('dt', '', label), element('dd', '', value));
      facts.append(row);
    };
    addFact('Catalog price', priceText(item.price));
    if (Number.isFinite(item.lowestResalePrice)) addFact('Lowest resale listing', priceText(item.lowestResalePrice));
    const deadline = parseDate(item.offSaleDeadlineUtc);
    addFact('End time', deadline ? dateText(deadline.toISOString()) : 'End time unavailable');
    card.append(facts);

    if (deadline) {
      const deadlineRow = element('div', 'featured-deadline');
      deadlineRow.append(element('span', 'featured-deadline-label', 'Countdown'));
      const value = element('strong', 'featured-deadline-value');
      value.dataset.deadline = deadline.toISOString();
      value.dataset.assetId = String(item.assetId);
      deadlineRow.append(value);
      const note = element('small', 'featured-deadline-note');
      note.dataset.deadlineNote = String(item.assetId);
      deadlineRow.append(note);
      card.append(deadlineRow);
    }

    const stateText = item.dataState === 'stale'
      ? `Stale data · last successful item fetch ${dateText(item.lastSuccessfulFetchAt)}`
      : item.dataState === 'unavailable'
        ? 'Catalog details unavailable'
        : item.dataState === 'invalid-data'
          ? 'Catalog response was incomplete'
          : `Catalog checked ${dateText(item.fetchedAt)}`;
    const stateNode = element('p', 'featured-item-data-state', stateText);
    if (item.error) stateNode.title = item.error;
    card.append(stateNode);

    const footer = element('div', 'featured-item-footer');
    footer.append(safeLink(item.catalogUrl, 'View on Roblox', 'featured-catalog-link'));
    const evidence = element('div', 'featured-evidence');
    evidence.append(element('span', '', `Giftsplosion source confirmed ${dateText(item.confirmationDate, false)}`));
    if (item.sourceDate) evidence.append(element('span', '', `Source page date ${dateText(item.sourceDate, false)}`));
    if (item.evidenceUrl) evidence.append(safeLink(item.evidenceUrl, 'Evidence source'));
    if (item.identitySourceUrl && item.identitySourceUrl !== item.evidenceUrl) evidence.append(safeLink(item.identitySourceUrl, 'Catalog identity'));
    footer.append(evidence);
    card.append(footer);
    return card;
  }

  function makeCandidateCard(candidate) {
    const card = element('article', 'featured-item-card featured-candidate-card');
    const header = element('div', 'featured-item-header');
    const mark = element('div', 'featured-candidate-mark', '?');
    mark.setAttribute('aria-hidden', 'true');
    header.append(mark);
    const heading = element('div', 'featured-item-heading');
    heading.append(element('h3', '', candidate.name || `Possible catalog item ${candidate.assetId}`));
    heading.append(element('p', 'featured-item-id', `Asset ID ${candidate.assetId}`));
    heading.append(makeStatus('Unconfirmed candidate', 'is-unknown'));
    header.append(heading);
    card.append(header);
    card.append(element('p', 'featured-candidate-copy', 'A configured public source mentioned this catalog ID. Its connection to Giftsplosion has not been verified, so sale details and deadlines are not shown.'));
    const footer = element('div', 'featured-item-footer');
    footer.append(safeLink(candidate.catalogUrl, 'View on Roblox', 'featured-catalog-link'));
    const evidence = element('div', 'featured-evidence');
    evidence.append(element('span', '', `First seen ${dateText(candidate.firstSeenAt)}`));
    if (candidate.sourceUrl) evidence.append(safeLink(candidate.sourceUrl, 'Discovery source'));
    footer.append(evidence);
    card.append(footer);
    return card;
  }

  function renderHistory(data) {
    historyContent.replaceChildren();
    const groups = new Map();
    for (const item of data.items || []) {
      const groupName = item.wave || 'Items without a source-backed sale wave';
      if (!groups.has(groupName)) groups.set(groupName, []);
      groups.get(groupName).push(item);
    }
    for (const [groupName, items] of groups) {
      const group = element('section', 'featured-wave-group');
      group.append(element('h3', '', groupName));
      const list = element('ul', 'featured-history-list');
      for (const item of items) {
        const facts = Array.isArray(item.historicalFacts) ? item.historicalFacts : [];
        if (facts.length) {
          for (const fact of facts) {
            const row = element('li');
            row.append(element('strong', '', `${item.name}: ${dateText(fact.date, false)} — `));
            row.append(document.createTextNode(fact.text || 'Sourced event detail.'));
            if (fact.sourceUrl) row.append(document.createTextNode(' '), safeLink(fact.sourceUrl, 'Source'));
            list.append(row);
          }
        } else {
          const row = element('li', '', `${item.name}: public Giftsplosion connection confirmed ${dateText(item.confirmationDate, false)}.`);
          if (item.evidenceUrl) row.append(document.createTextNode(' '), safeLink(item.evidenceUrl, 'Source'));
          list.append(row);
        }
      }
      group.append(list);
      historyContent.append(group);
    }

    const observations = Array.isArray(data.observations) ? data.observations.slice(-30) : [];
    const section = element('section', 'featured-observation-group');
    section.append(element('h3', '', 'Saved tracker observations'));
    if (!observations.length) {
      section.append(element('p', '', 'No catalog observations have been saved yet. The first successful Netlify scan will establish the baseline.'));
    } else {
      const list = element('ul', 'featured-history-list');
      for (const observation of observations.slice().reverse()) {
        const itemName = observation.itemName || `Asset ${observation.assetId}`;
        const row = element('li');
        const catalogStatus = observation.saleState === 'on-sale' ? 'on sale' : observation.saleState === 'off-sale' ? 'off sale' : 'unknown sale state';
        const limited = observation.isLimited === true ? ', Limited' : '';
        row.append(element('strong', '', `${dateText(observation.observedAt)} — ${itemName}: `));
        row.append(document.createTextNode(`${catalogStatus}${limited}; ${observation.kind === 'catalog-change' ? 'catalog facts changed' : 'first saved observation'}.`));
        list.append(row);
      }
      section.append(list);
    }
    historyContent.append(section);
  }

  function renderSources(data) {
    sourceStatusList.replaceChildren();
    for (const source of data.sourceStatus || []) {
      const row = element('article', 'featured-source-row');
      row.append(safeLink(source.url, source.label || source.url));
      row.append(element('span', '', `Last attempt: ${dateText(source.lastAttempt)}`));
      row.append(element('span', '', `Last successful check: ${dateText(source.lastSuccess)}`));
      if (source.error) {
        const error = element('span', 'featured-source-error', `Check error: ${source.error}`);
        row.append(error);
      }
      sourceStatusList.append(row);
    }
    coverageNote.textContent = data.coverageNote || 'Only the listed sources are scanned; discovery is not exhaustive.';
  }

  function render(data) {
    const hasFreshItems = Array.isArray(data.items) && data.items.some((item) => item.dataState === 'fresh');
    const allFreshItems = Array.isArray(data.items) && data.items.length > 0 && data.items.every((item) => item.dataState === 'fresh');
    liveLabel.textContent = allFreshItems
      ? 'Live catalog data'
      : hasFreshItems ? 'Partial catalog data' : 'Catalog data unavailable';
    liveLabel.parentElement.classList.toggle('is-stale', !allFreshItems);
    itemList.replaceChildren();
    if (!Array.isArray(data.items) || data.items.length === 0) {
      itemList.append(element('p', 'featured-empty', 'No confirmed items are available yet. Catalog errors are not treated as proof that an item is off sale.'));
    } else {
      for (const item of data.items) itemList.append(makeItemCard(item));
    }
    const candidates = Array.isArray(data.candidates) ? data.candidates : [];
    candidateSection.hidden = candidates.length === 0;
    candidateList.replaceChildren(...candidates.map(makeCandidateCard));
    mysteryCard.hidden = (data.items || []).some((item) => {
      const releaseAt = parseDate(item.releaseAt);
      return releaseAt && releaseAt.getTime() > Date.now();
    });
    assignTime(checkedAt, data.catalogFetchedAt);
    assignTime(sourcesCheckedAt, data.sourcesCheckedAt);
    renderHistory(data);
    renderSources(data);
    renderDeadlines();
  }

  function formatRemaining(milliseconds) {
    const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const pad = (value) => String(value).padStart(2, '0');
    return `${String(days).padStart(2, '0')}d ${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
  }

  function renderDeadlines() {
    if (!snapshot) return;
    const now = Date.now();
    panel.querySelectorAll('[data-deadline]').forEach((node) => {
      const deadline = parseDate(node.dataset.deadline);
      if (!deadline) {
        node.textContent = 'End time unavailable';
        return;
      }
      const remaining = deadline.getTime() - now;
      const note = panel.querySelector(`[data-deadline-note="${node.dataset.assetId}"]`);
      if (remaining <= 0) {
        node.textContent = '00d 00h 00m 00s';
        if (note) note.textContent = 'Deadline reached · waiting for Roblox catalog confirmation';
        const key = `${node.dataset.assetId}:${deadline.toISOString()}`;
        if (!deadlineRefreshes.has(key)) {
          deadlineRefreshes.add(key);
          loadSnapshot(true);
        }
      } else {
        node.textContent = formatRemaining(remaining);
        if (note) note.textContent = 'Countdown uses the item’s absolute UTC off-sale deadline';
      }
    });
  }

  function isVisible() {
    return !panel.hidden && !document.getElementById('countdowns-panel').hidden;
  }

  async function loadSnapshot(force = false) {
    if (requestPromise) return requestPromise;
    const requestUrl = `/.netlify/functions/featured-items${force ? '?refresh=1' : ''}`;
    requestPromise = (async () => {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 12_000);
      try {
        if (!snapshot) statusLine.textContent = 'Loading live catalog and source records…';
        const response = await fetch(requestUrl, { cache: 'no-store', signal: controller.signal });
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.items)) throw new Error(data.error || 'Tracker response was unavailable');
        snapshot = data;
        clientRefreshFailed = false;
        if (data.catalogError) {
          statusLine.textContent = 'Roblox catalog check failed. The last confirmed item facts are being shown as stale.';
        } else {
          statusLine.textContent = 'Tracker data is available. Item sale facts and Giftsplosion evidence are shown separately.';
        }
        render(snapshot);
      } catch (error) {
        clientRefreshFailed = true;
        statusLine.textContent = snapshot
          ? 'Could not refresh the tracker. The last successful data is still shown.'
          : 'Featured Items data is unavailable right now. Try opening this section again after Netlify Functions are deployed.';
        if (snapshot) render(snapshot);
      } finally {
        window.clearTimeout(timeout);
        requestPromise = null;
      }
    })();
    return requestPromise;
  }

  function open() {
    if (!snapshot) loadSnapshot();
    else if (Date.now() - Date.parse(snapshot.catalogFetchedAt || 0) > 45_000) loadSnapshot();
  }

  window.GiftsplosionFeaturedItems = { open };
  window.setInterval(() => {
    if (isVisible()) renderDeadlines();
  }, 1000);
  window.setInterval(() => {
    if (isVisible()) loadSnapshot();
  }, 60_000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && isVisible()) loadSnapshot();
  });
})();
