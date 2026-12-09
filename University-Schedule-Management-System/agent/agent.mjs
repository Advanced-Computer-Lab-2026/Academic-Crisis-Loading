// Schedule agent. The AI model chooses courses and proposes slot groups; a bounded search can rearrange
// those groups to find a conflict-free combination. It only edits DRAFTS through the existing advising API.
const enc = encodeURIComponent;
const ORDER = ['lecture', 'tutorial', 'lab'];

export function makeRequest({ apiBase, token }) {
  return async (method, path, body) => {
    const res = await fetch(`${apiBase}${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = Error(data.message || data.error || `Request failed (${res.status})`); e.status = res.status; e.data = data; throw e; }
    return data;
  };
}

// Finds the student's editable draft, or starts one for the first open term (same rule as the schedule builder page).
const normalizeAcademicYear = year => String(year || '').replace('-', '/');

export async function prepareDraft(request, studentId, targetTerm = null, targetStatus = 'draft', sourceStatus = 'any') {
  const base = `/api/advising-schedules/students/${enc(studentId)}`;
  const drafts = (await request('GET', `${base}/drafts`)).drafts || [];
  const editable = drafts.filter(d => d.phase === 'draft' || (!d.phase && /draft/i.test(String(d.status))));
  if (targetTerm) {
    const sameTerm = draft => draft.term === targetTerm.season &&
      normalizeAcademicYear(draft.academicYear) === normalizeAcademicYear(targetTerm.academicYear);
    const sameTermDrafts = drafts.filter(sameTerm);
    const latest = items => items.sort((x, y) => new Date(y.updatedAt || 0) - new Date(x.updatedAt || 0))[0];
    const phaseOf = draft => draft.phase ||
      (/process/i.test(String(draft.status)) ? 'processed' : /ready/i.test(String(draft.status)) ? 'ready' : 'draft');
    const ready = sameTermDrafts.filter(draft =>
      phaseOf(draft) === 'ready'
    );
    const processed = sameTermDrafts.filter(draft =>
      phaseOf(draft) === 'processed'
    );
    if (sourceStatus !== 'any') {
      const sourceSchedules = sameTermDrafts.filter(draft => phaseOf(draft) === sourceStatus);
      if (!sourceSchedules.length) {
        return { skip: `No ${sourceStatus === 'ready' ? 'Ready for review' : sourceStatus} schedule exists for ${targetTerm.season} ${targetTerm.academicYear}.` };
      }
      const selected = latest(sourceSchedules);
      if (sourceStatus === targetStatus && sourceStatus !== 'draft') return { alreadyAtTarget: targetStatus };
      if (sourceStatus === 'ready' && targetStatus === 'processed') return { draftId: selected.id, readyToProcess: true };
      if (sourceStatus === 'ready' && targetStatus === 'draft') return { draftId: selected.id, transitionFrom: 'ready' };
      if (sourceStatus === 'processed' && targetStatus === 'draft') return { draftId: selected.id, transitionFrom: 'processed' };
      if (sourceStatus === 'processed' && targetStatus === 'ready') return { draftId: selected.id, transitionFrom: 'processed' };
      if (sourceStatus === 'draft') return { draftId: selected.id };
    }
    const matching = editable.filter(sameTerm);
    if (matching.length) {
      return { draftId: matching.sort((x, y) => new Date(y.updatedAt || 0) - new Date(x.updatedAt || 0))[0].id };
    }
    if (targetStatus === 'processed' && ready.length) return { draftId: latest(ready).id, readyToProcess: true };
    if (targetStatus === 'processed' && processed.length) return { alreadyAtTarget: 'processed' };
    if (targetStatus === 'ready' && ready.length) return { alreadyAtTarget: 'ready' };
    if (targetStatus === 'draft' && ready.length) return { draftId: latest(ready).id, transitionFrom: 'ready' };
    if (targetStatus !== 'processed' && processed.length) {
      return { draftId: latest(processed).id, transitionFrom: 'processed' };
    }
    if (sameTermDrafts.length) {
      return { skip: `${targetTerm.season} ${targetTerm.academicYear} schedule is already submitted or processed.` };
    }
    const terms = (await request('GET', '/api/terms')).terms || [];
    const term = terms.find(t => t.season === targetTerm.season &&
      normalizeAcademicYear(t.academicYear) === normalizeAcademicYear(targetTerm.academicYear));
    if (!term) return { skip: `${targetTerm.season} ${targetTerm.academicYear} is not configured in Academic Terms.` };
    try { return { draftId: (await request('POST', base, { termId: term.id || term._id })).draft.id }; }
    catch (e) { if (e.status === 409 && e.data?.draftId) return { draftId: e.data.draftId }; throw e; }
  }
  if (editable.length) return { draftId: editable.sort((x, y) => new Date(y.updatedAt || 0) - new Date(x.updatedAt || 0))[0].id };
  if (drafts.length) return { skip: 'Its schedule is already sent for review or processed, so it was left alone.' };
  const terms = (await request('GET', '/api/terms')).terms || [];
  const today = new Date();
  const term = terms.filter(t => !t.termEnd || new Date(t.termEnd) >= today).sort((x, y) => new Date(x.termStart || 0) - new Date(y.termStart || 0))[0];
  if (!term) return { skip: 'There is no open term to start a schedule in.' };
  try { return { draftId: (await request('POST', base, { termId: term.id })).draft.id }; }
  catch (e) { if (e.status === 409 && e.data?.draftId) return { draftId: e.data.draftId }; throw e; }
}

export function makeApi({ apiBase, token, studentId, draftId }) {
  async function call(method, path, body) {
    const res = await fetch(`${apiBase}/api/advising-schedules/students/${enc(studentId)}${path}${path.includes('?') ? '&' : '?'}draftId=${enc(draftId)}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const error = Error(data.message || data.error || `Request failed (${res.status})`);
      error.status = res.status;
      error.data = data;
      throw error;
    }
    return data;
  }
  const slotsPath = code => `/courses/${enc(code)}/slots`;
  return {
    get_draft: () => call('GET', ''),
    list_mandatory_courses: () => call('GET', '/mandatory-courses'),
    add_all_mandatory_courses: () => call('POST', '/mandatory-courses', { all: true }),
    list_eligible_courses: () => call('GET', '/eligible-courses'),
    add_course: i => call('POST', '/courses', { courseCode: i.courseCode }),
    remove_course: i => call('DELETE', `/courses/${enc(i.courseCode)}`),
    get_course_slots: i => call('GET', slotsPath(i.courseCode)),
    assign_slot: i => call('PUT', slotsPath(i.courseCode), { [`${i.type}Group`]: Number(i.group) }),
    remove_slot: i => call('DELETE', `${slotsPath(i.courseCode)}/${i.type}`),
    validate_draft: () => call('GET', '/validation'),
    save_draft: () => call('POST', '/save'),
    mark_ready: () => call('POST', '/ready'),
    process_schedule: () => call('POST', '/process'),
    return_to_draft: reason => call('POST', '/return-to-draft', { reason }),
    reopen: reason => call('POST', '/reopen', { reason })
  };
}

export function makeChat({ baseUrl, apiKey, model, fallbackModel = '', onLog = () => {} }) {
  const log = message => { console.log(message); onLog(message); };
  return async (messages, { json = false, timeout = 30000 } = {}) => {
    const order = [...new Set([model, fallbackModel].filter(Boolean))];
    for (let attempt = 0; attempt < order.length; attempt += 1) {
      const useModel = order[attempt];
      const last = attempt === order.length - 1;
      let res;
      try {
        res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
          body: JSON.stringify({
            model: useModel, messages,
            ...(json ? { response_format: { type: 'json_object' } } : {}),
            ...(baseUrl.includes('generativelanguage') ? { reasoning_effort: 'low' } : {})
          }),
          signal: AbortSignal.timeout(timeout)
        });
      } catch (error) {
        const failure = Error(error.name === 'TimeoutError'
          ? `The AI model (${useModel}) did not answer in time.`
          : error.message);
        failure.name = error.name;
        failure.transient = error.name === 'TimeoutError';
        if (failure.transient && !last) {
          log(`  the AI model (${useModel}) timed out, trying ${order[attempt + 1]}...`);
          continue;
        }
        if (failure.transient) failure.message += ' Check AGENT_MODEL in server/.env.';
        throw failure;
      }
      const data = await res.json().catch(() => ({}));
      const detail = (Array.isArray(data) ? data[0] : data)?.error?.message;
      if (res.ok) return data.choices?.[0]?.message || {};
      const failure = Error(detail || `The AI model request failed (${res.status}).`);
      failure.status = res.status;
      failure.transient = [429, 500, 503].includes(res.status);
      if (failure.transient && !last) {
        log(`  AI model busy (${res.status}), trying ${order[attempt + 1]}...`);
        continue;
      }
      throw failure;
    }
    throw Error('No AI model is configured. Check AGENT_MODEL in server/.env.');
  };
}

const parseJson = text => {
  const t = String(text || '').replace(/```json|```/g, '').trim();
  return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
};

const COURSES_SYSTEM = `You are an academic advising assistant. Choose which ELIGIBLE courses to add to a student's schedule draft.
Rules: use only course codes from "eligible". The total credit hours of the courses you add must not exceed maxHours minus selectedHours.
Follow the advisor instructions and, where possible, the student's submitted preferences. Prefer core courses and earlier semesters.
Reply with ONLY JSON: {"add":["CODE"],"reason":"one short sentence"}`;

const GROUPS_SYSTEM = `You are an academic advising assistant. Choose ONE group for every class listed in "classes" (a class is a course plus a type).
Hard rules: only choose from the listed options; a chosen group must not overlap in time with any period in "busy" or with any other group you choose.
Soft rules: follow the advisor instructions and the student's submitted preferences (days to keep free, early or late classes); for a tutorial or lab prefer the option whose "parent" equals the group you chose for the lecture of the same course.
Reply with ONLY JSON: {"choices":[{"course":"CODE","type":"lecture","group":"2"}],"reason":"one short sentence"}`;

const EXPLAIN_SYSTEM = `You help an academic advisor. These problems stopped a student's schedule from being completed. For each one explain in plain English why it happened and what the advisor can do to fix it (for example free a seat, open another group, change a time, or remove a course). Preserve the supplied facts: never say a group is unavailable or full if the problem says it has seats or conflicts with another class.
Reply with ONLY JSON: {"blockers":[{"what":"short title","why":"reason","fix":"what to do"}]}`;

const toMin = t => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
const meetingsOf = (g, owner = '') => (g.meetings || []).map(m => ({ day: String(m.day || '').toLowerCase(), start: toMin(m.startTime), end: toMin(m.endTime), owner }));
const overlaps = (a, b) => a.day === b.day && a.start < b.end && b.start < a.end;
const when = g => (g.meetings || []).map(m => `${String(m.day).slice(0, 3)} ${m.startTime}-${m.endTime}`);
const key = (course, type) => `${course}|${type}`;
const isFull = g => g.full || g.remainingCapacity === 0;
const isTransientModelError = error => error?.transient || [429, 500, 503].includes(error?.status) || /high demand|temporarily unavailable|overloaded|rate.?limit/i.test(error?.message || '');

export function chooseEligibleCourseCodes(pool, selectedHours, maxHours) {
  const priority = [...pool].sort((a, b) =>
    Number(a.courseType !== 'core') - Number(b.courseType !== 'core') ||
    (Number(a.recommendedSemester) || Infinity) - (Number(b.recommendedSemester) || Infinity) ||
    String(a.code).localeCompare(String(b.code))
  );
  const chosen = [];
  let hours = selectedHours;
  for (const course of priority) {
    const courseHours = Number(course.creditHours) || 0;
    if (hours + courseHours > maxHours) continue;
    chosen.push(course.code);
    hours += courseHours;
  }
  return chosen;
}

export function findGroupPlan(classes, fixedBusy, preferred = [], onSearch = () => {}, { allowAlternativeGroupOverlap = false } = {}) {
  const preference = new Map(preferred.map(choice => [key(choice.course, choice.type), choice.group]));
  const selected = [];
  let best = [];
  let bestScore = -1;
  let selectedScore = 0;
  let visited = 0;
  const maxVisited = 500000;
  const postCompleteSearchBudget = 2000;
  let firstCompleteAt = null;
  const scoreChoice = (cls, option) =>
    (preference.has(key(cls.course, cls.type)) && String(option.groupNumber) === String(preference.get(key(cls.course, cls.type))) ? 2 : 0) +
    (cls.currentGroup != null && String(option.groupNumber) === String(cls.currentGroup) ? 1 : 0);
  const maxPossibleScore = classes.reduce((total, cls) =>
    total + Math.max(0, ...cls.options.map(option => scoreChoice(cls, option))), 0);

  const parentCompatible = (cls, option) => {
    if (cls.type === 'lecture') {
      return selected.every(({ cls: child, option: childOption }) =>
        child.course !== cls.course || child.type === 'lecture' || childOption.parentGroup == null ||
        String(childOption.parentGroup) === String(option.groupNumber)
      );
    }
    if (option.parentGroup == null) return true;
    const lecture = selected.find(item => item.cls.course === cls.course && item.cls.type === 'lecture');
    return !lecture || String(option.parentGroup) === String(lecture.option.groupNumber);
  };

  function search(remaining, occupied) {
    if (visited >= maxVisited) return false;
    visited += 1;
    if (selected.length > best.length || (selected.length === best.length && selectedScore > bestScore)) {
      best = selected.map(({ cls, option }) => ({
        courseCode: cls.course,
        type: cls.type,
        group: String(option.groupNumber)
      }));
      bestScore = selectedScore;
    }
    if (!remaining.length) {
      if (selected.length !== classes.length) return false;
      firstCompleteAt ??= visited;
      return selectedScore === maxPossibleScore;
    }
    // Once a valid full plan exists, spend only a bounded search budget refining soft preferences.
    if (firstCompleteAt != null && visited - firstCompleteAt >= postCompleteSearchBudget) return true;
    const possibleCount = selected.length + remaining.length;
    if (possibleCount < best.length) return false;
    if (possibleCount === best.length) {
      const remainingScore = remaining.reduce((total, cls) =>
        total + Math.max(0, ...cls.options.map(option => scoreChoice(cls, option))), 0);
      if (selectedScore + remainingScore <= bestScore) return false;
    }

    let cls;
    let options;
    for (const candidate of remaining) {
      const available = candidate.options.filter(option =>
        parentCompatible(candidate, option) &&
        !meetingsOf(option).some(meeting => occupied.some(other =>
          overlaps(meeting, other) && !(allowAlternativeGroupOverlap &&
            candidate.type !== 'lecture' && other.type !== 'lecture' &&
            String(option.groupNumber) !== String(other.groupNumber))
        ))
      );
      if (!options || available.length < options.length) {
        cls = candidate;
        options = available;
        if (!options.length) break;
      }
    }
    const rest = remaining.filter(candidate => candidate !== cls);
    options.sort((a, b) =>
      scoreChoice(cls, b) - scoreChoice(cls, a) ||
      Number(String(a.groupNumber)) - Number(String(b.groupNumber))
    );
    for (const option of options) {
      const meetings = meetingsOf(option, `${cls.course} ${cls.type}`).map(meeting => ({
        ...meeting,
        course: cls.course,
        type: cls.type,
        groupNumber: String(option.groupNumber)
      }));
      selected.push({ cls, option });
      selectedScore += scoreChoice(cls, option);
      if (search(rest, [...occupied, ...meetings])) return true;
      selectedScore -= scoreChoice(cls, option);
      selected.pop();
    }

    search(rest, occupied);
    return false;
  }

  search(classes, fixedBusy);
  onSearch({ visited, exhausted: visited >= maxVisited, complete: best.length === classes.length });
  return best;
}

export function makeTemplateClasses(offerings, studyGroup) {
  const group = String(studyGroup || '').trim();
  if (!/^[1-9]\d*$/.test(group)) throw Error('A valid study group is required.');

  return offerings.flatMap(offering => {
    const course = String(offering.courseCode || '').trim();
    if (!course || !Array.isArray(offering.slots)) return [];
    const hasLecture = offering.slots.some(slot => slot.type === 'lecture');
    const hasLectureForGroup = offering.slots.some(slot =>
      slot.type === 'lecture' && String(slot.groupNumber) === group
    );
    if (hasLecture && !hasLectureForGroup) return [];
    const types = [...new Set(offering.slots.map(slot => String(slot.type || '')))]
      .filter(type => ORDER.includes(type))
      .sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));

    return types.map(type => {
      const groups = new Map();
      for (const slot of offering.slots) {
        if (slot.type !== type) continue;
        if (type === 'lecture' ? String(slot.groupNumber) !== group
          : slot.parentGroup != null && String(slot.parentGroup) !== group) continue;
        const groupNumber = String(slot.groupNumber || '');
        if (!groupNumber) continue;
        if (!groups.has(groupNumber)) groups.set(groupNumber, {
          groupNumber,
          parentGroup: slot.parentGroup == null ? null : String(slot.parentGroup),
          meetings: []
        });
        groups.get(groupNumber).meetings.push({
          day: String(slot.day || ''),
          startTime: String(slot.startTime || ''),
          endTime: String(slot.endTime || '')
        });
      }

      return { course, type, options: [...groups.values()] };
    });
  });
}

function findMissingTemplateSessions(offerings, studyGroup, classes) {
  const missing = [];
  const group = String(studyGroup);
  for (const offering of offerings) {
    const course = String(offering.courseCode || '').trim();
    const slots = Array.isArray(offering.slots) ? offering.slots : [];
    if (!course || !slots.length) {
      if (course) missing.push(`${course}: no published sessions are available.`);
      continue;
    }
    const lectures = slots.filter(slot => slot.type === 'lecture');
    if (lectures.length && !lectures.some(slot => String(slot.groupNumber) === group)) {
      const available = [...new Set(lectures.map(slot => String(slot.groupNumber)).filter(Boolean))].join(', ');
      missing.push(`${course}: no lecture session is published for study group ${group}${available ? ` (available lecture groups: ${available})` : ''}.`);
    }
  }
  for (const cls of classes) {
    if (!cls.options.length) {
      missing.push(`${cls.course}: no eligible ${cls.type} group is linked to study group ${group}.`);
    }
  }
  return missing;
}

function findTemplateScheduleProblems(sessions) {
  const problems = new Set();
  for (let i = 0; i < sessions.length; i += 1) {
    const a = sessions[i];
    for (let j = i + 1; j < sessions.length; j += 1) {
      const b = sessions[j];
      if (a.activityType !== 'lecture' && b.activityType !== 'lecture' &&
        String(a.groupNumber) !== String(b.groupNumber)) continue;
      for (const first of a.meetings) {
        for (const second of b.meetings) {
          if (!overlaps(
            { day: String(first.day).toLowerCase(), start: toMin(first.startTime), end: toMin(first.endTime) },
            { day: String(second.day).toLowerCase(), start: toMin(second.startTime), end: toMin(second.endTime) }
          )) continue;
          const label = (session, meeting) =>
            `${session.courseCode} ${session.activityType} group ${session.groupNumber} (${meeting.day} ${meeting.startTime}-${meeting.endTime})`;
          problems.add(`${label(a, first)} clashes with ${label(b, second)}.`);
        }
      }
    }
  }
  return [...problems];
}

export async function generateTemplateSchedule({ offerings, studyGroup, instructions = '', chat, onLog = () => {} }) {
  if (!Array.isArray(offerings) || !offerings.length) throw Error('No published course offerings are available for this cohort.');
  const classes = makeTemplateClasses(offerings, studyGroup);
  const missing = findMissingTemplateSessions(offerings, studyGroup, classes);
  const availableClasses = classes.filter(cls => cls.options.length);
  const candidateSessions = availableClasses.flatMap(cls => cls.options.map(option => ({
    courseCode: cls.course,
    activityType: cls.type,
    groupNumber: option.groupNumber,
    parentGroup: option.parentGroup,
    meetings: option.meetings
  })));
  const sessions = candidateSessions.map(({ courseCode, activityType, groupNumber }) => ({
    courseCode,
    activityType,
    groupNumber
  }));
  const blockers = findTemplateScheduleProblems(candidateSessions);
  let recommendations = [];
  let reason = '';
  let aiWarning = '';

  if (availableClasses.length && chat) {
    try {
      onLog(`Asking the AI to recommend among ${candidateSessions.length} available session options...`);
      const message = await chat([
        { role: 'system', content: GROUPS_SYSTEM },
        { role: 'user', content: JSON.stringify({
          classes: availableClasses.map(cls => ({
            course: cls.course,
            type: cls.type,
            options: cls.options.map(option => ({
              group: option.groupNumber,
              parent: option.parentGroup,
              meetings: option.meetings
            }))
          })),
          busy: [],
          instructions: String(instructions || '').trim().slice(0, 1000)
            || `Recommend one group per activity for study group ${studyGroup}. All listed session options will be included in the template.`
        }) }
      ], { json: true });

      const response = parseJson(message.content);
      if (!Array.isArray(response.choices)) throw Error('The AI did not return group recommendations.');
      const preferredByClass = new Map();
      for (const choice of response.choices) {
        const preferred = {
          course: String(choice.course || ''),
          type: String(choice.type || ''),
          group: String(choice.group || '')
        };
        const cls = availableClasses.find(item => item.course === preferred.course && item.type === preferred.type);
        if (!cls || !cls.options.some(option => option.groupNumber === preferred.group) ||
          preferredByClass.has(key(preferred.course, preferred.type))) {
          throw Error('The AI returned an invalid group recommendation.');
        }
        preferredByClass.set(key(preferred.course, preferred.type), preferred);
      }
      if (preferredByClass.size !== availableClasses.length) throw Error('The AI did not recommend a group for every available activity.');
      const plan = findGroupPlan(availableClasses, [], [...preferredByClass.values()], undefined, {
        allowAlternativeGroupOverlap: true
      });
      recommendations = plan.map(item => ({
        courseCode: item.courseCode,
        activityType: item.type,
        groupNumber: item.group
      }));
      if (plan.length !== availableClasses.length) {
        aiWarning = 'The AI could not find a conflict-free single-group recommendation for every activity. All available session options are still included.';
      } else {
        reason = String(response.reason || '');
      }
    } catch (error) {
      aiWarning = `AI recommendations were unavailable: ${error.message || 'unknown error'}. All available session options are still included.`;
      onLog(aiWarning);
    }
  } else if (availableClasses.length) {
    aiWarning = 'AI recommendations are unavailable because no model key is configured. All available session options are still included.';
  }
  if (missing.length) onLog(`${missing.length} published session option(s) are missing for study group ${studyGroup}.`);
  if (blockers.length) onLog(`${blockers.length} schedule conflict(s) need review before deciding whether to save this template.`);
  if (!missing.length && !blockers.length) onLog('All available published session options are included.');

  return {
    sessions,
    missing,
    blockers,
    recommendations,
    reason,
    aiWarning
  };
}

export async function autoBuild({ api, instructions, chat, model = '', markReady = false, targetStatus = markReady ? 'ready' : 'draft', saveDraft = false, useAI = true, useAIForCourses = useAI, onLog = () => {} }) {
  const t0 = Date.now();
  const steps = [];
  const notes = [];
  const stats = { calls: 0 };
  const log = message => { console.log(message); onLog(message); };
  const text = String(instructions || '').trim() || 'Build the best valid schedule: mandatory courses first, then core courses up to the allowed credit hours.';

  const run = async (tool, input = {}) => {
    const t = Date.now();
    try {
      const out = await api[tool](input);
      steps.push({ tool, input, ok: true });
      log(`  ${tool} ${JSON.stringify(input)} ok (${Date.now() - t}ms)`);
      return out;
    } catch (error) {
      steps.push({ tool, input, ok: false, error: error.message });
      log(`  ${tool} ${JSON.stringify(input)} FAILED: ${error.message}`);
      return null;
    }
  };
  const quiet = async (tool, input = {}) => {
    const t = Date.now();
    try { const out = await api[tool](input); steps.push({ tool, input, ok: true }); log(`  ${tool} ok (${Date.now() - t}ms)`); return out; }
    catch (error) { log(`  ${tool}: ${error.message} (${Date.now() - t}ms)`); return null; }
  };
  const ask = async (tool, system, payload) => {
    const t = Date.now();
    stats.calls += 1;
    log(`  asking the AI (${tool})...`);
    const message = await chat([{ role: 'system', content: system }, { role: 'user', content: JSON.stringify(payload) }], { json: true });
    const out = parseJson(message.content);
    steps.push({ tool, input: {}, ok: true, note: out.reason || '' });
    log(`  ${tool} (AI) ok (${Date.now() - t}ms)${out.reason ? ` - ${out.reason}` : ''}`);
    return out;
  };
  const draftNow = async () => { const t = Date.now(); const d = (await api.get_draft()).draft; log(`  get_draft (${Date.now() - t}ms)`); return d; };

  // 1. Read the draft, add the mandatory courses and list the eligible courses, all at the same time
  log('  reading the draft, adding mandatory courses, listing eligible courses...');
  const [first, , eligible] = await Promise.all([api.get_draft(), quiet('add_all_mandatory_courses'), run('list_eligible_courses')]);
  const maxHours = first.draft.creditHours?.totalAllowedHours ?? 18;
  const studentPreferences = JSON.stringify(first.preferences ?? null).slice(0, 1500);
  let draft = await draftNow();
  const selected = draft.creditHours?.selectedHours ?? 0;
  const have = new Set(draft.courses.map(c => c.courseCode));

  // 2. Choose extra courses with the AI or deterministic planner; code checks eligibility and hour limits.
  const pool = (eligible?.courses || []).filter(c => !have.has(c.code));
  if (pool.length && selected < maxHours) {
    let codes;
    if (useAIForCourses) {
      try {
        const out = await ask('ai_choose_courses', COURSES_SYSTEM, {
          instructions: text, studentPreferences, maxHours, selectedHours: selected,
          eligible: pool.map(c => ({ code: c.code, name: c.name, type: c.courseType, hours: c.creditHours, semester: c.semester }))
        });
        codes = Array.isArray(out.add) ? out.add.map(String) : [];
      } catch (error) {
        if (!isTransientModelError(error)) throw error;
        notes.push('The AI service was busy, so eligible courses were selected automatically.');
        codes = chooseEligibleCourseCodes(pool, selected, maxHours);
      }
    } else {
      notes.push('Eligible courses were selected automatically in core-course and semester order.');
      codes = chooseEligibleCourseCodes(pool, selected, maxHours);
    }
    let hours = selected;
    for (const code of codes) {
      const course = pool.find(c => c.code === code);
      if (!course) { notes.push(`The AI suggested ${code}, which is not eligible, so it was skipped.`); continue; }
      if (hours + (course.creditHours || 0) > maxHours) { notes.push(`${code} was skipped: it would pass the ${maxHours} credit-hour limit.`); continue; }
      if (await run('add_course', { courseCode: code })) hours += course.creditHours || 0;
    }
  }
  draft = await draftNow();

  // 3. Read every course's groups at once; the AI proposes a plan and bounded search resolves clashes.
  const slotsOf = Object.fromEntries(await Promise.all(draft.courses.map(async c => [c.courseCode, await api.get_course_slots({ courseCode: c.courseCode })])));
  const problems = [];
  const classes = [];
  for (const course of draft.courses) {
    const slots = slotsOf[course.courseCode];
    for (const type of ORDER.filter(t => (slots.requiredTypes || []).includes(t))) {
      const all = slots.groups?.[type] || [];
      const currentGroup = slots.assigned?.[type] ?? null;
      const options = all.filter(g => g.assigned || !isFull(g));
      if (options.length) { classes.push({ course: course.courseCode, type, currentGroup, options }); continue; }
      const why = !all.length ? 'no groups are offered' : `all ${all.length} groups are full`;
      problems.push({ what: `${course.courseCode} ${type}`, why });
    }
  }
  const movable = new Set(classes.map(c => key(c.course, c.type)));
  const baseBusy = [];
  for (const [code, slots] of Object.entries(slotsOf)) {
    for (const [type, group] of Object.entries(slots.assigned || {})) {
      if (group == null || movable.has(key(code, type))) continue;
      const assigned = slots.groups?.[type]?.find(option => option.assigned);
      if (assigned) baseBusy.push(...meetingsOf(assigned, `${code} ${type} (already chosen)`));
    }
  }
  const view = list => list.map(c => ({ course: c.course, type: c.type, currentGroup: c.currentGroup == null ? null : String(c.currentGroup), options: c.options.map(g => ({ group: String(g.groupNumber), parent: g.parentGroup ?? null, when: when(g), seats: g.remainingCapacity, selected: Boolean(g.assigned) })) }));
  const busy = list => list.map(t => ({ day: t.day, start: t.start, end: t.end, with: t.owner }));
  const explainUnassigned = (cls, selectedPlan, searchStats) => {
    const planned = new Map(selectedPlan.map(item => [key(item.courseCode, item.type), item.group]));
    const lectureGroup = planned.get(key(cls.course, 'lecture')) ?? slotsOf[cls.course]?.assigned?.lecture ?? null;
    const compatible = cls.options.filter(option =>
      cls.type === 'lecture' || option.parentGroup == null || lectureGroup == null ||
      String(option.parentGroup) === String(lectureGroup)
    );
    if (!compatible.length && cls.type !== 'lecture' && lectureGroup != null) {
      const parents = [...new Set(cls.options.map(option => option.parentGroup).filter(group => group != null))].join(', ');
      return `Groups exist, but ${cls.type} group${cls.options.length === 1 ? '' : 's'} ${cls.options.map(option => option.groupNumber).join(', ')} belong to lecture group${parents.includes(',') ? 's' : ''} ${parents}, not the selected lecture group ${lectureGroup}.`;
    }

    const occupied = [...baseBusy];
    for (const candidate of classes) {
      if (key(candidate.course, candidate.type) === key(cls.course, cls.type)) continue;
      const group = planned.get(key(candidate.course, candidate.type)) ?? candidate.currentGroup;
      const option = candidate.options.find(item => String(item.groupNumber) === String(group));
      if (option) occupied.push(...meetingsOf(option, `${candidate.course} ${candidate.type} group ${group}`));
    }
    const conflicts = compatible.map(option => ({
      group: option.groupNumber,
      with: [...new Set(meetingsOf(option).flatMap(meeting =>
        occupied.filter(other => overlaps(meeting, other)).map(other => other.owner)
      ))]
    }));
    if (conflicts.length && conflicts.every(item => item.with.length)) {
      const groups = conflicts.map(item => item.group).join(', ');
      const courses = [...new Set(conflicts.flatMap(item => item.with))].join(', ');
      if (searchStats?.exhausted) {
        return `The best plan found has available ${cls.type} group${conflicts.length === 1 ? '' : 's'} ${groups}, but they overlap with ${courses}. The planner reached its search limit before proving whether moving a conflicting class would make the schedule work.`;
      }
      return `The planner checked all available group combinations but could not find a complete conflict-free schedule. Available ${cls.type} group${conflicts.length === 1 ? '' : 's'} ${groups} ${conflicts.length === 1 ? 'has' : 'have'} seats but overlap with ${courses}. Change one of the conflicting classes to another group or remove it from this schedule.`;
    }
    if (searchStats?.exhausted) {
      return `Groups are available, but the planner reached its search limit before finding a complete conflict-free combination. Try changing a class group or run the build again.`;
    }
    return `Groups are available, but no complete conflict-free combination was found with the current lecture, tutorial, and lab selections. Try changing a conflicting class group.`;
  };

  // Check proposed choices against seats and clashes before applying the plan.
  const check = choices => {
    const taken = [...baseBusy];
    const plan = [];
    const rejected = [];
    const done = new Set();
    for (const ch of Array.isArray(choices) ? choices : []) {
      const course = ch.course ?? ch.courseCode;
      const cls = classes.find(c => key(c.course, c.type) === key(course, ch.type));
      if (!cls || done.has(key(course, ch.type))) continue;
      const option = cls.options.find(g => String(g.groupNumber) === String(ch.group));
      if (!option) { rejected.push({ course, type: ch.type, why: `group ${ch.group} is not an option` }); continue; }
      const ms = meetingsOf(option, `${course} ${ch.type}`);
      const hit = ms.map(m => taken.find(t => overlaps(m, t))).find(Boolean);
      if (hit) { rejected.push({ course, type: ch.type, why: `group ${ch.group} overlaps ${hit.owner || 'another class'}` }); continue; }
      taken.push(...ms);
      done.add(key(course, ch.type));
      plan.push({ courseCode: course, type: ch.type, group: String(option.groupNumber) });
    }
    const unassigned = classes.filter(c => !done.has(key(c.course, c.type)));
    for (const c of unassigned) if (!rejected.some(r => key(r.course, r.type) === key(c.course, c.type))) rejected.push({ course: c.course, type: c.type, why: 'no group was chosen' });
    return { plan, rejected, unassigned };
  };

  let best = { plan: [], rejected: [], unassigned: classes };
  if (classes.length) {
    if (useAI) {
      try {
        const out = await ask('ai_choose_groups', GROUPS_SYSTEM, { instructions: text, studentPreferences, busy: busy(baseBusy), classes: view(classes) });
        best = check(out.choices);
      } catch (error) {
        if (!isTransientModelError(error)) throw error;
        notes.push('The AI service was busy, so available groups were selected automatically.');
      }
    }
    let groupSearchStats;
    const searched = check(findGroupPlan(
      classes,
      baseBusy,
      best.plan.map(p => ({ course: p.courseCode, type: p.type, group: p.group })),
      stats => {
        groupSearchStats = stats;
        log(`  group search checked ${stats.visited} states${stats.exhausted ? ' (search limit reached)' : ''}; assigned ${stats.complete ? 'all' : 'some'} ${classes.length} class groups`);
      }
    ));
    if (searched.plan.length >= best.plan.length) best = searched;
    for (const c of best.unassigned) problems.push({ what: `${c.course} ${c.type}`, why: explainUnassigned(c, best.plan, groupSearchStats) });
  }
  const plan = best.plan;

  // 4. Free existing groups that need to move, then save the new plan sequentially.
  const changed = plan.filter(p => {
    const currentGroup = slotsOf[p.courseCode]?.assigned?.[p.type];
    return currentGroup == null || String(currentGroup) !== p.group;
  });
  const released = [];
  const assigned = [];
  let slotWriteFailed = false;
  for (const p of changed) {
    const currentGroup = slotsOf[p.courseCode]?.assigned?.[p.type];
    if (currentGroup != null) {
      if (!(await run('remove_slot', p))) {
        slotWriteFailed = true;
        break;
      }
      released.push({ ...p, group: String(currentGroup) });
    }
  }
  if (!slotWriteFailed) {
    for (const p of changed) {
      if (!(await run('assign_slot', p))) {
        slotWriteFailed = true;
        break;
      }
      assigned.push(p);
    }
  }
  if (slotWriteFailed) {
    for (const p of assigned.reverse()) await run('remove_slot', p);
    for (const p of released.reverse()) {
      if (!(await run('assign_slot', p))) {
        problems.push({ what: `${p.courseCode} ${p.type}`, why: 'the original group could not be restored after a slot update failed' });
      }
    }
  }

  // 5. Validate, collect everything that blocks the schedule, and let the AI explain it
  const validation = await run('validate_draft');
  for (const i of (validation?.issues || []).filter(x => x.severity === 'blocking')) problems.push({ what: 'Validation', why: i.message || i.code });
  for (const st of steps.filter(x => !x.ok && ['add_course', 'assign_slot', 'remove_slot', 'list_eligible_courses'].includes(x.tool))) problems.push({ what: `${st.tool.replace(/_/g, ' ')} ${st.input?.courseCode || ''}`.trim(), why: st.error });
  draft = await draftNow();
  if (!draft.courses.length) problems.push({ what: 'No courses', why: 'no course could be added to this schedule' });

  // Save explicitly requested batch drafts; status transitions only run after validation succeeds.
  if (saveDraft || (!problems.length && targetStatus !== 'draft')) {
    if (!await run('save_draft')) problems.push({ what: 'Save draft', why: 'the schedule could not be saved' });
  }
  if (!problems.length && targetStatus === 'ready') {
    try { await api.mark_ready(); steps.push({ tool: 'mark_ready', input: {}, ok: true }); log('  mark_ready ok'); }
    catch (error) { steps.push({ tool: 'mark_ready', input: {}, ok: false, error: error.message }); problems.push({ what: 'Ready for student review', why: error.message }); }
  }
  if (!problems.length && targetStatus === 'processed') {
    try {
      await api.mark_ready();
      steps.push({ tool: 'mark_ready', input: {}, ok: true });
      log('  mark_ready ok');
    } catch (error) {
      steps.push({ tool: 'mark_ready', input: {}, ok: false, error: error.message });
      problems.push({ what: 'Ready for student review', why: error.message });
    }
  }
  if (!problems.length && targetStatus === 'processed') {
    try {
      await api.process_schedule();
      steps.push({ tool: 'process_schedule', input: {}, ok: true });
      log('  process_schedule ok');
    } catch (error) {
      steps.push({ tool: 'process_schedule', input: {}, ok: false, error: error.message });
      const details = [
        ...(Array.isArray(error.data?.errors) ? error.data.errors : []),
        ...(Array.isArray(error.data?.issues) ? error.data.issues : [])
      ].map(item => typeof item === 'string'
        ? { what: 'Processing check', why: item }
        : { what: item.courseCode || item.what || item.code || 'Processing check', why: item.message || error.message });
      problems.push(...(details.length ? details : [{ what: 'Process schedule', why: error.message }]));
      log(`  process_schedule FAILED: ${error.message}`);
    }
  }

  let blockers = [];
  if (problems.length) {
    if (useAI) {
      try { blockers = (await ask('ai_explain_blockers', EXPLAIN_SYSTEM, { problems })).blockers || []; }
      catch (error) { log(`  AI blocker explanation unavailable: ${error.message}`); }
    }
    if (!blockers.length) blockers = problems.map(p => ({ what: p.what, why: p.why, fix: '' }));
  }
  const status = problems.length ? 'blocked' : targetStatus === 'ready' ? 'ready' : targetStatus === 'processed' ? 'processed' : 'built';
  const hoursNow = draft.creditHours?.selectedHours;
  const reasons = steps.filter(x => x.note).map(x => x.note);
  const summary = `${status === 'ready' ? 'Ready for student review' : status === 'processed' ? 'Schedule processed' : status === 'built' ? 'Schedule built as a draft' : 'Schedule blocked'}: ${draft.courses.length} course${draft.courses.length === 1 ? '' : 's'}, ${hoursNow} credit hours.${status === 'blocked' ? ` ${blockers.length} problem${blockers.length === 1 ? '' : 's'} to fix, then build again.` : ' No blocking issues.'}${reasons.length ? ` AI notes: ${reasons.join('; ')}.` : ''}`;
  log(`  ${status} in ${Date.now() - t0}ms with ${stats.calls} AI calls`);
  return { status, summary: [summary, ...notes].join('\n'), blockers, steps, finished: true, ai: { model, calls: stats.calls } };
}

export async function autoBuildWithCapacityRetry(options, maxRetries = 2) {
  let result = await autoBuild(options);
  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    const capacityConflict = result.steps.some(step =>
      step.tool === 'assign_slot' && /no capacity left/i.test(step.error || '')
    );
    if (!capacityConflict) break;
    const message = `  a group filled during assignment; refreshing availability and retrying (${attempt}/${maxRetries})...`;
    console.log(message);
    options.onLog?.(message);
    result = await autoBuild(options);
  }
  return result;
}