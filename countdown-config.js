// Edit these Pacific local dates when the game schedule is confirmed.
// Local timestamps use YYYY-MM-DDTHH:mm:ss in the configured time zone.
globalThis.GiftsplosionSchedule = {
  timeZone: 'America/Los_Angeles',
  unwrapping: [
    { label: 'Day 1', startsAt: null },
    { label: 'Day 2', startsAt: '2026-12-26T17:00:00' },
    { label: 'Day 3', startsAt: '2026-12-31T09:00:00' }
  ],
  giftbox: {
    // Gift 6 began at midnight Pacific on December 22, 2026.
    startDate: '2026-12-22',
    resetTime: '00:00:00',
    firstGift: 6,
    lastGift: 15,
    confirmed: true
  },
  concert: {
    // Set to true to restore the live countdown when the concert returns.
    enabled: false,
    // A concert START, repeated every waiting + concert seconds.
    // The reported 9 PM Pacific start is anchored to the previous evening.
    referenceConcertStart: '2026-12-21T21:00:00',
    waitingSeconds: 3460,
    concertSeconds: 140,
    confirmed: true
  }
};
