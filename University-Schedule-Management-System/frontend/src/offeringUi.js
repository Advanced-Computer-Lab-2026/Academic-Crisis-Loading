export const OFFERING_TERMS = ['Winter', 'Spring', 'Summer', 'Fall'];
export const OFFERING_DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
export const OFFERING_TYPES = ['lecture', 'tutorial', 'lab'];
export const OFFERING_HOURS = [['lectureHours', 'Lecture hours'], ['tutorialHours', 'Tutorial hours'], ['labHours', 'Lab hours']];
export const offeringCode = offering => offering.courseCode || offering.course?.code || '';
export const offeringName = offering => offering.courseName || offering.course?.name || '';
export const offeringLabel = offering => `${offeringCode(offering)} · ${offering.term} ${offering.academicYear}`;
export const instructorId = instructor => String(typeof instructor === 'object' ? instructor.id || instructor._id : instructor);
export const capitalise = value => String(value || '').replace(/^\w/, letter => letter.toUpperCase());
export const displayOfferingValue = value => value == null || value === '' ? 'Not provided' : String(value);
export const normalYear = year => String(year || '').trim().replace(/\s*[-/]\s*/, '/');
export const termOrder = (year, term) => Number(normalYear(year).split('/')[0]) * 4 + OFFERING_TERMS.indexOf(term);
export const emptyMeeting = () => ({ _key: crypto.randomUUID(), type: 'lecture', groupNumber: '1', parentGroup: '', day: 'Sunday', startTime: '08:30', endTime: '10:00', room: '', maxCapacity: '' });
export function plus90(time) {
  const [hours, minutes] = String(time).split(':').map(Number);
  const total = hours * 60 + minutes + 90;
  return Number.isFinite(total) && total < 1440 ? `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}` : '';
}
export function meetingBody(meeting) {
  return { type: meeting.type, groupNumber: Number(meeting.groupNumber), day: meeting.day, startTime: meeting.startTime, endTime: meeting.endTime,
    room: meeting.room.trim(), maxCapacity: Number(meeting.maxCapacity), ...(meeting.type !== 'lecture' && meeting.parentGroup !== '' && meeting.parentGroup != null ? { parentGroup: Number(meeting.parentGroup) } : {}) };
}
export function sortedMeetings(slots = []) {
  return [...slots].sort((a, b) => OFFERING_TYPES.indexOf(a.type) - OFFERING_TYPES.indexOf(b.type) || a.groupNumber - b.groupNumber || OFFERING_DAYS.indexOf(a.day) - OFFERING_DAYS.indexOf(b.day) || a.startTime.localeCompare(b.startTime));
}
