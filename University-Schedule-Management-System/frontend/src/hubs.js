// Sidebar groups that open an enhanced page of their own, and the pages inside them, per role.
// Keys, ids and names are those of the sidebar groups (WorkspaceSidebar.jsx); the sidebar itself is unchanged.
export const HUBS = {
  'advising-student': {
    schedule: { title: 'Scheduling', tabs: [['31', 'My schedule'], ['119', 'Slot-Change request']], help: [['My schedule', 'View, print, download or sync your timetable. Click a slot to request a change.'], ['Slot-Change request', 'Follow or withdraw your requests.']] },
    academics: { title: 'Academic records', tabs: [['54', 'Academic history'], ['55', 'My transcript'], ['accepted-graduation-plan', 'My accepted graduation plan'], ['my-exit-exam-requests', 'My exit-exam requests'], ['90', 'Extra hours']] },
    finance: { title: 'Finance', tabs: [['89', 'My wallet'], ['extra-hours-payment-history', 'Extra-hours payment history']] }
  },
  advisor: {
    'build-advising': { title: 'Build advising schedule', tabs: [['64', 'Build advising schedule'], ['60', 'Add bachelor project'], ['58', 'Submitted scheduling preferences'], ['61', 'Mandatory course candidates'], ['63', 'Slot change requests']] },
    'student-records': { title: 'Student records', tabs: [['54', 'Academic history'], ['55', 'Academic transcript']] },
    people: { title: 'People', tabs: [['50', 'Advising student list'], ['103', 'Advisee requests & plans'], ['13', 'Advising membership email notice'], ['66', 'Advising summary']] },
    finance: { title: 'Finance', tabs: [['84', 'Extra credit-hours requests'], ['extra-hours-request-history', 'Extra-hours request history']] }
  },
  // Order matters for enhancedAddress(): a service listed as a tab of two hubs opens in the first one, so 'advising-students' stays last.
  coordinator: {
    'build-normal': { title: 'Normal Student Schedules', tabs: [['28', 'Schedule template'], ['30', 'Assign / reassign group'], ['31', 'Weekly schedule']] },
    'academics-coord': { title: 'Academics', tabs: [['54', 'Academic history'], ['55', 'Academic transcript']] },
    'advisors-coord': { title: 'Advisor Management', tabs: [['11', 'Student assignments'], ['advisor-memberships', 'Advisor memberships'], ['83', 'Advisor requests']] },
    'requests-coord': { title: 'Requests', tabs: [['84', 'Extra credit-hours requests'], ['extra-hours-request-history', 'Extra-hours request history'], ['98', 'Financial Records'], ['109', 'Exit exams'], ['111', 'Graduation plans']] },
    // scope: 'student' -> every tab lists all students' data until a student is selected, then shows that student's data.
    // subtabs: a tab ('requests') whose content is a second row of tabs. studentOnlyTabs hide regular tabs until a student is selected; studentTabs are added then.
    'advising-students': {
      title: 'Advising students',
      scope: 'student',
      tabs: [['6', 'Students'], ['64', 'Build advising schedule'], ['60', 'Add bachelor project'], ['requests', 'Requests'], ['123', 'Schedule activity history']],
      studentOnlyTabs: ['64'],
      studentTabs: [['54', 'Academic history'], ['55', 'Transcript']],
      subtabs: {
        requests: [['61', 'Mandatory Course Candidates'], ['65', 'Mandatory Course Removal Request'], ['63', 'Slot changes'], ['84', 'Extra hours'], ['109', 'Exit exams'], ['111', 'Graduation plans']]
      }
    }
  }
};

// Pages outside a group: they open enhanced straight from the sidebar.
export const STANDALONE = { 'advising-student': ['15', '33'], advisor: ['31', '110'], coordinator: ['122', '6'] };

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