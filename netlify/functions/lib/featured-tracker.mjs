import { getStore } from '@netlify/blobs';
import config from '../../../data/featured-items.json' with { type: 'json' };

const store = getStore({ name: 'featured-items-tracker', consistency: 'strong' });
const stateKey = 'tracker-state-v1';
const lockKey = 'tracker-refresh-lock-v1';
const publicSources = new Map(config.announcementSources.map((source) => [source.url, source]));
const cacheWindowMs = 45_000;
const forcedRefreshWindowMs = 15_000;
const timeoutMs = 6_000;
const maxCandidateItems = 50;
const maxObservations = 2_000;
let memoryCache = null;

function nowIso() { return new Date().toISOString(); }
function validId(value) { return typeof value === 'string' && /^\d{1,20}$/.test(value); }
function delay(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function emptyState() {
  return {
    catalogFetchedAt: null,
    catalogAttemptedAt: null,
    forcedRefreshAt: null,
    catalogError: null,
    itemsById: {},
    observations: [],
    candidates: {},
    sourcesCheckedAt: null,
    sourceStatus: Object.fromEntries(config.announcementSources.map((source) => [source.url, {
      url: source.url,
      label: source.label,
      sourceType: source.sourceType,
      lastAttempt: null,
      lastSuccess: null,
      error: null
    }]))
  };
}

async function readState() {
  const saved = await store.get(stateKey, { type: 'json', consistency: 'strong' });
  if (!saved || typeof saved !== 'object') return emptyState();
  const state = { ...emptyState(), ...saved };
  state.itemsById ||= {};
  state.candidates ||= {};
  state.observations = Array.isArray(state.observations) ? state.observations : [];
  state.sourceStatus = { ...emptyState().sourceStatus, ...(state.sourceStatus || {}) };
  return state;
}

async function fetchParsed(url, options, parser, label) {
  let lastError;
  let requestOptions = { ...options };
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...requestOptions, signal: controller.signal, redirect: 'error' });
      if (!response.ok) {
        const error = new Error(`${label} returned HTTP ${response.status}`);
        const csrfToken = response.status === 403 ? response.headers.get('x-csrf-token') : null;
        error.retryable = response.status === 429 || response.status >= 500 || Boolean(csrfToken);
        if (csrfToken) error.csrfToken = csrfToken;
        throw error;
      }
      return await parser(response);
    } catch (error) {
      lastError = error;
      const retryable = error?.name === 'AbortError' || error?.retryable || error instanceof TypeError;
      if (attempt === 1 || !retryable) break;
      if (error?.csrfToken) {
        requestOptions = {
          ...requestOptions,
          headers: { ...(requestOptions.headers || {}), 'x-csrf-token': error.csrfToken }
        };
      }
      await delay(300 * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  if (lastError?.name === 'AbortError') throw new Error(`${label} request timed out`);
  throw lastError || new Error(`${label} request failed`);
}

async function fetchCatalog(items) {
  const requested = items.filter((item) => validId(item.id)).slice(0, 100).map((item) => ({ itemType: 'Asset', id: Number(item.id) }));
  if (!requested.length) return { data: [], fetchedAt: nowIso() };
  const response = await fetchParsed(config.catalogEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: requested })
  }, async (res) => res.json(), 'Roblox catalog');
  if (!Array.isArray(response?.data)) throw new Error('Roblox catalog response did not include a data array');
  return { data: response.data, fetchedAt: nowIso() };
}

async function fetchThumbnails(ids) {
  if (!ids.length) return {};
  const url = new URL(config.thumbnailEndpoint);
  url.searchParams.set('assetIds', ids.join(','));
  url.searchParams.set('size', '150x150');
  url.searchParams.set('format', 'Png');
  url.searchParams.set('isCircular', 'false');
  const response = await fetchParsed(url, {}, async (res) => res.json(), 'Roblox thumbnails');
  if (!Array.isArray(response?.data)) throw new Error('Roblox thumbnail response did not include a data array');
  return Object.fromEntries(response.data.map((entry) => {
    const targetId = String(entry?.targetId ?? '');
    let imageUrl = null;
    try {
      const parsed = new URL(entry?.imageUrl);
      if (parsed.protocol === 'https:' && (parsed.hostname === 'rbxcdn.com' || parsed.hostname.endsWith('.rbxcdn.com'))) imageUrl = parsed.href;
    } catch { /* a bad thumbnail never invalidates catalog facts */ }
    return [targetId, imageUrl];
  }).filter(([id]) => validId(id)));
}

function validDeadline(value) {
  const hasExplicitZone = typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/i.test(value);
  return hasExplicitZone && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
}

function normalizedCatalog(item, entry, thumbnailUrl, fetchedAt, previous) {
  const itemStatus = Array.isArray(entry.itemStatus) ? entry.itemStatus.filter((value) => typeof value === 'string' || Number.isSafeInteger(value)) : null;
  const itemRestrictions = Array.isArray(entry.itemRestrictions) ? entry.itemRestrictions.filter((value) => typeof value === 'string' || Number.isSafeInteger(value)) : null;
  const priceStatus = typeof entry.priceStatus === 'string' ? entry.priceStatus : null;
  const markedForSale = itemStatus?.includes('Sale') === true;
  const knownNotForSale = ['OffSale', 'NoResellers'].includes(priceStatus);
  const isForSale = typeof entry.isOffSale === 'boolean'
    ? !entry.isOffSale
    : (markedForSale ? true : (knownNotForSale ? false : null));
  const recognizedLimitedRestriction = itemRestrictions?.some((restriction) =>
    restriction === 'Limited' || restriction === 'LimitedUnique' || restriction === 'Collectible'
  ) === true;
  const stringRestrictions = itemRestrictions?.filter((restriction) => typeof restriction === 'string') || [];
  const knownNonLimitedRestrictions = itemRestrictions !== null && (
    itemRestrictions.length === 0 || (stringRestrictions.length === itemRestrictions.length && !recognizedLimitedRestriction)
  );
  const hasCollectibleId = typeof entry.collectibleItemId === 'string' && entry.collectibleItemId.length > 0;
  const hasLimitedQuantity = Number.isFinite(entry.totalQuantity) && entry.totalQuantity > 0;
  const isLimited = typeof entry.isLimited === 'boolean'
    ? entry.isLimited
    : (recognizedLimitedRestriction ? true
      : (hasCollectibleId || hasLimitedQuantity ? true
        : (knownNonLimitedRestrictions ? false : null)));
  const lowestResalePrice = Number.isFinite(entry.lowestResalePrice)
    ? entry.lowestResalePrice
    : (Number.isFinite(entry.lowestPrice) ? entry.lowestPrice : null);
  const resaleAvailable = typeof entry.hasResellers === 'boolean'
    ? entry.hasResellers
    : (lowestResalePrice !== null ? true : (priceStatus === 'NoResellers' ? false : null));
  const name = entry.name.trim();
  const facts = {
    assetId: item.id,
    name,
    catalogUrl: `${config.robloxCatalogBase}${item.id}`,
    thumbnailUrl: thumbnailUrl || previous?.thumbnailUrl || null,
    price: Number.isFinite(entry.price) ? entry.price : null,
    lowestResalePrice,
    saleState: isForSale === true ? 'on-sale' : (isForSale === false ? 'off-sale' : 'unknown'),
    isForSale,
    isLimited,
    resaleAvailable,
    offSaleDeadlineUtc: validDeadline(entry.offSaleDeadline),
    fetchedAt,
    lastSuccessfulFetchAt: fetchedAt,
    dataState: 'fresh',
    error: null,
    rawFacts: {
      itemStatus,
      itemRestrictions,
      priceStatus,
      isOffSale: typeof entry.isOffSale === 'boolean' ? entry.isOffSale : null,
      hasResellers: typeof entry.hasResellers === 'boolean' ? entry.hasResellers : null,
      offSaleDeadline: entry.offSaleDeadline ?? null,
      lowestPrice: Number.isFinite(entry.lowestPrice) ? entry.lowestPrice : null,
      lowestResalePrice: Number.isFinite(entry.lowestResalePrice) ? entry.lowestResalePrice : null,
      totalQuantity: Number.isFinite(entry.totalQuantity) ? entry.totalQuantity : null,
      collectibleItemId: hasCollectibleId ? entry.collectibleItemId : null,
      unitsAvailableForConsumption: Number.isFinite(entry.unitsAvailableForConsumption) ? entry.unitsAvailableForConsumption : null
    },
    evidence: {
      wave: item.wave || null,
      sourceUrl: item.evidenceUrl || null,
      identitySourceUrl: item.identitySourceUrl || null,
      confirmationDate: item.confirmedAt || null,
      sourceObservationDate: item.sourceDate || null,
      confirmationType: item.confirmationType || 'candidate',
      historicalFacts: item.historicalFacts || []
    }
  };
  const changed = Boolean(previous) && ['saleState', 'isLimited', 'resaleAvailable', 'price', 'lowestResalePrice', 'offSaleDeadlineUtc'].some((key) => previous[key] !== facts[key]);
  return { facts, changed };
}

function normalizeSourceUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || !publicSources.has(parsed.href)) return null;
    return parsed.href;
  } catch { return null; }
}

function extractCatalogIds(text) {
  const ids = new Set();
  for (const match of text.matchAll(/(?:roblox\.com\/catalog\/|catalog\/)(\d{5,20})(?:[/?#]|\b)/gi)) ids.add(match[1]);
  return [...ids];
}

async function scanAnnouncementSources(state) {
  const scanTime = nowIso();
  const results = await Promise.all(config.announcementSources.map(async (source) => {
    const url = normalizeSourceUrl(source.url);
    if (!url) return { url: source.url, ids: [], error: 'Source URL is not on the configured allowlist', attemptedAt: scanTime };
    try {
      const text = await fetchParsed(url, { headers: { 'User-Agent': 'GiftsplosionFeaturedTracker/1.0' } }, async (response) => response.text(), source.label);
      if (text.length > 4_000_000) throw new Error('Source exceeded the scan size limit');
      return { url, ids: extractCatalogIds(text), attemptedAt: scanTime, successAt: nowIso(), error: null };
    } catch (error) {
      return { url, ids: [], attemptedAt: scanTime, successAt: null, error: String(error?.message || 'Source fetch failed') };
    }
  }));
  const discovered = [];
  for (const result of results) {
    const source = publicSources.get(result.url);
    const old = state.sourceStatus[result.url] || {};
    state.sourceStatus[result.url] = {
      url: result.url,
      label: source?.label || old.label || result.url,
      sourceType: source?.sourceType || old.sourceType || 'public',
      lastAttempt: result.attemptedAt,
      lastSuccess: result.successAt || old.lastSuccess || null,
      error: result.error
    };
    if (!result.successAt) continue;
    for (const id of result.ids) {
      if (config.items.some((item) => item.id === id)) continue;
      if (!state.candidates[id]) {
        state.candidates[id] = { assetId: id, firstSeenAt: result.successAt, sourceUrl: result.url, status: 'unconfirmed' };
        discovered.push(id);
      }
    }
  }
  state.sourcesCheckedAt = nowIso();
  return [...new Set(discovered)];
}

async function acquireRefreshLock() {
  const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const value = { token, expiresAt: Date.now() + 45_000 };
  const current = await store.getWithMetadata(lockKey, { type: 'json', consistency: 'strong' });
  if (current?.data?.expiresAt > Date.now()) return null;
  try {
    if (current?.etag) await store.setJSON(lockKey, value, { onlyIfMatch: current.etag });
    else await store.setJSON(lockKey, value, { onlyIfNew: true });
    return token;
  } catch { return null; }
}

async function releaseRefreshLock(token) {
  try {
    const current = await store.getWithMetadata(lockKey, { type: 'json', consistency: 'strong' });
    if (current?.data?.token === token) await store.setJSON(lockKey, { token: '', expiresAt: 0 }, { onlyIfMatch: current.etag });
  } catch { /* the lock expires automatically if storage is temporarily unavailable */ }
}

function addObservations(state, item, facts, changed, at) {
  if (!state.itemsById[item.id] || changed) {
    state.observations.push({
      assetId: item.id,
      itemName: facts.name,
      observedAt: at,
      kind: changed ? 'catalog-change' : 'first-observation',
      saleState: facts.saleState,
      isLimited: facts.isLimited,
      resaleAvailable: facts.resaleAvailable,
      price: facts.price,
      lowestResalePrice: facts.lowestResalePrice,
      offSaleDeadlineUtc: facts.offSaleDeadlineUtc,
      source: 'Roblox public catalog response'
    });
  }
}

async function doRefresh(state, { scanSources = false } = {}) {
  if (scanSources) await scanAnnouncementSources(state);
  const candidateItems = Object.keys(state.candidates).slice(0, maxCandidateItems).map((id) => ({
    id,
    name: state.candidates[id].catalogName || null,
    wave: null,
    evidenceUrl: state.candidates[id].sourceUrl,
    identitySourceUrl: null,
    confirmedAt: null,
    sourceDate: null,
    confirmationType: 'candidate'
  }));
  const allItems = [...config.items, ...candidateItems];
  const ids = allItems.map((item) => item.id);
  const [catalogResult, thumbnailResult] = await Promise.allSettled([fetchCatalog(allItems), fetchThumbnails(ids)]);
  const attemptAt = state.catalogAttemptedAt || nowIso();
  if (catalogResult.status === 'rejected') {
    const error = String(catalogResult.reason?.message || 'Catalog unavailable');
    for (const item of allItems) {
      const old = state.itemsById[item.id];
      state.itemsById[item.id] = old
        ? { ...old, dataState: 'stale', error }
        : { assetId: item.id, name: item.name || `Unconfirmed candidate ${item.id}`, catalogUrl: `${config.robloxCatalogBase}${item.id}`, thumbnailUrl: null, price: null, lowestResalePrice: null, saleState: 'unknown', isForSale: null, isLimited: null, resaleAvailable: null, offSaleDeadlineUtc: null, fetchedAt: attemptAt, lastSuccessfulFetchAt: null, dataState: 'unavailable', error, evidence: { sourceUrl: item.evidenceUrl || null, confirmationType: item.confirmationType || 'candidate' } };
    }
    state.catalogError = error;
    return state;
  }
  const catalog = catalogResult.value;
  const thumbnails = thumbnailResult.status === 'fulfilled' ? thumbnailResult.value : {};
  const byId = new Map(catalog.data.filter((entry) => entry && Number.isSafeInteger(entry.id)).map((entry) => [String(entry.id), entry]));
  for (const item of allItems) {
    const previous = state.itemsById[item.id];
    const entry = byId.get(item.id);
    if (!entry || typeof entry.name !== 'string' || !entry.name.trim()) {
      const error = entry ? 'Roblox returned malformed catalog item details' : 'Item was absent from Roblox catalog response';
      state.itemsById[item.id] = previous
        ? { ...previous, dataState: 'stale', fetchedAt: catalog.fetchedAt, error }
        : { assetId: item.id, name: item.name || `Unconfirmed candidate ${item.id}`, catalogUrl: `${config.robloxCatalogBase}${item.id}`, thumbnailUrl: null, price: null, lowestResalePrice: null, saleState: 'unknown', isForSale: null, isLimited: null, resaleAvailable: null, offSaleDeadlineUtc: null, fetchedAt: catalog.fetchedAt, lastSuccessfulFetchAt: null, dataState: 'invalid-data', error, evidence: { sourceUrl: item.evidenceUrl || null, confirmationType: item.confirmationType || 'candidate' } };
      continue;
    }
    const { facts, changed } = normalizedCatalog(item, entry, thumbnails[item.id], catalog.fetchedAt, previous);
    addObservations(state, item, facts, changed, catalog.fetchedAt);
    state.itemsById[item.id] = facts;
    if (item.confirmationType === 'candidate' && state.candidates[item.id]) state.candidates[item.id].catalogName = facts.name;
  }
  state.catalogFetchedAt = catalog.fetchedAt;
  state.catalogError = null;
  state.catalogEndpoint = config.catalogEndpoint;
  state.thumbnailEndpoint = config.thumbnailEndpoint;
  if (thumbnailResult.status === 'rejected') state.thumbnailError = String(thumbnailResult.reason?.message || 'Thumbnail service unavailable');
  else state.thumbnailError = null;
  state.observations = state.observations.slice(-maxObservations);
  return state;
}

export async function refreshTracker({ scanSources = false, force = false } = {}) {
  let state = await readState();
  const now = Date.now();
  const lastAttempt = Date.parse(state.catalogAttemptedAt || state.catalogFetchedAt || 0);
  const lastForced = Date.parse(state.forcedRefreshAt || 0);
  const forcedRequestAllowed = force && (!Number.isFinite(lastForced) || now - lastForced >= forcedRefreshWindowMs);
  if (!scanSources && Number.isFinite(lastAttempt) && now - lastAttempt < cacheWindowMs && !forcedRequestAllowed) return state;
  const token = await acquireRefreshLock();
  if (!token) {
    await delay(350);
    return readState();
  }
  try {
    state = await readState();
    const recheckedNow = Date.now();
    const recheckedLastAttempt = Date.parse(state.catalogAttemptedAt || state.catalogFetchedAt || 0);
    const recheckedLastForced = Date.parse(state.forcedRefreshAt || 0);
    const mayForce = force && (!Number.isFinite(recheckedLastForced) || recheckedNow - recheckedLastForced >= forcedRefreshWindowMs);
    if (!scanSources && Number.isFinite(recheckedLastAttempt) && recheckedNow - recheckedLastAttempt < cacheWindowMs && !mayForce) return state;
    state.catalogAttemptedAt = nowIso();
    if (mayForce) state.forcedRefreshAt = state.catalogAttemptedAt;
    state = await doRefresh(state, { scanSources });
    await store.setJSON(stateKey, state);
    memoryCache = { at: Date.now(), state };
    return state;
  } finally {
    await releaseRefreshLock(token);
  }
}

export async function getTrackerSnapshot({ force = false } = {}) {
  if (!force && memoryCache && Date.now() - memoryCache.at < cacheWindowMs) return memoryCache.state;
  return refreshTracker({ force });
}

export function publicResponse(state) {
  const items = config.items.map((item) => ({
    ...(state.itemsById[item.id] || { assetId: item.id, name: item.name, dataState: 'unavailable', saleState: 'unknown', isForSale: null, isLimited: null, resaleAvailable: null, price: null, lowestResalePrice: null, offSaleDeadlineUtc: null }),
    assetId: item.id,
    name: state.itemsById[item.id]?.name || item.name,
    wave: item.wave || null,
    evidenceUrl: item.evidenceUrl,
    identitySourceUrl: item.identitySourceUrl,
    confirmationDate: item.confirmedAt,
    sourceDate: item.sourceDate,
    confirmationType: item.confirmationType,
    historicalFacts: item.historicalFacts || []
  }));
  const candidates = Object.values(state.candidates || {}).map((candidate) => ({
    ...candidate,
    name: state.itemsById[candidate.assetId]?.name || candidate.catalogName || null,
    catalogUrl: `${config.robloxCatalogBase}${candidate.assetId}`
  }));
  return {
    items,
    candidates,
    observations: state.observations || [],
    sourceStatus: Object.values(state.sourceStatus || {}),
    catalogFetchedAt: state.catalogFetchedAt || null,
    catalogAttemptedAt: state.catalogAttemptedAt || null,
    catalogError: state.catalogError || null,
    thumbnailError: state.thumbnailError || null,
    sourcesCheckedAt: state.sourcesCheckedAt || null,
    catalogEndpoint: config.catalogEndpoint,
    thumbnailEndpoint: config.thumbnailEndpoint,
    adminApprovalAvailable: false,
    adminApprovalNote: 'This project has no authenticated admin system, so discovered candidates remain unconfirmed.',
    coverageNote: 'Discovery checks the configured public community-wiki pages only. It is not an exhaustive or official Roblox announcement scan.'
  };
}
