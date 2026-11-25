// Sidebar groups that open an enhanced page of their own, and the pages inside them, per role.
// Keys, ids and names are those of the sidebar groups (WorkspaceSidebar.jsx); the sidebar itself is unchanged.
export const HUBS = {
  'advising-student': {
    schedule: { title: 'Scheduling', tabs: [['31', 'My schedule'], ['119', 'Slot-Change request'], ['57', 'Scheduling preferences']], help: [['My schedule', 'View, print, download or sync your timetable. Click a slot to request a change.'], ['Slot-Change request', 'Follow or withdraw your requests.'], ['Scheduling preferences', 'Add or update your preferences before the advising deadline.']] },
    academics: { title: 'Academic records', tabs: [['54', 'Academic history'], ['55', 'My transcript'], ['accepted-graduation-plan', 'My accepted graduation plan'], ['my-exit-exam-requests', 'My exit-exam requests']] },
    finance: { title: 'Finance', tabs: [['89', 'My wallet'], ['90', 'Extra hours'], ['84', 'Extra credit-hours requests'], ['extra-hours-payment-history', 'Extra-hours payment history'], ['extra-hours-request-history', 'Extra-hours request history']] }
  },
  advisor: {
    'build-advising': { title: 'Build advising schedule', tabs: [['64', 'Build advising schedule'], ['60', 'Add bachelor project'], ['58', 'Submitted scheduling preferences'], ['61', 'Mandatory course candidates'], ['63', 'Slot change requests']] },
    'student-records': { title: 'Student records', tabs: [['54', 'Academic history'], ['55', 'Academic transcript']] },
    people: { title: 'People', tabs: [['50', 'Advising student list'], ['103', 'Advisee requests & plans'], ['13', 'Advising membership email notice'], ['66', 'Advising summary']] },
    finance: { title: 'Finance', tabs: [['84', 'Extra credit-hours requests'], ['extra-hours-request-history', 'Extra-hours request history']] }
  },
  coordinator: {
    'build-advising-coord': { title: 'Build advising schedule', tabs: [['64', 'Build advising schedule'], ['63', 'Slot change requests'], ['61', 'Mandatory courses and removal requests'], ['60', 'Add bachelor project'], ['58', 'Submitted scheduling preferences'], ['123', 'Schedule activity history']] },
    'build-normal': { title: 'Build normal student schedule', tabs: [['28', 'Schedule template'], ['30', 'Assign / reassign group'], ['31', 'Weekly schedule']] },
    'extra-credit': { title: 'Extra credit', tabs: [['84', 'Extra credit-hours requests'], ['extra-hours-request-history', 'Extra-hours request history'], ['98', 'Financial Records']] },
    'student-records': { title: 'Student records', tabs: [['54', 'Academic history'], ['55', 'Academic transcript']] },
    'exit-graduation': { title: 'Exit and graduation plan', tabs: [['111', 'Search / filter submitted graduation plans'], ['109', 'Exit-exam requests']] },
    'advisors-coord': { title: 'Advisors', tabs: [['11', 'Advisor management'], ['83', 'Advisor requests'], ['66', 'Advising summary']] }
  }
};

// Pages outside a group: they open enhanced straight from the sidebar.
export const STANDALONE = { 'advising-student': ['15', '33'], advisor: ['31', '110'], coordinator: ['122', '6'] };

export const hubAddress = (key, id) => `hub:${key}${id ? `:${id}` : ''}`;

export function parseHub(active, role) {
  const [prefix, key, id] = String(active).split(':');
  const hub = prefix === 'hub' && HUBS[role]?.[key];
  return hub ? { key, ...hub, id: hub.tabs.some(([tab]) => tab === id) ? id : hub.tabs[0][0] } : null;
}

// Where a link outside the sidebar (an overview shortcut) leads: the enhanced page that holds the service, when there is one.
export function enhancedAddress(role, id) {
  if ((STANDALONE[role] || []).includes(String(id))) return String(id);
  const entry = Object.entries(HUBS[role] || {}).find(([, hub]) => hub.tabs.some(([tab]) => tab === String(id)));
  return entry ? hubAddress(entry[0], String(id)) : String(id);
}
