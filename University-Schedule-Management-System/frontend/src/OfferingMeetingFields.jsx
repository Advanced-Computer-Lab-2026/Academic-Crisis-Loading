import { OFFERING_DAYS, OFFERING_TYPES, capitalise, displayOfferingValue, plus90 } from './offeringUi.js';

export default function OfferingMeetingFields({ meeting, onChange, existing = false, prefix = '' }) {
  const field = (name, label, attributes = {}) => <label className="catalogue-field"><span>{label}</span><input name={`${prefix}${name}`} value={meeting[name] ?? ''} required {...attributes} onChange={event => onChange({ [name]: event.target.value })}/></label>;
  const halls = [...new Set([meeting.room, ...Array.from({ length: 19 }, (_, i) => `H${i + 1}`)].filter(Boolean))];
  return <div className="offering-meeting-fields">
    <label className="catalogue-field"><span>Type</span><select name={`${prefix}type`} data-native-select value={meeting.type} disabled={existing} onChange={event => onChange({ type: event.target.value, room: '', parentGroup: '' })}>{OFFERING_TYPES.map(type => <option key={type} value={type}>{capitalise(type)}</option>)}</select></label>
    {field('groupNumber', 'Group number', { type: 'number', min: 1, step: 1, readOnly: existing })}
    {field('parentGroup', 'Parent lecture group', { type: 'number', min: 1, step: 1, disabled: meeting.type === 'lecture', required: !existing && meeting.type !== 'lecture', placeholder: meeting.type === 'lecture' ? 'Not applicable' : 'e.g. 1' })}
    <label className="catalogue-field"><span>Day</span><select name={`${prefix}day`} data-native-select value={meeting.day} onChange={event => onChange({ day: event.target.value })}>{OFFERING_DAYS.map(day => <option key={day}>{day}</option>)}</select></label>
    <label className="catalogue-field"><span>Start time</span><input name={`${prefix}startTime`} type="time" required value={meeting.startTime} onChange={event => onChange({ startTime: event.target.value, endTime: plus90(event.target.value) || meeting.endTime })}/></label>
    {field('endTime', 'End time', { type: 'time' })}
    {meeting.type === 'lecture' ? <label className="catalogue-field"><span>Room</span><select name={`${prefix}room`} data-native-select required value={meeting.room} onChange={event => onChange({ room: event.target.value })}><option value="">Choose a hall</option>{halls.map(hall => <option key={hall}>{hall}</option>)}</select></label> : field('room', 'Room', { type: 'text', placeholder: 'e.g. C5.201' })}
    {field('maxCapacity', 'Maximum capacity', { type: 'number', min: 1, step: 1 })}
    <div className="offering-system-field"><span>Assigned students</span><strong>{existing ? displayOfferingValue(meeting.assignedCount) : 'Set by system'}</strong></div>
    <div className="offering-system-field"><span>Remaining capacity</span><strong>{existing ? displayOfferingValue(meeting.remainingCapacity) : 'Calculated after saving'}</strong>{existing && <small>Updated by the system after saving</small>}</div>
  </div>;
}
