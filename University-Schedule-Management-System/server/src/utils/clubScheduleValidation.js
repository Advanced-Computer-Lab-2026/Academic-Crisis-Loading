export function tracksMissingSessions(club, schedule) {
  const trackSessions = schedule?.trackSessions || [];
  if (!club.tracks?.length) {
    return trackSessions.some((entry) => !entry.track && entry.sessions?.length) ? [] : ['Club sessions'];
  }

  return club.tracks
    .filter((track) => !trackSessions.some((entry) =>
      String(entry.track || '') === String(track._id) && entry.sessions?.length
    ))
    .map((track) => track.name);
}
