import { User } from '../models/User.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import ExtraHoursFinancialRecord from '../models/Extrahoursfinancialrecord.js';

const objectId = value => /^[a-f\d]{24}$/i.test(String(value ?? ''));

export async function getMyExtraHoursPaymentHistory(req, res, next) {
  res.set('Cache-Control', 'no-store');
  try {
    const studentId = req.user?.id;
    if (!objectId(studentId)) return res.status(401).json({ message: 'Please sign in again.' });
    const student = await User.findById(studentId).select('role isActive').lean();
    if (!student || student.isActive === false) {
      return res.status(401).json({ message: 'Invalid or inactive account. Please sign in again.' });
    }
    if (!['advising-student', 'advising_student'].includes(student.role)) {
      return res.status(403).json({ message: 'Only Advising Students can view their own extra-hours payment history.' });
    }
    if (Object.keys(req.query).length) {
      return res.status(400).json({ message: 'This service shows only your own payment history and takes no query parameters.' });
    }

    const records = await ExtraHoursFinancialRecord.find({ student: studentId })
      .select('requestId courseIndex courses amountPiasters settlementOption status date')
      .sort({ date: -1, _id: -1 }).lean();
    const requestIds = [...new Set(records.map(record => record.requestId).filter(objectId))];
    // Withdrawn requests still have financial history. Missing/legacy requests must
    // not hide a recorded charge or allow a term lookup across student accounts.
    const requests = requestIds.length
      ? await ExtraHoursRequest.find({ student: studentId, _id: { $in: requestIds } }).select('term').lean()
      : [];
    const terms = new Map(requests.map(request => [String(request._id), request.term]));
    res.json({
      summary: {
        total: records.length,
        paid: records.filter(record => record.status === 'Paid').length,
        deferred: records.filter(record => record.status === 'Deferred to Next Installment').length
      },
      records: records.map(record => ({
        id: String(record._id),
        requestId: record.requestId,
        courseIndex: record.courseIndex ?? null,
        term: terms.get(record.requestId) || null,
        courses: (record.courses || []).map(course => ({ code: course.courseCode, hours: course.hours })),
        totalHours: (record.courses || []).reduce((sum, course) => sum + (Number(course.hours) || 0), 0),
        amount: record.amountPiasters / 100,
        currency: 'EGP',
        settlementOption: record.settlementOption || null,
        status: record.status,
        date: record.date || null
      }))
    });
  } catch (err) {
    next(err);
  }
}
