import { User } from '../models/User.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import ExtraHoursFinancialRecord from '../models/Extrahoursfinancialrecord.js';
import { buildExtraHoursRequestHistory } from '../utils/extraHoursRequestHistory.js';

const validId = value => /^[a-f\d]{24}$/i.test(String(value || ''));

async function access(req, res) {
  res.set('Cache-Control', 'no-store');
  if (!validId(req.user?.id)) {
    res.status(401).json({ message: 'Please sign in again.' });
    return null;
  }
  const user = await User.findById(req.user.id).select('role isActive').lean();
  if (!user || user.isActive === false) {
    res.status(401).json({ message: 'Invalid or inactive account. Please sign in again.' });
    return null;
  }
  const role = user.role?.replace(/_/g, '-');
  if (!['advising-student', 'advisor', 'coordinator'].includes(role)) {
    res.status(403).json({ message: 'Only Advising Students, Advisors and Coordinators can view extra-hours request history.' });
    return null;
  }
  if (Object.keys(req.query).length) {
    res.status(400).json({ message: 'Request history takes no query parameters.' });
    return null;
  }
  return role === 'advising-student' ? { student: req.user.id } : role === 'advisor' ? { advisor: req.user.id } : {};
}

async function histories(requests) {
  if (!requests.length) return [];
  const ids = [...new Set(requests.flatMap(request => [request.student, request.advisor, request.decidedBy, request.cancelledBy])
    .filter(Boolean).map(String))];
  const [people, records] = await Promise.all([
    User.find({ _id: { $in: ids } }).select('name fullName studentId').lean(),
    ExtraHoursFinancialRecord.find({
      requestId: { $in: requests.map(request => String(request._id)) },
      student: { $in: requests.map(request => request.student) }
    }).lean()
  ]);
  const users = new Map(people.map(user => [String(user._id), user]));
  return requests.map(request => buildExtraHoursRequestHistory(request,
    records.filter(record => record.requestId === String(request._id) && String(record.student) === String(request.student)), users));
}

export async function listExtraHoursRequestHistories(req, res, next) {
  try {
    const scope = await access(req, res);
    if (!scope) return;
    const requests = await ExtraHoursRequest.find(scope).sort({ submittedAt: -1, _id: -1 }).lean();
    const rows = await histories(requests);
    res.json({ requests: rows.map(({ history, financialRecords, ...summary }) => summary) });
  } catch (err) { next(err); }
}

export async function getExtraHoursRequestHistory(req, res, next) {
  try {
    const scope = await access(req, res);
    if (!scope) return;
    if (!validId(req.params.requestId)) return res.status(400).json({ message: 'Invalid extra-hours request ID.' });
    const request = await ExtraHoursRequest.findOne({ ...scope, _id: req.params.requestId }).lean();
    if (!request) return res.status(404).json({ message: 'Extra-hours request not found.' });
    const [history] = await histories([request]);
    res.json({ request: history });
  } catch (err) { next(err); }
}
