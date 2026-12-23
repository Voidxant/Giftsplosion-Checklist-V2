const test = require('node:test');
const assert = require('node:assert/strict');
require('../countdown-config.js');
require('../countdown-core.js');

const schedule = globalThis.GiftsplosionSchedule;
const clock = globalThis.GiftsplosionCountdown;
const zone = schedule.timeZone;
const timestamp = (value) => Date.parse(value);

test('Pacific targets resolve to the specified absolute times', () => {
  assert.equal(clock.localTimestamp(schedule.unwrapping[1].startsAt, zone), timestamp('2026-12-27T01:00:00Z'));
  assert.equal(clock.localTimestamp(schedule.unwrapping[2].startsAt, zone), timestamp('2026-12-31T17:00:00Z'));
  assert.equal(clock.localTimestamp('2026-07-01T00:00:00', zone), timestamp('2026-07-01T07:00:00Z'));
  assert.throws(() => clock.localTimestamp('2026-03-08T02:30:00', zone));
  assert.throws(() => clock.localTimestamp('2026-11-01T01:30:00', zone));
  assert.equal(clock.localTimestamp('2026-11-01T01:30:00-08:00', zone), timestamp('2026-11-01T09:30:00Z'));
});

test('gift advances at Pacific midnight and stops at 15', () => {
  const before = clock.giftState(timestamp('2026-12-31T07:59:59Z'), schedule.giftbox, zone);
  assert.deepEqual(before, { gift: 14, remaining: 1000 });
  assert.deepEqual(clock.giftState(timestamp('2026-12-31T08:00:00Z'), schedule.giftbox, zone), { gift: 15, remaining: 0 });
  assert.deepEqual(clock.giftState(timestamp('2027-02-01T12:00:00Z'), schedule.giftbox, zone), { gift: 15, remaining: 0 });
});

test('daily reset follows 23-hour and 25-hour Pacific days', () => {
  const spring = { ...schedule.giftbox, startDate: '2026-03-08' };
  const fall = { ...schedule.giftbox, startDate: '2026-11-01' };
  assert.deepEqual(clock.giftState(timestamp('2026-03-08T08:00:00Z'), spring, zone), { gift: 6, remaining: 23 * 3600000 });
  assert.deepEqual(clock.giftState(timestamp('2026-03-09T07:00:00Z'), spring, zone), { gift: 7, remaining: 24 * 3600000 });
  assert.deepEqual(clock.giftState(timestamp('2026-11-01T07:00:00Z'), fall, zone), { gift: 6, remaining: 25 * 3600000 });
  assert.deepEqual(clock.giftState(timestamp('2026-11-02T08:00:00Z'), fall, zone), { gift: 7, remaining: 24 * 3600000 });
});

test('concert repeats from the fixed reference, including before it', () => {
  const reference = clock.localTimestamp(schedule.concert.referenceConcertStart, zone);
  const open = { ...schedule.concert, enabled: true };
  const state = (offset) => clock.concertState(reference + offset, reference, open);
  assert.deepEqual(state(-1), { live: false, remaining: 1 });
  assert.deepEqual(state(0), { live: true, remaining: 0 });
  assert.deepEqual(state(139999), { live: true, remaining: 0 });
  assert.deepEqual(state(140000), { live: false, remaining: 3460000 });
  assert.deepEqual(state(3599999), { live: false, remaining: 1 });
  assert.deepEqual(state(3600000), { live: true, remaining: 0 });
  assert.deepEqual(state(24 * 3600000 + 140000), { live: false, remaining: 3460000 });
});

test('closed concert stays at zero and can resume its original cycle', () => {
  const reference = clock.localTimestamp(schedule.concert.referenceConcertStart, zone);
  const closed = { ...schedule.concert, enabled: false };
  const open = { ...closed, enabled: true };
  assert.deepEqual(clock.concertState(reference, reference, closed), { live: false, remaining: 0 });
  assert.deepEqual(clock.concertState(reference + 140000, reference, closed), { live: false, remaining: 0 });
  assert.deepEqual(clock.concertState(reference + 140000, reference, open), { live: false, remaining: 3460000 });
});

test('countdown formatting clamps at zero and rounds remaining fractions up', () => {
  assert.equal(clock.formatCountdown(-1000, 'days'), '00d 00h 00m 00s');
  assert.equal(clock.formatCountdown(86400000 + 3661000, 'days'), '01d 01h 01m 01s');
  assert.equal(clock.formatCountdown(25 * 3600000, 'hours'), '25h 00m 00s');
  assert.equal(clock.formatCountdown(3460000, 'minutes'), '57m 40s');
  assert.equal(clock.formatCountdown(1, 'minutes'), '00m 01s');
});

test('invalid schedules are rejected independently', () => {
  assert.throws(() => clock.giftState(Date.now(), { ...schedule.giftbox, startDate: '2026-02-30' }, zone));
  assert.throws(() => clock.concertState(Date.now(), 0, { waitingSeconds: 0, concertSeconds: 0 }));
  assert.equal(clock.formatCountdown(1000, 'days'), '00d 00h 00m 01s');
});

test('Netlify time function returns a fresh server timestamp', async () => {
  const { default: time } = await import('../netlify/functions/time.mjs');
  const before = Date.now();
  const response = time();
  const data = await response.json();
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert(data.now >= before && data.now <= Date.now());
});
