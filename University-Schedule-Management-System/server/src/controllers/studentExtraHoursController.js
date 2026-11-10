import { User } from '../models/User.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';

const advisingRoles = ['advising-student', 'advising_student'];

export async function getMyApprovedExtraHoursRequests(req, res, next) {
  try {
    const student = await User.findById(req.user.id).select('role');
    if (!student) return res.status(404).json({ message: 'Student account not found' });
    if (!advisingRoles.includes(student.role)) {
      return res.status(403).json({ message: 'Only Advising Students can view approved extra-hours requests' });
    }

    const requests = await ExtraHoursRequest.find({
      student: student._id,
      decision: 'approved'
    }).sort({ decidedAt: -1, submittedAt: -1, _id: -1 }).lean();

    res.json({
      requests: requests.map(request => {
        const cost = request.cost || {};
        const items = (cost.items || []).map(item => ({
          code: item.code,
          name: item.name || '',
          kind: item.kind || '',
          hours: Number(item.hours) || 0,
          pricePerHour: Number(item.ratePerHour) || 0,
          subtotal: Number(item.amount) || 0
        }));

        return {
          id: String(request._id),
          term: request.term || null,
          submittedAt: request.submittedAt || request.createdAt || null,
          approvedAt: request.decidedAt || null,
          response: request.decisionNote || '',
          currency: cost.currency || 'EGP',
          courses: items,
          totalCost: Number(cost.total) || items.reduce((total, item) => total + item.subtotal, 0),
          settlement: {
            option: request.settlementOption || null,
            status: request.settlementStatus || 'not-applicable'
          }
        };
      })
    });
  } catch (err) {
    next(err);
  }
}
