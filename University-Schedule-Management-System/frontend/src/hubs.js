// Sidebar groups that open an enhanced page of their own, and the pages inside them, per role.
// Keys, ids and names are those of the sidebar groups (WorkspaceSidebar.jsx); the sidebar itself is unchanged.
export const HUBS = {
  'advising-student': {
    schedule: { title: 'Scheduling', tabs: [['31', 'My schedule'], ['119', 'Slot-Change request'], ['57', 'Scheduling preferences']], help: [['My schedule', 'View, print, download or sync your timetable. Click a slot to request a change.'], ['Slot-Change request', 'Follow or withdraw your requests.'], ['Scheduling preferences', 'Add or update your ranked preferences before the advising deadline. They are not guaranteed.']] },
    academics: { title: 'Academic records', tabs: [['54', 'Academic history'], ['55', 'My transcript'], ['accepted-graduation-plan', 'My accepted graduation plan'], ['my-exit-exam-requests', 'My exit-exam requests'], ['90', 'Extra hours']] },
    finance: { title: 'Finance', tabs: [['89', 'My wallet'], ['extra-hours-payment-history', 'Extra-hours payment history']] }
  },
  advisor: {
    'advisor-scheduling': { title: 'Scheduling', tabs: [['schedule-planner', 'Schedule builder'], ['31', 'Student schedules'], ['58', 'Scheduling preferences']] },
    'advisor-students': { title: 'Advising students', tabs: [['50', 'Advising students'], ['54', 'Academic history'], ['55', 'Transcripts']] },
    // Two groups, each with its own sections; subtabNotes shows the sections as cards with an icon.
    'advisor-requests': {
      title: 'Requests & plans',
      tabs: [['103', 'Academic requests'], ['advisee-graduation-plans', 'Graduation planning']],
      subtabs: {
        '103': [['103', 'Submit a request'], ['84', 'Extra-hours requests'], ['63', 'Slot change requests']],
        'advisee-graduation-plans': [['advisee-graduation-plans', 'Graduation plans'], ['110', 'Submitted plans']]
      },
      subtabNotes: {
        '103': ['send'],
        '84': ['clock'],
        '63': ['swap'],
        'advisee-graduation-plans': ['plan'],
        '110': ['check']
      },
      help: [['Academic requests', 'Submit requests for an advisee, track extra-hours requests, and decide slot-change requests.'], ['Graduation planning', 'Draft graduation plans per advisee, then follow the ones you submitted.']]
    }
  },
  // Every page sits in exactly one place. Pages the Coordinator shares with the Administrator (student directory, student
  // schedules, schedule activity history, financial records) look like the Administrator's; pages shared with the Advisor
  // (bachelor project, academic history, transcripts, scheduling preferences, slot-change requests, submitted plans) look
  // like the Advisor's. Financial records is a single page (see App.jsx), not a hub.
  coordinator: {
    // scope: 'student' -> every tab lists all students' data until a student is selected, then shows that student's data.
    // studentTabs are added once a student is selected. Schedule builder is always shown: without a selected student it opens on its own student list.
    // Scheduling (like the Advisor's): view any student's schedule, build advising schedules, manage normal-student templates and groups,
    // and see the processing / reopening history.
    // A student opened from the Student directory scopes every tab to that student (requirement 123: that student's history).
    'advising-students': {
      title: 'Scheduling',
      scope: 'student',
      tabs: [['31', 'Student schedules'], ['64', 'Schedule builder'], ['28', 'Schedule templates'], ['30', 'Group assignment'], ['123', 'Schedule activity history']]
    },
    // Student directory (like the Advisor's 'Advising students'): every student, then their academic records.
    'student-directory': { title: 'Student directory', tabs: [['6', 'All students'], ['54', 'Academic history'], ['55', 'Transcripts']] },
    // Same layout as the Advisor's 'Requests & plans': each tab is a group whose sections are cards.
    'requests-coord': {
      title: 'Requests & plans',
      tabs: [['academic-requests', 'Academic requests'], ['extra-hours', 'Extra hours'], ['111', 'Graduation plans']],
      subtabs: {
        'academic-requests': [['63', 'Slot change requests'], ['65', 'Course removal requests'], ['109', 'Exit-exam requests']],
        'extra-hours': [['84', 'Extra-hours requests'], ['extra-hours-request-history', 'Request history']]
      },
      subtabNotes: {
        '63': ['swap'],
        '65': ['flag'],
        '109': ['cap'],
        '84': ['clock'],
        'extra-hours-request-history': ['history']
      },
      help: [['Academic requests', 'Decide slot-change, mandatory-course removal and exit-exam requests.'], ['Extra hours', 'Approve or reject extra-hours requests and follow their decision and payment history.'], ['Graduation plans', 'Search, filter, accept or reject submitted graduation plans.']]
    },
    'advisors-coord': { title: 'Advisor management', tabs: [['advisor-memberships', 'Advisor memberships'], ['11', 'Student assignments'], ['83', 'Advisor requests']] }
  }
};

// Pages outside a group: they open enhanced straight from the sidebar.
export const STANDALONE = { 'advising-student': ['15', '33'], advisor: ['60'], coordinator: ['122', '60'] };

// Address of a page inside a given hub: its tab, or the tab whose second row holds it.
export function pageAddress(role, key, id) {
  const hub = HUBS[role]?.[key];
  id = String(id);
  if (!hub || hub.tabs.some(([tab]) => tab === id) || hub.studentTabs?.some(([tab]) => tab === id)) return hubAddress(key, id);
  const parent = Object.entries(hub.subtabs || {}).find(([, subs]) => subs.some(([s]) => s === id));
  return parent ? hubAddress(key, parent[0], id) : hubAddress(key, id);
}

// Address: hub:<key>[:<tab>[:<subtab>]][@<studentId>]. 'hub:<key>' alone is a fresh visit (sidebar click): it clears the selected student.
// The selected student is remembered per hub, so switching tabs keeps it even when a tab link carries no '@'. '@' with nothing after it clears it.
const SELECTED = {};
export const selectStudent = (key, id) => { if (id) SELECTED[key] = String(id); else delete SELECTED[key]; };

export const hubAddress = (key, id, sub, student = SELECTED[key]) => `hub:${key}${id ? `:${id}` : ''}${id && sub ? `:${sub}` : ''}${student ? `@${student}` : ''}`;

export function parseHub(active, role) {
  const [path, at] = String(active).split('@');
  const [prefix, key, id, sub] = path.split(':');
  const hub = prefix === 'hub' && HUBS[role]?.[key];
  if (!hub) return null;
  const scoped = hub.scope === 'student';
  if (scoped) { if (!id) selectStudent(key, ''); else if (at !== undefined) selectStudent(key, at); }
  const student = scoped ? SELECTED[key] || '' : '';                       // '' = all students
  const tabs = [
    ...hub.tabs.filter(([tabId]) => !hub.studentOnlyTabs?.includes(tabId) || Boolean(student)),
    ...(student ? hub.studentTabs || [] : [])
  ];
  const tab = tabs.find(([t]) => t === id) || tabs[0];
  const subtabs = hub.subtabs?.[tab[0]] || null;
  return {
    key, ...hub, tabs, id: tab[0], student, subtabs,                       // subtabs: second row of tabs when the open tab has one, else null
    sub: subtabs ? (subtabs.some(([x]) => x === sub) ? sub : subtabs[0][0]) : null // page to render is `sub` when set, otherwise `id`
  };
}

// Where a link outside the sidebar (an overview shortcut) leads: the enhanced page that holds the service, when there is one.
export function enhancedAddress(role, id) {
  id = String(id);
  if ((STANDALONE[role] || []).includes(id)) return id;
  const hubs = Object.entries(HUBS[role] || {});
  const top = hubs.find(([, hub]) => hub.tabs.some(([tab]) => tab === id));
  if (top) return hubAddress(top[0], id);
  for (const [key, hub] of hubs) {
    const parent = Object.entries(hub.subtabs || {}).find(([, subs]) => subs.some(([s]) => s === id));
    if (parent) return hubAddress(key, parent[0], id);
  }
  return id;
}