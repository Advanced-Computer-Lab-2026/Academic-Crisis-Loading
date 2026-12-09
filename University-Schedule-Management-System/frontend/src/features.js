const field=(key,label,where='query',type='text',extra={})=>({key,label,where,type,...extra});
const q=(key,label,extra={})=>field(key,label,'query','text',extra);
const p=(key,label,extra={})=>field(key,label,'path','text',extra);
const b=(key,label,type='text',extra={})=>field(key,label,'body',type,extra);
const action=(method,path,help,fields=[],extra={})=>({method,path,help,fields,...extra});
const feature=(id,title,actions=[],note='',status='')=>({id,title,actions,note,status});
const termRef=prefix=>[p(prefix+'Year','Academic year (e.g. 2025-2026 or 2025/2026)'),field(prefix+'Season','Season','path','select',{options:['Winter','Spring','Summer','Fall']})];
const thisYear=new Date().getFullYear();
const academicYears=Array.from({length:6},(_,i)=>`${thisYear-2+i}-${thisYear-1+i}`);
const templateFields=(where)=>[
 field('academicYear','Academic year (YYYY-YYYY)',where,'select',{options:academicYears,rawOptions:true}),
 field('term','Term',where,'select',{options:['Winter','Spring','Summer']}),
 field('major','Major',where,'select',{options:['CSEN','DMET'],rawOptions:true}),
 field('semester','Semester',where,'select',{options:Array.from({length:10},(_,i)=>String(i+1)),rawOptions:true}),
 field('studyGroup','Study group',where)
];

export const commonFeatures=[
 feature(4,'My profile',[action('GET','/api/auth/profile','Load the authenticated profile, including the fields returned for this account role.')]),
 feature(5,'Notifications',[
  action('GET','/api/notifications','List your notifications. Set unread to true to show unread items only.',[q('unread','Unread only',{type:'select',options:['','true','false']})]),
  action('PATCH','/api/notifications/:id/read','Mark one notification as read.',[p('id','Notification ID')]),
  action('PATCH','/api/notifications/read-all','Mark all your notifications as read.',[])
 ])
];

const mySchedule=feature(31,'My weekly schedule',[action('GET','/api/schedules/:studentId','View your weekly schedule for the current term.',[p('studentId','Student ID',{defaultUserId:true,hidden:true}),q('viewerId','Your viewer ID',{defaultUserId:true,hidden:true})])]);
const staffSchedule=feature(31,'Student weekly schedule',[action('GET','/api/schedules/:studentId','View a student’s weekly schedule. Enter their student ID below.',[p('studentId','Student ID'),q('viewerId','Your viewer ID',{defaultUserId:true})])]);

const scheduleActivity=feature(123,'Schedule activity history',[action('GET','/api/schedule-activity','View, search, filter and export the history of schedule processing and reopening actions.',[q('q','Search student ID, staff name or GUC email'),q('action','Action (Processed or Reopened)'),q('dateFrom','From date'),q('dateTo','To date'),q('studentId','Student ID (one student only)')])],'Review who processed or reopened advising schedules, and when.');

const students=feature(6,'Student directory, search and filters',[
 action('GET','/api/students','List, search and filter students. Combine supported filters as needed.',[
  q('q','Search ID, name, or email'),q('studentType','Student type',{type:'select',options:['','normal','advising']}),q('assignedAdvisor','Assigned advisor email'),q('major','Major'),q('currentSemester','Current semester',{type:'number'}),q('academicStanding','Academic standing'),q('workflowStatus','Workflow status'),q('blockingStep','Blocking step (use none for no blocker)'),q('accountStatus','Account status',{type:'select',options:['','active','inactive']})
 ]),
 action('GET','/api/students/:id','Open student details by student ID.',[p('id','Student ID (e.g. 61-10007)')])
]);

const financialRecords=feature(98,'Financial Records',[action('GET','/api/extra-hours-finance','List, search and filter extra-hours financial records, then export the filtered list.',[q('q','Search student ID, request ID or reference'),q('dateFrom','From date'),q('dateTo','To date'),q('settlementOption','Settlement option'),q('status','Status')])],'Review payments and deferred charges, open a record for details and export the filtered list.');

const advisorOptions=(onlyActive)=>({path:'/api/users',map:d=>(d.users||[]).filter(u=>String(u.role||'').toLowerCase()==='advisor'&&(!onlyActive||u.isAdvisingAdvisor!==false)).map(a=>({value:a.email,label:(a.fullName||a.name)?`${a.fullName||a.name} (${a.email})`:a.email}))});
const advisorManagement=feature(11,'Advisor membership',[
 action('GET','/api/advisors/lookup','Look up an existing advisor; response shows full name before adding.',[q('email','Advisor GUC email',{type:'email',required:true,optionsFrom:advisorOptions(false)})],{refreshSiblingResults:true}),
 action('POST','/api/advisors','Add an existing advisor to the advising system.',[b('email','Advisor GUC email','email',{required:true,optionsFrom:advisorOptions(false)})],{refreshSiblingResults:true,successMessage:'Advisor is successfully added to the advising system.'}),
 action('DELETE','/api/advisors','Remove an advisor from the advising system.',[b('email','Advisor email','email',{required:true,optionsFrom:advisorOptions(true)})],{viewerEmailFromUser:true,refreshSiblingResults:true,successMessage:'Advisor is successfully removed from the advising system.'})
]);

const assignment=feature(14,'Advisor assignment and reassignment',[
 action('GET','/api/advisors/students/search','Search advising students by part of name, email or student ID.',[q('q','Search text',{required:true})]),
 action('GET','/api/advisors/assignments','View the current advisor and complete assignment history.',[q('studentEmail','Advising student email',{type:'email',required:true})]),
 action('POST','/api/advisors/assignments','Assign an advisor. Use exactly one of advisorName or advisorEmail.',[b('studentEmail','Advising student email','email'),b('advisorName','Advisor full name'),b('advisorEmail','Advisor GUC email','email')]),
 action('PATCH','/api/advisors/assignments','Reassign an advisor while preserving history. Use exactly one of advisorName or advisorEmail.',[b('studentEmail','Advising student email','email'),b('advisorName','Advisor full name'),b('advisorEmail','Advisor GUC email','email')])
]);

const academicHistory=feature(54,'Academic history',[],'View completed, current and remaining courses, along with the student’s advising and academic summary.');
const transcript=feature(55,'Transcript by academic year',[
 action('GET','/api/transcripts/years','Find transcript years using the student’s university ID.',[q('studentId','Student ID',{type:'text',required:true})]),
 action('GET','/api/transcripts','View Winter, Spring, Summer and makeup results for one academic year.',[q('studentId','Student ID',{required:true}),q('academicYear','Academic year, e.g. 2025-2026',{required:true})])
]);
const preferenceView=feature(58,'Submitted scheduling preferences',[action('GET','/api/academic/students/:id/preferences','View the latest submitted preferences and priority order.',[p('id','Student ID (e.g. 61-10007)')])]);
const mandatory=feature(61,'Mandatory course candidates',[action('GET','/api/academic/students/:id/mandatory-courses','View failed and unattended courses flagged as mandatory candidates.',[p('id','Student ID (e.g. 61-10007)')])]);
const scheduleDraftPreferences=feature(62,'View preferences while drafting schedule',[action('GET','/api/schedule-draft/student-preferences/:studentId','View an advising student submitted scheduling preferences while creating or updating their draft schedule.',[p('studentId','Student ID (e.g. 61-10007)')])]);

// NOTE: ids 64 (scheduleBuilder) and 66 (advisingSummary) are placeholders to avoid clashing with 63 / 65. Replace with the real requirement numbers (and match App.jsx).
const scheduleBuilder=feature(64,'Build advising schedule',[],'Create a draft schedule for an advising student, choose courses and slots, validate it, then mark it ready, process it or reopen it.');

// Add the bachelor project to an eligible student's schedule (Winter or Spring).
const bachelorProject=feature(60,'Add bachelor project',[
 action('POST','/api/schedule-draft/:studentId/bachelor-project','Add the bachelor project to an eligible advising student’s schedule and choose Winter or Spring.',[
  p('studentId','Student ID (e.g. 61-10007)'),
  b('season','Term','select',{options:['Winter','Spring']})
 ],{successMessage:'Bachelor project added to the student’s schedule.'})
],'A bachelor student may take up to four other courses with the project: at most two core and two humanities.');

// Advising summary: advising reason, credit-hour allowance, schedule status and bachelor-project eligibility.
const advisingSummary=feature(66,'Advising summary',[],'View each advising student’s advising reason, credit-hour allowance, schedule status and bachelor-project eligibility.');
const graduationPlans=feature(110,'Submitted graduation plans',[],'View submitted graduation plans and their statuses.');
// Advising student individual activity-slot change requests.
const advisingSlotChanges=feature(63,'Advising Slot Change Requests',[
 action('GET','/api/advising-slot-changes','View, search and filter advising student slot-change requests.',[
  q('search','Search student ID, student name or course code'),
  q('status','Request status',{type:'select',options:['','pending','approved','rejected']}),
  q('course','Course code'),
  q('advisorId','Advisor ID'),
  q('fromDate','Submitted from'),
  q('toDate','Submitted to')
 ]),
 action('GET','/api/advising-slot-changes/:requestId','View request details, current slot, replacement alternatives, remaining capacity and timetable clashes.',[
  p('requestId','Request ID')
 ]),
 action('PATCH','/api/advising-slot-changes/:requestId/decision','Approve or reject a request. Approval must specify the exact replacement group.',[
  p('requestId','Request ID'),
  b('decision','Decision','select',{options:['approve','reject']}),
  b('replacementGroupNumber','Replacement group number','number'),
  b('responseNote','Optional response note')
 ])
],'Review individual lecture, tutorial and lab group change requests submitted by advising students. Advisors see requests from their assigned students; Coordinators can see all requests.');

export const dashboards={
 'normal-student':[
  ...commonFeatures,mySchedule,
  feature(33,'Registered course schedule details',[action('GET','/api/registered-courses/:courseId','View assigned lecture, tutorial and lab details for one of your registered courses.',[p('courseId','Course code (e.g. CSEN 102)')])]),
  feature(34,'Schedule swap',[action('GET','/api/schedule-swap/my-schedule','Request a whole-schedule swap, complete an open request, and follow your requests in one place.')]),
  feature(49,'Print or save processed schedule',[action('GET','/api/schedule/processed','Load your schedule. If it is available, choose Print or save to print it or save a PDF.')],'You can print or save your schedule after it has been finalized.','partial'),
  feature('clubs','Clubs & activities',[],'See the clubs offered this term and which ones fit your schedule, then join.'),
  feature('study-planner','Study Planner',[],'Find a time you and your classmates are all free, and a room that is free then. Book it without clashes.')
],
 'advising-student':[
  feature(119,'Slot-Change request',[],'Submit a request for an assigned slot and track its status and Advisor or Coordinator response.'),
  ...commonFeatures,
  feature(15,'Assigned advisor',[],'View the advisor assigned to your account, or see whether you currently have no assignment.'),
  feature('advising-meetings','Advising meeting',[],'Request an online meeting with your advisor and choose a day and time.'),
  feature('accepted-graduation-plan','My accepted graduation plan',[],'View your graduation plan after Coordinator acceptance.'),
  feature('my-exit-exam-requests','My exit-exam requests',[],'View the status and Coordinator response for requests submitted for you.'),
  mySchedule,
  feature(33,'Registered course schedule details',[action('GET','/api/registered-courses/:courseId','View assigned lecture, tutorial and lab details for one of your registered courses.',[p('courseId','Course code (e.g. CSEN 102)')])]),
  feature(49,'Print or save processed schedule',[action('GET','/api/schedule/processed','Load your schedule. If it is available, choose Print or save to print it or save a PDF.')],'You can print or save your schedule after it has been finalized.','partial'),
  academicHistory,feature(55,'My transcript',transcript.actions,'View your transcript and choose another academic year if needed.'),
  feature(56,'Print or save my transcript',[action('GET','/api/transcripts','Load your transcript and print or save it from the results.',[q('studentId','Student ID',{required:true}),q('academicYear','Academic year',{required:true})])],'Your own transcript is loaded automatically. You can print or save it as a PDF.','partial'),
  feature(57,'Scheduling preferences',[],'Submit or update your ranked scheduling preferences before the advising deadline.'),
 feature(89,'My wallet',[action('GET','/api/wallet','View your wallet balance and transaction history. This service is read-only.',[q('studentEmail','Your student GUC email',{type:'email',defaultUserEmail:true})])]),
   feature(90,'Extra hours',[action('GET','/api/extra-hours-requests/me','View Coordinator-approved extra-hours requests with course hours, hourly prices, subtotals and total cost.')]),
   feature('extra-hours-payment-history','Extra-hours payment history',[],'View your extra-hours payments and deferred charges, including each record’s settlement option and status.'),
   feature('clubs','Clubs & activities',[],'See the clubs offered this term and which ones fit your schedule, then join.'),
   feature('study-planner','Study Planner',[],'Find a time you and your classmates are all free, and a room that is free then. Book it without clashes.')
 ],
 advisor:[
  feature('extra-hours-request-history','Extra-hours request history',[],'View Coordinator decisions and payment status history for your requests.'),
  commonFeatures[0],
  feature(103,'Advisee requests',[],'Select an assigned student to submit course requests.'),
  feature('advisee-graduation-plans','Advisee graduation plans',[],'Select an assigned student to create or manage a graduation plan.'),
  feature('advising-meetings','Advising meetings',[],'Accept, reject or reschedule online meeting requests from your advisees.'),
  ...commonFeatures.slice(1),
  staffSchedule,
  feature(50,'Advising student list',[action('GET','/api/advisors/students','List advising students with status and assigned advisor.',[q('search','Search name, email or student ID'),q('advisor','Advisor name or me'),q('major','Major'),q('reason','Advising reason'),q('scheduleStatus','Schedule status'),q('requestType','Pending request type')])]),
  feature(51,'Search advising students',[action('GET','/api/advisors/students','Search by student ID, full name or GUC email.',[q('search','Search text')])]),
  feature(52,'Filter advising students',[action('GET','/api/advisors/students','Combine advisor, major, advising reason, schedule status and pending-request filters.',[q('advisor','Advisor name or me'),q('major','Major'),q('reason','Advising reason'),q('scheduleStatus','Schedule status'),q('requestType','Pending request type')])]),
  feature(53,'Advising student details',[action('GET','/api/advisors/students/:id','Select a displayed advising student to view permitted academic and advising details.',[p('id','Student ID (e.g. 61-10007)')])]),
  academicHistory,transcript,
  feature(56,'Print or save displayed transcript',[action('GET','/api/transcripts','Load the transcript, then print or save it from the results.',[q('studentId','Student ID',{required:true}),q('academicYear','Academic year',{required:true})])],'You can print or save the displayed transcript as a PDF. Combined transcript by academic year is also available from the filter.','partial'),
  preferenceView,mandatory,
  scheduleDraftPreferences,scheduleBuilder,feature('schedule-planner','Schedule builder',[],'Plan an advising student’s schedule step by step: courses, slots, then review and publish.'),bachelorProject,advisingSlotChanges,advisingSummary,graduationPlans,
    feature(84,'Extra credit-hours requests',[],'View and manage extra credit-hours requests.'),

 ],
 coordinator:[
  feature('coordinator-advising-meetings','Advising meeting',[],'Review each advising student’s meeting requests, decisions and details.'),
  feature('extra-hours-request-history','Extra-hours request history',[],'View Coordinator decisions and payment status history for all extra-hours requests.'),
  ...commonFeatures,financialRecords,students,scheduleActivity,advisorManagement,assignment,
  feature(103,'Submitted graduation plans',[action('GET','/api/advisors/graduation-plans','View submitted plans. Private drafts are excluded.')]),
  feature(83,'Advisor requests',[action('GET','/api/advisors/requests','View Advisor requests.')]),
  ...commonFeatures,students,advisorManagement,assignment,
  feature(28,'Create normal-student schedule template',[action('POST','/api/schedule-templates','Create a cohort template from the published course offerings. Sessions are optional and can be added later.',[
   ...templateFields('body'),b('sessions','Sessions','sessions')
  ],{template:'create'})]),
  feature(30,'Assign/Reassign normal students to a schedule group',[action('PATCH','/api/students/:id/study-group','Assign/reassign a normal student to a group with a matching template.',[p('id','Student ID (e.g. 61-10007)'),b('studyGroup','Study group'),b('academicYear','Academic year (optional)'),b('term','Term (optional)')],{assignGroup:true})]),
  staffSchedule,academicHistory,transcript,preferenceView,mandatory,
  scheduleBuilder,bachelorProject,advisingSlotChanges,advisingSummary,graduationPlans,
  feature(111,'Filter submitted graduation plans',[],'Filter by status, advisor and submission date.'),
  feature(112,'Search submitted graduation plans',[],'Search by student ID, advisor name or GUC email.'),
  feature(109,'Exit-exam requests',[],'Search and filter exit-exam requests, then approve or reject pending ones.'),
  feature(84,'Extra credit-hours requests',[],'View and manage extra credit-hours requests.'),
  feature(65,'Mandatory-course removal requests',[],'View, search and filter removal requests, and open any request to see its details.'),
  feature('exam-scheduling','Exam scheduling',[],'Generate the two-week exam timetable for every student, review drafts and publish them.'),
  feature(122,'Dashboard',[],'See every student’s workflow status, blocking step and the requests awaiting action.'),
  feature('advising-students','Advising students',[],'Pick an advising student, build their schedule and handle only their requests, bachelor project and activity history.')
 ],
 administrator:[
  feature('clubs','Clubs & activities',[],'Manage clubs and activities.'),
  feature('exam-scheduling','Exam scheduling',[],'Generate the two-week exam timetable for every student, review drafts and publish them.'),
  feature('study-planner-insights','Study Planner insights',[],'See how much empty classroom time students turn into study space, and when and where demand peaks.'),
  ...commonFeatures,students,advisingSummary,scheduleActivity,financialRecords,
feature(10,"Accounts' Management",[action('PATCH','/api/users/:id/active','Deactivate or reactivate an account. Deactivated users cannot sign in; their academic and scheduling history is kept.',[p('id','Student ID, staff email, or user ID'),b('isActive','Set account to (true = active, false = deactivated)','boolean-select',{options:['true','false']})])]),
  feature(16,'Create academic term',[action('POST','/api/terms','Create a term and its registration/advising dates.',[
   b('academicYear','Academic year (YYYY-YYYY)'),b('season','Season','select',{options:['Winter','Spring','Summer','Fall']}),b('termStart','Term starts','text'),b('termEnd','Term ends','text'),b('teachingStart','Teaching starts','text'),b('teachingEnd','Teaching ends','text'),b('advisingDeadline','Advising deadline','text'),b('swapDeadline','Swap deadline','text')
  ])]),
  feature(17,'Update academic term',[action('PATCH','/api/terms/:currentYear-:currentSeason','Update term dates or season. Choose the term to change, then fill only the new values. Supply ISO date strings.',[...termRef('current'),b('academicYear','Academic year'),b('season','Season'),b('termStart','Term starts'),b('termEnd','Term ends'),b('teachingStart','Teaching starts'),b('teachingEnd','Teaching ends'),b('advisingDeadline','Advising deadline'),b('swapDeadline','Swap deadline')])]),
  feature(18,'Create course',[action('POST','/api/courses','Create a catalogue course. Prerequisites must already exist.',[
   b('code','Course code'),b('name','Course name'),b('creditHours','Credit hours','number'),b('lectureHours','Lecture hours','number'),b('tutorialHours','Tutorial hours','number'),b('labHours','Lab hours','number'),b('courseType','Course type','select',{options:['core','elective','huma']}),b('faculty','Faculty'),b('majors','Majors (comma-separated)','array'),b('recommendedSemester','Recommended semester','number'),b('offeringSeasons','Offering seasons (comma-separated)','array'),b('prerequisites','Prerequisites (comma-separated)','array')
  ])]),
  feature(19,'Course catalogue',[action('GET','/api/courses','Search/filter catalogue courses.',[q('q','Search'),q('courseType','Course type'),q('faculty','Faculty'),q('major','Major'),q('semester','Semester'),q('season','Season')]),action('GET','/api/courses/:id','View one course by course code.',[p('id','Course code (e.g. CSEN 102)')])]),
  feature(20,'Update course',[action('PATCH','/api/courses/:id','Update course fields (the course code cannot change).',[p('id','Course code (e.g. CSEN 102)'),b('name','Course name'),b('creditHours','Credit hours','number'),b('courseType','Course type','select',{options:['core','elective','huma']}),b('faculty','Faculty'),b('majors','Majors (comma-separated)','array'),b('recommendedSemester','Recommended semester','number'),b('offeringSeasons','Offering seasons (comma-separated)','array'),b('prerequisites','Prerequisites (comma-separated)','array')])]),
  feature(21,'Delete course',[action('DELETE','/api/courses/:id','Delete a course by course code.',[p('id','Course code (e.g. CSEN 102)')])]),
  feature(22,'Create course offering',[action('POST','/api/offerings','Create an offering and its time slots.',[
   b('courseCode','Course code (e.g. CSEN 102)'),b('academicYear','Academic year (e.g. 2027-2028 or 2027/2028)'),b('term','Term','select',{options:['Winter','Spring','Summer','Fall']}),b('eligibleGroups','Eligible groups (JSON array)','json',{placeholder:'[{"major":"MET","semester":3}]'}),b('slots','Lecture/tutorial/lab slots (JSON array)','json',{placeholder:'[{"type":"lecture","groupNumber":1,"day":"Sunday","startTime":"09:00","endTime":"10:30","room":"C5.201","maxCapacity":30}]'}),b('instructors','Instructor names or IDs (JSON array)','json')
  ])]),
  feature(23,'Course offerings list and details',[action('GET','/api/offerings','Filter offerings by term/year/status/course.',[q('academicYear','Academic year (e.g. 2027-2028 or 2027/2028)'),q('term','Term'),q('status','Status'),q('courseCode','Course code')]),action('GET','/api/offerings/term/:termYear-:termSeason','List offerings for a term.',termRef('term')),action('GET','/api/offerings/:id','View offering details and slots.',[p('id','Offering MongoDB ID')])]),
  feature(25,'Update offering or slots',[action('PATCH','/api/offerings/:id','Update offering metadata, eligible groups, instructors or slots.',[p('id','Offering MongoDB ID'),b('lectureHours','Lecture hours','number'),b('tutorialHours','Tutorial hours','number'),b('labHours','Lab hours','number'),b('eligibleGroups','Eligible groups (JSON array)','json'),b('slots','Replacement slots (JSON array)','json'),b('instructors','Instructor names or IDs (JSON array)','json')]),action('POST','/api/offerings/:id/slots','Add a lecture/tutorial/lab slot.',[p('id','Offering MongoDB ID'),b('type','Activity type','select',{options:['lecture','tutorial','lab']}),b('groupNumber','Group number','number'),b('parentGroup','Lecture group (optional)','number'),b('day','Day'),b('startTime','Start time (HH:MM)'),b('endTime','End time (HH:MM)'),b('room','Room'),b('maxCapacity','Maximum capacity','number')]),action('PATCH','/api/offerings/:id/slots/:slotId','Update a slot.',[p('id','Offering ID'),p('slotId','Slot ID'),b('day','Day'),b('startTime','Start time'),b('endTime','End time'),b('room','Room'),b('maxCapacity','Maximum capacity','number')])]),
  feature(26,'Delete offering or slot',[action('DELETE','/api/offerings/:id','Delete the offering of a course in one academic year and term.',[p('id','Course code (e.g. CSEN 102)'),q('academicYear','Academic year (e.g. 2027-2028 or 2027/2028)',{required:true}),q('term','Term',{type:'select',options:['Winter','Spring','Summer'],required:true})]),action('DELETE','/api/offerings/:id/slots/:slotId','Delete a slot of a course offering.',[p('id','Course code (e.g. CSEN 102)'),q('academicYear','Academic year (e.g. 2027-2028 or 2027/2028)',{required:true}),q('term','Term',{type:'select',options:['Winter','Spring','Summer'],required:true}),p('slotId','Slot ID')])]),
  feature(27,'Publish/unpublish offerings for a term',[action('PATCH','/api/offerings/term/:termYear-:termSeason/publish','Publish all offerings for a term.',termRef('term'),{summaryOnly:true}),action('PATCH','/api/offerings/term/:termYear-:termSeason/unpublish','Unpublish all offerings for a term.',termRef('term'),{summaryOnly:true})]),staffSchedule,
  feature(128,'Import course catalogue CSV',[action('POST','/api/courses/import','Upload a CSV with the required course columns.',[],{upload:true})])
 ]
};

export const roleNames={'normal-student':'Normal Student','advising-student':'Advising Student',advisor:'Advisor',coordinator:'Coordinator',administrator:'Administrator'};
export function normalizeRole(role){const r=String(role||'').toLowerCase();return ({normal_student:'normal-student',advising_student:'advising-student',admin:'administrator'})[r]||r;}