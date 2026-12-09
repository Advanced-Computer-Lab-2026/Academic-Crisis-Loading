import assert from 'node:assert/strict';
import test from 'node:test';
import { autoBuild, autoBuildWithCapacityRetry, chooseEligibleCourseCodes, findGroupPlan, generateTemplateSchedule, makeApi, makeChat, makeTemplateClasses, prepareDraft } from './agent.mjs';
import { DEFAULT_MODEL, normalizeModel } from './modelConfig.mjs';

test('normalizes the retired Gemini Flash model to the current default', () => {
  assert.equal(normalizeModel('gemini-2.5-flash'), DEFAULT_MODEL);
  assert.equal(normalizeModel('models/gemini-2.5-flash'), DEFAULT_MODEL);
  assert.equal(normalizeModel('', DEFAULT_MODEL), DEFAULT_MODEL);
  assert.equal(normalizeModel('gemini-3.8-flash'), 'gemini-3.8-flash');
  assert.equal(normalizeModel(''), '');
});

const group = (groupNumber, startTime, endTime, assigned = false) => ({
  groupNumber,
  assigned,
  remainingCapacity: 5,
  meetings: [{ day: 'Monday', startTime, endTime }]
});

test('limits template activities to the selected study group', () => {
  const classes = makeTemplateClasses([{
    courseCode: 'COURSE-A',
    slots: [
      { type: 'lecture', groupNumber: 1, day: 'Monday', startTime: '09:00', endTime: '10:00' },
      { type: 'tutorial', groupNumber: 4, parentGroup: 1, day: 'Monday', startTime: '10:00', endTime: '11:00' },
      { type: 'tutorial', groupNumber: 5, parentGroup: 2, day: 'Monday', startTime: '11:00', endTime: '12:00' }
    ]
  }], '1');

  assert.deepEqual(classes.map(item => [item.course, item.type, item.options.map(option => option.groupNumber)]), [
    ['COURSE-A', 'lecture', ['1']],
    ['COURSE-A', 'tutorial', ['4']]
  ]);
});

test('includes every available template session option and recommends groups without removing alternatives', async () => {
  const offerings = [
    { courseCode: 'COURSE-A', slots: [
      { type: 'lecture', groupNumber: 1, day: 'Monday', startTime: '09:00', endTime: '10:00' },
      { type: 'tutorial', groupNumber: 4, parentGroup: 1, day: 'Monday', startTime: '10:00', endTime: '11:00' },
      { type: 'tutorial', groupNumber: 5, parentGroup: 1, day: 'Monday', startTime: '10:00', endTime: '11:00' }
    ] },
    { courseCode: 'COURSE-B', slots: [
      { type: 'lecture', groupNumber: 1, day: 'Tuesday', startTime: '09:00', endTime: '10:00' },
      { type: 'tutorial', groupNumber: 8, parentGroup: 1, day: 'Monday', startTime: '10:00', endTime: '11:00' }
    ] }
  ];
  let prompt = '';
  const result = await generateTemplateSchedule({
    offerings,
    studyGroup: '1',
    instructions: 'Prefer morning classes.',
    chat: async messages => {
      const request = JSON.parse(messages[1].content);
      prompt = request.instructions;
      return { content: JSON.stringify({
        choices: request.classes.map(item => ({
          course: item.course,
          type: item.type,
          group: item.options[0].group
        })),
        reason: 'Groups fit the preferences.'
      }) };
    }
  });

  assert.equal(prompt, 'Prefer morning classes.');
  assert.equal(result.sessions.length, 5);
  assert.deepEqual(result.sessions.filter(item => item.activityType === 'tutorial').map(item => item.groupNumber).sort(), ['4', '5', '8']);
  assert.equal(result.recommendations.length, 4);
  assert.deepEqual(result.blockers, []);
  assert.equal(result.reason, 'Groups fit the preferences.');
});

test('reports missing course groups while including all sessions available to the study group', async () => {
  const result = await generateTemplateSchedule({
    offerings: [
      { courseCode: 'COURSE-A', slots: [
        { type: 'lecture', groupNumber: 2, day: 'Monday', startTime: '09:00', endTime: '10:00' }
      ] },
      { courseCode: 'COURSE-B', slots: [
        { type: 'lecture', groupNumber: 1, day: 'Tuesday', startTime: '09:00', endTime: '10:00' },
        { type: 'tutorial', groupNumber: 4, parentGroup: 1, day: 'Wednesday', startTime: '09:00', endTime: '10:00' }
      ] }
    ],
    studyGroup: '1',
    chat: async messages => {
      const { classes } = JSON.parse(messages[1].content);
      return { content: JSON.stringify({
        choices: classes.map(item => ({ course: item.course, type: item.type, group: item.options[0].group }))
      }) };
    }
  });

  assert.deepEqual(result.sessions.map(item => [item.courseCode, item.activityType, item.groupNumber]), [
    ['COURSE-B', 'lecture', '1'],
    ['COURSE-B', 'tutorial', '4']
  ]);
  assert.match(result.missing[0], /COURSE-A: no lecture session is published for study group 1 \(available lecture groups: 2\)/);
});

test('includes available session options and reports when AI recommendations are unavailable', async () => {
  const result = await generateTemplateSchedule({
    offerings: [{ courseCode: 'COURSE-A', slots: [
      { type: 'lecture', groupNumber: 1, day: 'Monday', startTime: '09:00', endTime: '10:00' }
    ] }],
    studyGroup: '1'
  });

  assert.deepEqual(result.sessions, [{ courseCode: 'COURSE-A', activityType: 'lecture', groupNumber: '1' }]);
  assert.match(result.aiWarning, /no model key is configured/);
});

test('reports conflicts without dropping otherwise available template sessions', async () => {
  const offerings = ['COURSE-A', 'COURSE-B'].map(courseCode => ({
    courseCode,
    slots: [{ type: 'lecture', groupNumber: 1, day: 'Monday', startTime: '09:00', endTime: '10:00' }]
  }));
  const result = await generateTemplateSchedule({
    offerings,
    studyGroup: '1',
    chat: async messages => {
      const { classes } = JSON.parse(messages[1].content);
      return { content: JSON.stringify({
        choices: classes.map(item => ({ course: item.course, type: item.type, group: item.options[0].group }))
      }) };
    }
  });

  assert.equal(result.sessions.length, 2);
  assert.equal(result.blockers.length, 1);
  assert.match(result.blockers[0], /COURSE-A lecture group 1.*clashes with COURSE-B lecture group 1/);
});

test('moves an earlier course to another group to fit a later course', () => {
  const classes = [
    { course: 'COURSE-A', type: 'lecture', currentGroup: null, options: [group(1, '09:00', '10:00'), group(2, '10:00', '11:00')] },
    { course: 'COURSE-B', type: 'lecture', currentGroup: null, options: [group(1, '09:00', '10:00')] }
  ];

  const plan = findGroupPlan(classes, [], [{ course: 'COURSE-A', type: 'lecture', group: '1' }]);

  assert.deepEqual(plan, [
    { courseCode: 'COURSE-B', type: 'lecture', group: '1' },
    { courseCode: 'COURSE-A', type: 'lecture', group: '2' }
  ]);
});

test('can move an already assigned group while preserving its course assignment', () => {
  const classes = [
    { course: 'COURSE-A', type: 'lecture', currentGroup: 1, options: [group(1, '09:00', '10:00', true), group(2, '10:00', '11:00')] },
    { course: 'COURSE-B', type: 'lecture', currentGroup: null, options: [group(1, '09:00', '10:00')] }
  ];

  const plan = findGroupPlan(classes, []);

  assert.deepEqual(plan, [
    { courseCode: 'COURSE-B', type: 'lecture', group: '1' },
    { courseCode: 'COURSE-A', type: 'lecture', group: '2' }
  ]);
});

test('keeps fixed schedule meetings occupied while searching alternatives', () => {
  const classes = [
    { course: 'COURSE-A', type: 'lecture', currentGroup: null, options: [group(1, '09:00', '10:00'), group(2, '10:00', '11:00')] }
  ];
  const fixedBusy = [{ day: 'monday', start: 9 * 60, end: 10 * 60, owner: 'fixed course' }];

  const plan = findGroupPlan(classes, fixedBusy);

  assert.deepEqual(plan, [{ courseCode: 'COURSE-A', type: 'lecture', group: '2' }]);
});

test('keeps tutorial and lab groups attached to their selected lecture group', () => {
  const classes = [
    { course: 'COURSE-A', type: 'lecture', currentGroup: null, options: [group(1, '09:00', '10:00'), group(2, '11:00', '12:00')] },
    {
      course: 'COURSE-A',
      type: 'tutorial',
      currentGroup: null,
      options: [
        { ...group(4, '13:00', '14:00'), parentGroup: 2 },
        { ...group(5, '14:00', '15:00'), parentGroup: 1 }
      ]
    }
  ];

  const plan = findGroupPlan(classes, [], [
    { course: 'COURSE-A', type: 'lecture', group: '1' },
    { course: 'COURSE-A', type: 'tutorial', group: '4' }
  ]);

  assert.deepEqual(plan, [
    { courseCode: 'COURSE-A', type: 'lecture', group: '1' },
    { courseCode: 'COURSE-A', type: 'tutorial', group: '5' }
  ]);
});

test('moves a conflicting course to free the only lab group for the selected lecture', () => {
  const timed = (groupNumber, day, startTime, endTime, options = {}) => ({
    groupNumber,
    remainingCapacity: 5,
    ...options,
    meetings: [{ day, startTime, endTime }]
  });
  const classes = [
    { course: 'DMET-502', type: 'lecture', currentGroup: 3, options: [
      timed(1, 'Monday', '09:00', '10:30'),
      timed(2, 'Tuesday', '09:00', '10:30'),
      timed(3, 'Thursday', '15:00', '16:30', { assigned: true })
    ] },
    { course: 'DMET-502', type: 'tutorial', currentGroup: 5, options: [
      timed(1, 'Wednesday', '08:30', '10:00', { parentGroup: 1 }),
      timed(3, 'Tuesday', '08:30', '10:00', { parentGroup: 2 }),
      timed(5, 'Thursday', '08:30', '10:00', { parentGroup: 3, assigned: true })
    ] },
    { course: 'DMET-502', type: 'lab', currentGroup: null, options: [
      timed(1, 'Thursday', '12:15', '13:45', { parentGroup: 1 }),
      timed(2, 'Wednesday', '12:15', '13:45', { parentGroup: 1 }),
      timed(3, 'Tuesday', '12:15', '13:45', { parentGroup: 2 }),
      timed(4, 'Sunday', '14:00', '15:30', { parentGroup: 2 }),
      timed(5, 'Thursday', '10:30', '12:00', { parentGroup: 3 })
    ] },
    { course: 'CSEN-702', type: 'lecture', currentGroup: 1, options: [
      timed(1, 'Thursday', '10:30', '12:00', { assigned: true }),
      timed(2, 'Friday', '10:30', '12:00')
    ] }
  ];

  const plan = findGroupPlan(classes, []);

  assert.equal(plan.find(item => item.courseCode === 'DMET-502' && item.type === 'lab')?.group, '5');
  assert.equal(plan.find(item => item.courseCode === 'CSEN-702' && item.type === 'lecture')?.group, '2');
  assert.equal(plan.length, classes.length);
});

test('moves the DE 101 tutorial to use ELCT 301 lecture group 3 lab group 5', () => {
  const timed = (groupNumber, day, startTime, endTime, options = {}) => ({
    groupNumber,
    remainingCapacity: 5,
    ...options,
    meetings: [{ day, startTime, endTime }]
  });
  const classes = [
    { course: 'ELCT 301', type: 'lecture', currentGroup: 3, options: [
      timed(3, 'Monday', '11:45', '13:15', { assigned: true })
    ] },
    { course: 'ELCT 301', type: 'tutorial', currentGroup: 5, options: [
      timed(5, 'Monday', '10:00', '11:30', { parentGroup: 3, assigned: true })
    ] },
    { course: 'ELCT 301', type: 'lab', currentGroup: null, options: [
      timed(1, 'Tuesday', '08:30', '10:00', { parentGroup: 1 }),
      timed(2, 'Saturday', '12:15', '13:45', { parentGroup: 1 }),
      timed(3, 'Monday', '08:30', '10:00', { parentGroup: 2 }),
      timed(4, 'Sunday', '14:00', '15:30', { parentGroup: 2 }),
      timed(5, 'Sunday', '08:45', '10:15', { parentGroup: 3 })
    ] },
    { course: 'DE 101', type: 'tutorial', currentGroup: 1, options: [
      timed(1, 'Sunday', '08:30', '10:00', { assigned: true }),
      timed(2, 'Tuesday', '08:30', '10:00')
    ] }
  ];

  const plan = findGroupPlan(classes, []);

  assert.equal(plan.find(item => item.courseCode === 'ELCT 301' && item.type === 'lab')?.group, '5');
  assert.equal(plan.find(item => item.courseCode === 'DE 101' && item.type === 'tutorial')?.group, '2');
  assert.equal(plan.length, classes.length);
});

test('bounds preference optimization after finding a complete group plan', () => {
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  const formatTime = minutes => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  const classes = Array.from({ length: 14 }, (_, index) => ({
    course: `COURSE-${index}`,
    type: 'lecture',
    currentGroup: 1,
    options: Array.from({ length: 4 }, (_, optionIndex) => {
      const groupNumber = optionIndex + 1;
      const slot = index + (groupNumber - 2) * 14;
      const day = groupNumber === 1 ? 'Monday' : days[1 + Math.floor(slot / 7) % 4];
      const start = groupNumber === 1 ? 8 * 60 + 30 : 8 * 60 + 30 + (slot % 7) * 90;
      return {
        groupNumber,
        remainingCapacity: 10,
        meetings: [{ day, startTime: formatTime(start), endTime: formatTime(start + 60) }]
      };
    })
  }));
  let searchStats;

  const plan = findGroupPlan(classes, [], [], stats => { searchStats = stats; });

  assert.equal(plan.length, classes.length);
  assert.equal(searchStats.complete, true);
  assert.equal(searchStats.exhausted, false);
  assert.ok(searchStats.visited < 500000);
  assert.ok(plan.some(item => item.group === '1'));
});

test('explains that an available lab conflicts with another selected course', async () => {
  const courses = [{ courseCode: 'DMET-502' }, { courseCode: 'CSEN-702' }];
  const dmetGroups = {
    lecture: [{
      ...group(3, '15:00', '16:30', true),
      meetings: [{ day: 'Thursday', startTime: '15:00', endTime: '16:30' }]
    }],
    tutorial: [{
      ...group(5, '08:30', '10:00', true),
      parentGroup: 3,
      meetings: [{ day: 'Thursday', startTime: '08:30', endTime: '10:00' }]
    }],
    lab: [{
      ...group(5, '10:30', '12:00'),
      parentGroup: 3,
      meetings: [{ day: 'Thursday', startTime: '10:30', endTime: '12:00' }]
    }]
  };
  const slots = {
    'DMET-502': {
      requiredTypes: ['lecture', 'tutorial', 'lab'],
      assigned: { lecture: 3, tutorial: 5, lab: null },
      groups: dmetGroups
    },
    'CSEN-702': {
      requiredTypes: ['lecture'],
      assigned: { lecture: 1 },
      groups: {
        lecture: [{
          ...group(1, '10:30', '12:00', true),
          meetings: [{ day: 'Thursday', startTime: '10:30', endTime: '12:00' }]
        }]
      }
    }
  };
  const draft = { creditHours: { totalAllowedHours: 18, selectedHours: 6 }, courses };
  const api = {
    get_draft: async () => ({ draft, preferences: null }),
    add_all_mandatory_courses: async () => ({}),
    list_eligible_courses: async () => ({ courses: [] }),
    get_course_slots: async ({ courseCode }) => slots[courseCode],
    validate_draft: async () => ({
      issues: [{ severity: 'blocking', message: 'DMET-502 is missing a lab group' }]
    })
  };

  const result = await autoBuild({ api, instructions: '', chat: async () => ({}), useAI: false });
  const labBlocker = result.blockers.find(blocker => blocker.what === 'DMET-502 lab');

  assert.match(labBlocker.why, /checked all available group combinations but could not find a complete conflict-free schedule/);
  assert.match(labBlocker.why, /Available lab group 5 has seats but overlap with CSEN-702 lecture group 1/);
});

test('does not retry a rejected slot assignment with other HTTP methods or value types', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    calls += 1;
    assert.equal(options.method, 'PUT');
    assert.deepEqual(JSON.parse(options.body), { lectureGroup: 2 });
    return { ok: false, status: 409, json: async () => ({ message: 'No capacity left' }) };
  });
  const api = makeApi({ apiBase: 'http://localhost:3000', token: 'token', studentId: 'student', draftId: 'draft' });

  await assert.rejects(api.assign_slot({ courseCode: 'COURSE-A', type: 'lecture', group: '2' }), /No capacity left/);
  assert.equal(calls, 1);
});

test('selects eligible courses deterministically within the hour limit', () => {
  const pool = [
    { code: 'ELECTIVE', courseType: 'elective', recommendedSemester: 1, creditHours: 3 },
    { code: 'CORE-LATE', courseType: 'core', recommendedSemester: 3, creditHours: 4 },
    { code: 'CORE-EARLY', courseType: 'core', recommendedSemester: 1, creditHours: 3 }
  ];

  assert.deepEqual(chooseEligibleCourseCodes(pool, 3, 10), ['CORE-EARLY', 'CORE-LATE']);
});

test('prepares the requested winter term instead of reusing a different-term draft', async () => {
  const calls = [];
  const request = async (method, path, body) => {
    calls.push({ method, path, body });
    if (method === 'GET' && path.endsWith('/drafts')) {
      return { drafts: [{ id: 'spring-draft', term: 'Spring', academicYear: '2026-2027', status: 'Draft' }] };
    }
    if (method === 'GET' && path === '/api/terms') {
      return { terms: [{ id: 'winter-term', season: 'Winter', academicYear: '2026/2027' }] };
    }
    if (method === 'POST') return { draft: { id: 'winter-draft' } };
    throw new Error(`Unexpected request: ${method} ${path}`);
  };

  const result = await prepareDraft(request, 'student-1', { season: 'Winter', academicYear: '2026-2027' });

  assert.deepEqual(result, { draftId: 'winter-draft' });
  assert.deepEqual(calls.at(-1), {
    method: 'POST',
    path: '/api/advising-schedules/students/student-1',
    body: { termId: 'winter-term' }
  });
});

test('selects an existing ready schedule for the processed target', async () => {
  const calls = [];
  const request = async (method, path) => {
    calls.push({ method, path });
    return {
      drafts: [{
        id: 'ready-spring',
        phase: 'ready',
        term: 'Spring',
        academicYear: '2028/2029'
      }]
    };
  };

  const result = await prepareDraft(request, 'student-1', { season: 'Spring', academicYear: '2028-2029' }, 'processed');

  assert.deepEqual(result, { draftId: 'ready-spring', readyToProcess: true });
  assert.deepEqual(calls, [{ method: 'GET', path: '/api/advising-schedules/students/student-1/drafts' }]);
});

test('selects schedules matching the current-status filter for transitions', async () => {
  for (const [phase, sourceStatus, targetStatus, transitionFrom] of [
    ['ready', 'ready', 'draft', 'ready'],
    ['processed', 'processed', 'draft', 'processed'],
    ['processed', 'processed', 'ready', 'processed']
  ]) {
    const request = async () => ({
      drafts: [{ id: `${phase}-schedule`, phase, term: 'Spring', academicYear: '2028/2029' }]
    });

    const result = await prepareDraft(request, 'student-1', { season: 'Spring', academicYear: '2028-2029' }, targetStatus, sourceStatus);

    assert.deepEqual(result, { draftId: `${phase}-schedule`, transitionFrom });
  }
});

test('skips schedules that do not match the selected current status', async () => {
  const request = async () => ({
    drafts: [{ id: 'draft-spring', phase: 'draft', term: 'Spring', academicYear: '2028/2029' }]
  });

  const result = await prepareDraft(request, 'student-1', { season: 'Spring', academicYear: '2028-2029' }, 'draft', 'processed');

  assert.match(result.skip, /No processed schedule exists/);
});

test('local mode chooses courses without calling the AI chat function', async () => {
  const courses = [];
  const api = {
    get_draft: async () => ({
      draft: { creditHours: { totalAllowedHours: 6, selectedHours: courses.reduce((sum, course) => sum + course.creditHours, 0) }, courses: [...courses] },
      preferences: null
    }),
    add_all_mandatory_courses: async () => ({}),
    list_eligible_courses: async () => ({
      courses: [
        { code: 'CORE-1', courseType: 'core', recommendedSemester: 1, creditHours: 3 },
        { code: 'ELECTIVE-1', courseType: 'elective', recommendedSemester: 1, creditHours: 3 }
      ]
    }),
    add_course: async ({ courseCode }) => {
      const course = { courseCode, creditHours: 3 };
      courses.push(course);
      return course;
    },
    get_course_slots: async () => ({ requiredTypes: [], groups: {}, assigned: {} }),
    validate_draft: async () => ({ issues: [] })
  };
  let chatCalls = 0;
  const logs = [];

  const result = await autoBuild({
    api,
    instructions: '',
    chat: async () => { chatCalls += 1; throw new Error('AI should not be called in local mode'); },
    useAI: false,
    onLog: message => logs.push(message)
  });

  assert.equal(result.status, 'built');
  assert.equal(chatCalls, 0);
  assert.deepEqual(courses.map(course => course.courseCode), ['CORE-1', 'ELECTIVE-1']);
  assert.ok(logs.some(message => message.includes('reading the draft')));
  assert.ok(logs.some(message => message.includes('built in')));
});

test('uses the LLM for group planning while selecting bulk courses locally', async () => {
  const courses = [{ courseCode: 'COURSE-A', creditHours: 3 }];
  const assignments = [];
  const options = {
    'COURSE-A': [
      group(1, '09:00', '10:00'),
      { ...group(2, '10:00', '11:00'), meetings: [{ day: 'Tuesday', startTime: '09:00', endTime: '10:00' }] }
    ],
    'COURSE-B': [
      group(1, '09:00', '10:00'),
      { ...group(2, '10:00', '11:00'), meetings: [{ day: 'Tuesday', startTime: '09:00', endTime: '10:00' }] }
    ]
  };
  const api = {
    get_draft: async () => ({
      draft: {
        creditHours: { totalAllowedHours: 6, selectedHours: courses.reduce((sum, course) => sum + course.creditHours, 0) },
        courses: [...courses]
      },
      preferences: null
    }),
    add_all_mandatory_courses: async () => ({}),
    list_eligible_courses: async () => ({
      courses: [{ code: 'COURSE-B', courseType: 'core', recommendedSemester: 1, creditHours: 3 }]
    }),
    add_course: async ({ courseCode }) => {
      courses.push({ courseCode, creditHours: 3 });
      return {};
    },
    get_course_slots: async ({ courseCode }) => ({
      requiredTypes: ['lecture'],
      assigned: { lecture: null },
      groups: { lecture: options[courseCode] }
    }),
    assign_slot: async assignment => { assignments.push(assignment); return {}; },
    validate_draft: async () => ({ issues: [] })
  };
  let chatCalls = 0;

  const result = await autoBuild({
    api,
    instructions: '',
    chat: async messages => {
      chatCalls += 1;
      const payload = JSON.parse(messages[1].content);
      assert.equal(payload.classes.some(item => item.course === 'COURSE-B'), true);
      return { content: JSON.stringify({
        choices: [
          { course: 'COURSE-A', type: 'lecture', group: '1' },
          { course: 'COURSE-B', type: 'lecture', group: '2' }
        ],
        reason: 'Avoid the overlap.'
      }) };
    },
    useAI: true,
    useAIForCourses: false
  });

  assert.equal(result.status, 'built');
  assert.equal(chatCalls, 1);
  assert.deepEqual(assignments.map(item => [item.courseCode, item.group]).sort(), [
    ['COURSE-A', '1'],
    ['COURSE-B', '2']
  ]);
});

test('processes a valid schedule only after saving and validating it', async () => {
  const calls = [];
  const draft = {
    creditHours: { totalAllowedHours: 18, selectedHours: 3 },
    courses: [{ courseCode: 'COURSE-A' }]
  };
  const api = {
    get_draft: async () => ({ draft, preferences: null }),
    add_all_mandatory_courses: async () => ({}),
    list_eligible_courses: async () => ({ courses: [] }),
    get_course_slots: async () => ({ requiredTypes: [], groups: {}, assigned: {} }),
    validate_draft: async () => ({ issues: [] }),
    save_draft: async () => { calls.push('save'); return {}; },
    mark_ready: async () => { calls.push('ready'); },
    process_schedule: async () => { calls.push('process'); return {}; }
  };

  const result = await autoBuild({
    api,
    instructions: '',
    chat: async () => ({}),
    useAI: false,
    targetStatus: 'processed',
    saveDraft: true
  });

  assert.equal(result.status, 'processed');
  assert.deepEqual(calls, ['save', 'ready', 'process']);
});

test('assigns the conflict-free groups returned by the local planner', async () => {
  const courses = [{ courseCode: 'COURSE-A' }, { courseCode: 'COURSE-B' }];
  const slots = {
    'COURSE-A': {
      requiredTypes: ['lecture'],
      assigned: { lecture: null },
      groups: { lecture: [group(1, '09:00', '10:00'), group(2, '10:00', '11:00')] }
    },
    'COURSE-B': {
      requiredTypes: ['lecture'],
      assigned: { lecture: null },
      groups: { lecture: [group(1, '09:00', '10:00')] }
    }
  };
  const assigned = [];
  const draft = {
    creditHours: { totalAllowedHours: 18, selectedHours: 6 },
    courses
  };
  const api = {
    get_draft: async () => ({ draft, preferences: null }),
    add_all_mandatory_courses: async () => ({}),
    list_eligible_courses: async () => ({ courses: [] }),
    get_course_slots: async ({ courseCode }) => slots[courseCode],
    assign_slot: async selection => { assigned.push(selection); return {}; },
    validate_draft: async () => ({ issues: [] }),
    save_draft: async () => ({}),
    mark_ready: async () => ({})
  };

  const result = await autoBuild({ api, instructions: '', chat: async () => ({}), useAI: false, markReady: true });

  assert.equal(result.status, 'ready');
  assert.deepEqual(assigned.map(({ courseCode, group: selectedGroup }) => [courseCode, selectedGroup]).sort(), [
    ['COURSE-A', '2'],
    ['COURSE-B', '1']
  ]);
});

test('refreshes available groups and retries when a seat fills during assignment', async () => {
  const draft = { creditHours: { totalAllowedHours: 18, selectedHours: 3 }, courses: [{ courseCode: 'COURSE-A' }] };
  const assigned = [];
  const logs = [];
  let slotReads = 0;
  const api = {
    get_draft: async () => ({ draft, preferences: null }),
    add_all_mandatory_courses: async () => ({}),
    list_eligible_courses: async () => ({ courses: [] }),
    get_course_slots: async () => {
      slotReads += 1;
      return {
        requiredTypes: ['lecture'],
        assigned: { lecture: null },
        groups: { lecture: [
          { ...group(1, '09:00', '10:00'), ...(slotReads > 1 ? { full: true, remainingCapacity: 0 } : {}) },
          group(2, '10:00', '11:00')
        ] }
      };
    },
    assign_slot: async ({ group: selectedGroup }) => {
      assigned.push(selectedGroup);
      if (selectedGroup === '1') throw Error('No capacity left in COURSE-A lecture group 1');
      return {};
    },
    validate_draft: async () => ({ issues: [] }),
    save_draft: async () => ({}),
    mark_ready: async () => ({})
  };

  const result = await autoBuildWithCapacityRetry({
    api,
    instructions: '',
    chat: async () => ({}),
    useAI: false,
    markReady: true,
    onLog: message => logs.push(message)
  });

  assert.equal(result.status, 'ready');
  assert.deepEqual(assigned, ['1', '2']);
  assert.ok(logs.some(message => message.includes('refreshing availability and retrying')));
});

test('uses a configured fallback model after a transient primary-model response', async t => {
  const models = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const body = JSON.parse(options.body);
    models.push(body.model);
    if (body.model === 'primary') {
      return { ok: false, status: 503, json: async () => ({ error: { message: 'High demand' } }) };
    }
    return { ok: true, json: async () => ({ choices: [{ message: { content: 'ok' } }] }) };
  });
  const chat = makeChat({ baseUrl: 'https://example.test/v1', apiKey: 'key', model: 'primary', fallbackModel: 'fallback' });

  const result = await chat([{ role: 'user', content: 'test' }]);

  assert.equal(result.content, 'ok');
  assert.deepEqual(models, ['primary', 'fallback']);
});
