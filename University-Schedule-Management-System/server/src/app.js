import express from 'express';
import morgan from 'morgan';
import cors from 'cors';
import dotenv from 'dotenv';

import authRoutes from './routes/authRoutes.js';
import scheduleRoutes from './routes/scheduleRoutes.js';
import scheduleChangesRoutes from './routes/scheduleChanges.js';

dotenv.config();
import notificationRoutes from './routes/notifications.js';
import registeredCoursesRoutes from './routes/registeredCourses.js';
import scheduleSwapRoutes from './routes/scheduleSwap.js';
import weeklyScheduleRoutes from './routes/weeklySchedule.js';
import termRoutes from './routes/terms.js';
import deadlineRoutes from './routes/deadlineChecks.js';
import userRoutes from './routes/users.js';
import courseRoutes from './routes/courses.js';
import academicRoutes from './routes/academic.js';
//import authRoutes from './routes/auth.js';
import advisorRoutes from './routes/advisors.js';
import walletRoutes from './routes/wallet.js';
import transcriptRoutes from './routes/transcripts.js';
import scheduleTemplateRoutes from './routes/scheduleTemplates.js';
import scheduleDraftRoutes from './routes/scheduleDraft.js';
import studentRoutes from './routes/student.js';
import ExtrahourfFinanceroutes from './routes/Extrahoursfinance.js';
import scheduleActivityRoutes from './routes/scheduleActivity.js';
import calendarRoutes from './routes/calendar.js';
import advisingScheduleRoutes from './routes/advisingScheduleRoutes.js'
import advisingSlotChangesRoutes from './routes/advisingSlotChanges.js';
import advisingSummaryRoutes from './routes/advisingSummary.routes.js';





import offeringRoutes from './routes/offerings.js';   //admin
import instructorRoutes from './routes/instructors.js';   //admin
import coordinatorGraduationPlanRoutes from './routes/coordinatorGraduationPlans.js';
import studentGraduationPlanRoutes from './routes/studentGraduationPlans.js';
import studentExitExamRoutes from './routes/studentExitExamRequests.js';
 import coordinatorRemovalRequestRoutes from './routes/coordinatorRemovalRequests.js';
import coordinatorExtraHoursRoutes from './routes/coordinatorExtraHours.js';
import studentExtraHoursRoutes from './routes/studentExtraHours.js';
import coordinatorExitExamRequestRoutes from './routes/coordinatorExitExamRequests.js';
import pendingWorkRoutes from './routes/coordinatorPendingWorkRoutes.js';
import graduationPlansRoutes from './routes/graduationPlans.js';
import clubRoutes from './routes/clubs.js';
import advisingMeetingsRoutes from './routes/advisingMeetings.js';
import studyPlannerRoutes from './routes/studyPlanner.js';
import studyPlannerInsightsRoutes from './routes/studyPlannerInsights.js';
import advisorHoursRoutes from './routes/advisorHours.js';
import examScheduleRoutes from './routes/examSchedules.js';
const app = express();
 
app.use(morgan('dev'));
app.use(cors());
app.use(express.json());
app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api/notifications', notificationRoutes);
app.use('/api/registered-courses', registeredCoursesRoutes);
app.use('/api/schedule-swap', scheduleSwapRoutes);
app.use('/api/schedules', weeklyScheduleRoutes);
app.use('/api/schedule-activity', scheduleActivityRoutes);
app.use('/api/schedule-changes', scheduleChangesRoutes);
app.use('/api/advisor-hours', advisorHoursRoutes);


app.use('/api/schedule', scheduleRoutes);
app.use('/api/terms', termRoutes);
app.use('/api/deadline-checks', deadlineRoutes);
app.use('/api/courses', courseRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/advisors', advisorRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/transcripts', transcriptRoutes);
app.use('/api/schedule-templates', scheduleTemplateRoutes);
app.use('/api/schedule-draft', scheduleDraftRoutes);
app.use('/api/students', studentRoutes);
app.use('/api/calendar', calendarRoutes);
app.use('/api/users', userRoutes);
app.use('/api/extra-hours-finance', ExtrahourfFinanceroutes);

app.use('/api/advising-slot-changes', advisingSlotChangesRoutes);
app.use('/api/advising-summary', advisingSummaryRoutes);
app.use('/api/advising-meetings', advisingMeetingsRoutes);
app.use('/api/academic', academicRoutes);

app.use('/api/offerings', offeringRoutes);  //admin
app.use('/api/instructors', instructorRoutes);  //admin
app.use('/api/coordinator/graduation-plans', coordinatorGraduationPlanRoutes);
app.use('/api/graduation-plans', studentGraduationPlanRoutes);
app.use('/api/exit-exam-requests', studentExitExamRoutes);
app.use('/api/coordinator/mandatory-course-removal-requests', coordinatorRemovalRequestRoutes);
app.use('/api/extra-hours-requests', studentExtraHoursRoutes);
app.use('/api/coordinator/extra-hours-requests', coordinatorExtraHoursRoutes);
app.use('/api/extra-hours-requests', studentExtraHoursRoutes);
app.use('/api/coordinator/exit-exam-requests', coordinatorExitExamRequestRoutes);
app.use('/api/coordinator/pending-work', pendingWorkRoutes);

 
app.get('/api/health', (req, res) => res.json({ ok: true }));
 
app.use('/api/advising-schedules', advisingScheduleRoutes);
 app.use('/api/graduation-plans', graduationPlansRoutes);
app.use('/api/clubs', clubRoutes);
app.use('/api/study-planner', studyPlannerRoutes);
app.use('/api/study-planner-insights', studyPlannerInsightsRoutes);
app.use('/api/exam-schedules', examScheduleRoutes);

// Not found
app.use((req, res) => {
  res.status(404).json({ message: 'Not Found' });
});
 
// Error handler
app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ message: err.message || 'Server Error' });
});

export default app;