// Shared date and countdown calculations. All durations are based on timestamps.
globalThis.GiftsplosionCountdown = (() => {
  const DAY = 86400000;
  const formatters = new Map();
  const pad = (value) => String(value).padStart(2, '0');

  function zonedParts(timestamp, timeZone) {
    if (!formatters.has(timeZone)) {
      formatters.set(timeZone, new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23'
      }));
    }
    const parts = {};
    for (const part of formatters.get(timeZone).formatToParts(timestamp)) {
      if (part.type !== 'literal') parts[part.type] = Number(part.value);
    }
    return parts;
  }

  function partsAsUtc(parts) {
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  }

  function localTimestamp(local, timeZone) {
    // Explicit offsets can resolve a repeated hour when daylight saving ends.
    if (/(Z|[+-]\d{2}:\d{2})$/.test(local)) {
      const timestamp = Date.parse(local);
      if (!Number.isFinite(timestamp)) throw new Error('Invalid timestamp: ' + local);
      return timestamp;
    }
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/.exec(local);
    if (!match) throw new Error('Expected a local timestamp: ' + local);
    const [, year, month, day, hour, minute, second] = match.map(Number);
    const desired = Date.UTC(year, month - 1, day, hour, minute, second);
    const normalized = new Date(desired);
    if (normalized.getUTCFullYear() !== year || normalized.getUTCMonth() !== month - 1 ||
        normalized.getUTCDate() !== day || normalized.getUTCHours() !== hour ||
        normalized.getUTCMinutes() !== minute || normalized.getUTCSeconds() !== second) {
      throw new Error('Invalid local date: ' + local);
    }
    const candidates = new Set();
    for (const sample of [desired - DAY, desired, desired + DAY]) {
      const offset = partsAsUtc(zonedParts(sample, timeZone)) - sample;
      const candidate = desired - offset;
      if (partsAsUtc(zonedParts(candidate, timeZone)) === desired) candidates.add(candidate);
    }
    if (candidates.size !== 1) {
      throw new Error('Local time is missing or ambiguous in ' + timeZone + ': ' + local);
    }
    return [...candidates][0];
  }

  function dateString(parts) {
    return parts.year + '-' + pad(parts.month) + '-' + pad(parts.day);
  }

  function dateNumber(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Invalid date: ' + date);
    const [year, month, day] = date.split('-').map(Number);
    const timestamp = Date.UTC(year, month - 1, day);
    if (new Date(timestamp).toISOString().slice(0, 10) !== date) throw new Error('Invalid date: ' + date);
    return timestamp / DAY;
  }

  function shiftDate(date, days) {
    return new Date((dateNumber(date) + days) * DAY).toISOString().slice(0, 10);
  }

  function giftState(now, schedule, timeZone) {
    if (!Number.isInteger(schedule.firstGift) || !Number.isInteger(schedule.lastGift) ||
        schedule.firstGift > schedule.lastGift) throw new Error('Invalid gift range');
    const today = dateString(zonedParts(now, timeZone));
    const todayReset = localTimestamp(today + 'T' + schedule.resetTime, timeZone);
    const resetDate = now < todayReset ? shiftDate(today, -1) : today;
    const elapsedDays = Math.max(0, dateNumber(resetDate) - dateNumber(schedule.startDate));
    const gift = Math.min(schedule.lastGift, schedule.firstGift + elapsedDays);
    if (gift >= schedule.lastGift) return { gift, remaining: 0 };
    const nextReset = localTimestamp(shiftDate(resetDate, 1) + 'T' + schedule.resetTime, timeZone);
    return { gift, remaining: Math.max(0, nextReset - now) };
  }

  function concertState(now, reference, schedule) {
    if (schedule.enabled === false) return { live: false, remaining: 0 };
    if (!Number.isFinite(schedule.waitingSeconds) || !Number.isFinite(schedule.concertSeconds) ||
        schedule.waitingSeconds <= 0 || schedule.concertSeconds <= 0) throw new Error('Invalid concert durations');
    const concertLength = schedule.concertSeconds * 1000;
    const cycleLength = (schedule.waitingSeconds + schedule.concertSeconds) * 1000;
    const elapsed = ((now - reference) % cycleLength + cycleLength) % cycleLength;
    const live = elapsed < concertLength;
    return { live, remaining: live ? 0 : cycleLength - elapsed };
  }

  function formatCountdown(milliseconds, format) {
    const total = Math.ceil(Math.max(0, milliseconds) / 1000);
    const seconds = pad(total % 60) + 's';
    const minutes = pad(Math.floor(total / 60) % 60) + 'm';
    const hours = pad(Math.floor(total / 3600) % 24) + 'h';
    const days = pad(Math.floor(total / 86400)) + 'd';
    if (format === 'days') return [days, hours, minutes, seconds].join(' ');
    if (format === 'hours') return [pad(Math.floor(total / 3600)) + 'h', minutes, seconds].join(' ');
    if (format === 'minutes') return [pad(Math.floor(total / 60)) + 'm', seconds].join(' ');
    throw new Error('Unknown countdown format: ' + format);
  }

  return { localTimestamp, giftState, concertState, formatCountdown };
})();
