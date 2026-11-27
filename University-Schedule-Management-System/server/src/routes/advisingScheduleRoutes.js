import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import {
  createDraft,
  getDraft,
  getStudentRemovalRequests,
  listDrafts,
  getMandatoryCourses,
  selectMandatoryCourses,
  getEligibleCourses,
  addCourse,
  removeCourse,
  getCreditHours,
  saveDraft,
  getCourseSlots,
  assignSlots,
  changeSlots,
  removeSlot,
  getValidation,
  markReady,
  processSchedule,
  reopenSchedule,
  returnToDraft,
  requestOfferingPublish,
  requestMandatoryRemoval,
  withdrawOfferingPublish,
  withdrawMandatoryRemoval
} from '../controllers/advisingScheduleController.js';
// Mounted at /api/advising-schedules  (app.use('/api/advising-schedules', advisingScheduleRoutes)).
// Put your authentication middleware (the one that sets req.user) in front of this router.
// Every handler also checks that the caller is an Advisor or a Coordinator.
//
// :studentId can be a Mongo id, an XX-XXXX student id, or a GUC email (same as the other routes).
// Add ?termId=2026-2027-Fall (or ?academicYear=2026-2027&term=Fall) to pick a term;
// without it the student's latest draft is used.
const router = Router();
const base = '/students/:studentId';

// The caller is taken from the sign-in token, so an Advisor cannot act for someone else
// (and is held to their own assigned students) by changing the viewerId in the address.
router.use(protect);

router.get(`${base}/drafts`, listDrafts);
router.get(`${base}/removal-requests`, protect, getStudentRemovalRequests);

router.post(base, createDraft); //                                        req 62
router.get(base, getDraft); //                                            req 74 (continue editing)
router.post(`${base}/save`, saveDraft); //                                req 74

router.get(`${base}/mandatory-courses`, getMandatoryCourses); //          req 63
router.post(`${base}/mandatory-courses`, selectMandatoryCourses); //      req 63

router.get(`${base}/eligible-courses`, getEligibleCourses); //            req 70
router.post(`${base}/courses`, addCourse); //                             req 71
router.delete(`${base}/courses/:courseCode`, removeCourse); //            req 72
router.get(`${base}/credit-hours`, getCreditHours); //                    req 73

router.get(`${base}/courses/:courseCode/slots`, getCourseSlots); //       req 75
router.put(`${base}/courses/:courseCode/slots`, assignSlots); //          req 76
router.patch(`${base}/courses/:courseCode/slots`, changeSlots); //        req 77
router.delete(`${base}/courses/:courseCode/slots/:type`, removeSlot); //  req 78

router.get(`${base}/validation`, getValidation); //                       req 79
router.post(`${base}/ready`, markReady); //                               req 80
router.post(`${base}/process`, processSchedule); //                       req 81
router.post(`${base}/reopen`, reopenSchedule); //                         req 82
router.post(`${base}/return-to-draft`, returnToDraft); //                 Ready -> Draft (with a reason)
router.post('/students/:studentId/request-publish', requestOfferingPublish);
router.post('/students/:studentId/request-removal', requestMandatoryRemoval);
router.post(`${base}/withdraw-publish`, withdrawOfferingPublish);
router.post(`${base}/withdraw-removal`, withdrawMandatoryRemoval);
export default router;
