import { Router } from 'express';
import {
  listClubs, availableStudents, getClub, createClub, updateClub, deleteClub, setPresident, removePresident
} from '../controllers/clubController.js';
import {
  managedClubs, saveSchedule, saveEvents, submitSchedule, withdrawSchedule,
  publishClub, unpublishClub, returnSchedule, publishTermClubs, unpublishTermClubs, clubEventsPdf
} from '../controllers/clubScheduleController.js';
import {
  listAvailableClubs, previewClub, applicationDefaults, applyToClub, myApplications,
  myClubSessions, withdrawApplication, removeMember, listApplications, downloadCv, decideApplication
} from '../controllers/clubApplicationController.js';
import { uploadCv } from '../services/clubUploads.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

const roleOf = (req) => String(req.user?.role || '').replace(/_/g, '-');
const STUDENTS = ['normal-student', 'advising-student'];

function administratorOnly(req, res, next) {
  if (roleOf(req) !== 'administrator') return res.status(403).json({ message: 'Only administrators can do this' });
  next();
}
function studentOnly(req, res, next) {
  if (!STUDENTS.includes(roleOf(req))) return res.status(403).json({ message: 'Only students can do this' });
  next();
}
// The controllers check that the student is the president of that club.
function studentOrAdministrator(req, res, next) {
  if (![...STUDENTS, 'administrator'].includes(roleOf(req))) return res.status(403).json({ message: 'Not allowed' });
  next();
}

router.use(protect);

// Fixed paths first, so they are not read as "/:id"
router.get('/available', studentOnly, listAvailableClubs);
router.get('/managed', studentOnly, managedClubs);
router.get('/application-defaults', studentOnly, applicationDefaults);
router.get('/applications/mine', studentOnly, myApplications);
router.get('/my-sessions', studentOnly, myClubSessions);
router.get('/applications/:applicationId/cv', studentOrAdministrator, downloadCv);
router.patch('/applications/:applicationId/decision', studentOrAdministrator, decideApplication);
router.delete('/applications/:applicationId/member', studentOrAdministrator, removeMember);
router.delete('/applications/:applicationId', studentOnly, withdrawApplication);
router.get('/students', administratorOnly, availableStudents);

router.patch('/term/:termId/publish', administratorOnly, publishTermClubs);
router.patch('/term/:termId/unpublish', administratorOnly, unpublishTermClubs);

// Administrator: the club catalogue and its president
router.get('/', administratorOnly, listClubs);
router.post('/', administratorOnly, createClub);
router.get('/:id', administratorOnly, getClub);
router.patch('/:id', administratorOnly, updateClub);
router.delete('/:id', administratorOnly, deleteClub);
router.put('/:id/president', administratorOnly, setPresident);
router.delete('/:id/president', administratorOnly, removePresident);

// Administrator: publish the schedule of a term
router.patch('/:id/publish', administratorOnly, publishClub);
router.patch('/:id/unpublish', administratorOnly, unpublishClub);
router.patch('/:id/return', administratorOnly, returnSchedule);

// President (or administrator): sessions per track, events, submit
router.put('/:id/schedule', studentOrAdministrator, saveSchedule);
router.put('/:id/events', studentOrAdministrator, saveEvents);
router.post('/:id/schedule/submit', studentOrAdministrator, submitSchedule);
router.post('/:id/schedule/withdraw', studentOrAdministrator, withdrawSchedule);

// Everybody: the events as a PDF (the controller allows published clubs for students)
router.get('/:id/events/pdf', studentOrAdministrator, clubEventsPdf);

// Students: preview the week, apply (multipart with the CV), see applications
router.get('/:id/preview', studentOnly, previewClub);
router.post('/:id/applications', studentOnly, uploadCv, applyToClub);
router.get('/:id/applications', studentOrAdministrator, listApplications);

export default router;
