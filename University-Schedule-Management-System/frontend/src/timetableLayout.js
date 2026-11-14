// Sessions sharing rendered quarter-hour rows use separate columns within their day.
// A connected set keeps a consistent column width, including nested time conflicts.
export function layoutTimetableSessions(sessions) {
  const result = sessions.map(session => ({...session, lane: 0, laneCount: 1}));
  const days = new Map();
  for (const session of result) {
    if (!days.has(session.dayIndex)) days.set(session.dayIndex, []);
    days.get(session.dayIndex).push(session);
  }
  for (const day of days.values()) {
    day.sort((a, b) => a.start - b.start || b.end - a.end);
    let cluster = [];
    let clusterEnd = -Infinity;
    let laneEnds = [];
    const finishCluster = () => {
      for (const session of cluster) session.laneCount = laneEnds.length;
      cluster = [];
      laneEnds = [];
      clusterEnd = -Infinity;
    };
    for (const session of day) {
      const start = Math.floor(session.start / 15);
      const end = Math.ceil(session.end / 15);
      if (start >= clusterEnd) finishCluster();
      let lane = laneEnds.findIndex(laneEnd => laneEnd <= start);
      if (lane < 0) lane = laneEnds.length;
      session.lane = lane;
      laneEnds[lane] = end;
      cluster.push(session);
      clusterEnd = Math.max(clusterEnd, end);
    }
    finishCluster();
  }
  return result;
}
