import { OFFERING_DAYS, OFFERING_TYPES, capitalise, displayOfferingValue, plus90 } from './offeringUi.js';

export default function OfferingMeetingFields({ meeting, onChange, existing = false, allowIdentityEdit = false, attempted = false, prefix = '' }) {
  const field = (name, label, attributes = {}) => {
    const required = attributes.required !== false;
    const missing = attempted && required && String(meeting[name] ?? '').trim() === '';
    const errorId = `${prefix}${name}-required`;
    return <label className="catalogue-field"><span>{label}</span><input name={`${prefix}${name}`} value={meeting[name] ?? ''} required {...attributes} aria-invalid={missing ? 'true' : undefined} aria-describedby={missing ? errorId : undefined} onChange={event => onChange({ [name]: event.target.value })}/>{missing && <small id={errorId} className="offering-required-error">This field is required</small>}</label>;
  };
  const halls = [...new Set([meeting.room, ...Array.from({ length: 19 }, (_, i) => `H${i + 1}`)].filter(Boolean))];
  const roomMissing = attempted && String(meeting.room ?? '').trim() === '';
  const roomErrorId = `${prefix}room-required`;
  return <div className="offering-meeting-fields">
    <label className="catalogue-field"><span>Type</span><select name={`${prefix}type`} data-native-select value={meeting.type} disabled={existing && !allowIdentityEdit} onChange={event => onChange({ type: event.target.value, room: '', parentGroup: '' })}>{OFFERING_TYPES.map(type => <option key={type} value={type}>{capitalise(type)}</option>)}</select></label>
    {field('groupNumber', 'Group number', { type: 'number', min: 1, step: 1, readOnly: existing && !allowIdentityEdit })}
    {field('parentGroup', 'Lecture group', { type: 'number', min: 1, step: 1, disabled: meeting.type === 'lecture', required: !existing && meeting.type !== 'lecture', placeholder: meeting.type === 'lecture' ? 'Not applicable' : 'e.g. 1' })}
    <label className="catalogue-field"><span>Day</span><select name={`${prefix}day`} data-native-select value={meeting.day} onChange={event => onChange({ day: event.target.value })}>{OFFERING_DAYS.map(day => <option key={day}>{day}</option>)}</select></label>
    <label className="catalogue-field"><span>Start time</span><input name={`${prefix}startTime`} type="time" required value={meeting.startTime} aria-invalid={attempted && !meeting.startTime ? 'true' : undefined} aria-describedby={attempted && !meeting.startTime ? `${prefix}startTime-required` : undefined} onChange={event => onChange({ startTime: event.target.value, endTime: plus90(event.target.value) || meeting.endTime })}/>{attempted && !meeting.startTime && <small id={`${prefix}startTime-required`} className="offering-required-error">This field is required</small>}</label>
    {field('endTime', 'End time', { type: 'time' })}
    {meeting.type === 'lecture' ? <label className="catalogue-field"><span>Room</span><select name={`${prefix}room`} data-native-select required value={meeting.room} aria-invalid={roomMissing ? 'true' : undefined} aria-describedby={roomMissing ? roomErrorId : undefined} onChange={event => onChange({ room: event.target.value })}><option value="">Choose a hall</option>{halls.map(hall => <option key={hall}>{hall}</option>)}</select>{roomMissing && <small id={roomErrorId} className="offering-required-error">This field is required</small>}</label> : field('room', 'Room', { type: 'text', placeholder: 'e.g. C5.201' })}
    {field('maxCapacity', 'Maximum capacity', { type: 'number', min: 1, step: 1 })}
    <div className="offering-system-field"><span>Assigned students</span><strong>{existing ? displayOfferingValue(meeting.assignedCount) : 'Set by system'}</strong></div>
    <div className="offering-system-field"><span>Remaining capacity</span><strong>{existing ? displayOfferingValue(meeting.remainingCapacity) : 'Calculated after saving'}</strong>{existing && <small>Updated by the system after saving</small>}</div>
  </div>;
}
