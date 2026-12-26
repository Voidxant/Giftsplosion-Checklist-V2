import { refreshTracker, publicResponse } from './lib/featured-tracker.mjs';

export const config = { schedule: '*/30 * * * *' };

export default async function featuredItemsScan() {
  try {
    const state = await refreshTracker({ scanSources: true, force: true });
    const snapshot = publicResponse(state);
    console.info('Featured Items scheduled scan finished', {
      sourcesCheckedAt: snapshot.sourcesCheckedAt,
      catalogFetchedAt: snapshot.catalogFetchedAt,
      confirmedItemCount: snapshot.items.length,
      candidateCount: snapshot.candidates.length,
      sourceStatus: snapshot.sourceStatus.map(({ url, lastAttempt, lastSuccess, error }) => ({ url, lastAttempt, lastSuccess, error }))
    });
  } catch (error) {
    console.error('Featured Items scheduled scan failed', error);
    throw error;
  }
}
