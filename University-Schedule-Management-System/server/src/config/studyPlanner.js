// Rules of the Study Planner. Change them here; the planner reads them on every request.
const studyPlannerConfig = {
  // Used only when the term has no published offering slots to read the slot times from.
  // Normally the grid uses the slot times of the term's published lectures and tutorials.
  defaultSlots: [
    { start: '08:30', end: '10:00' },
    { start: '10:15', end: '11:45' },
    { start: '12:00', end: '13:30' },
    { start: '13:45', end: '15:15' },
    { start: '15:45', end: '17:15' }
  ],
  // Campus hours: the grid only shows slots inside them.
  campusHours: { start: '08:00', end: '20:00' },
  // Days students can book (Friday is the weekend).
  campusDays: ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'],
  // How far ahead a session can be booked, counting today.
  bookingWindowDays: 14,
  // Only allow bookings between the term's teachingStart and teachingEnd.
  respectTeachingDates: true,
  // Sessions a student can be in per week (Saturday to Friday), as organizer or accepted invitee.
  weeklyCapPerStudent: 4,
  // People in one session, the organizer included.
  maxParticipants: 4,
  // A group booking holds the room this long while waiting for a classmate to accept.
  holdHours: 24,
  // Rooms come from the term's published offering slots. Only rooms used for these slot types can be booked.
  bookableSlotTypes: ['lecture', 'tutorial'],
  // Rooms that can never be booked, e.g. ['H1', 'B1.LAB'].
  excludedRooms: []
};

export default studyPlannerConfig;
