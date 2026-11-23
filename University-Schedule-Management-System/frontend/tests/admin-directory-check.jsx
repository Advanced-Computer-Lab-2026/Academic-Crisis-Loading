import React from 'react';
import {createRoot} from 'react-dom/client';
import AdministratorStudentDirectory from '../src/AdministratorStudentDirectory.jsx';
import '../src/style.css';
import '../src/theme.css';
import '../src/searchbar.css';
import '../src/violet-theme.css';

const students = Array.from({length: 10}, (_, i) => ({id: String(i + 1), studentId: `60-${10000 + i}`, fullName: `Student ${String(i).padStart(2, '0')}`, email: `student${i}@example.com`, studentType: i === 0 ? 'advising' : 'normal', major: 'CSEN', currentSemester: 5, workflowStatus: i === 0 ? 'Draft' : 'Schedule Assigned', accountStatus: 'active'}));
window.fetch = async (url, options = {}) => {
  const path = new URL(url).pathname;
  let data = {};
  if (path === '/api/students') data = {students};
  else if (path.startsWith('/api/students/')) data = students.find(s => s.id === path.split('/').pop()) || {};
  else if (path === '/api/advising-summary') data = {students: [{id: students[0].id, advisingReason: 'Test reason'}]};
  return new Response(JSON.stringify(data), {status: 200, headers: {'Content-Type': 'application/json'}});
};
createRoot(document.getElementById('root')).render(<div className="app-shell" data-workspace-role="administrator"><AdministratorStudentDirectory base="http://example.test" token="test" user={{role: 'administrator'}} /></div>);
const wait = () => new Promise(resolve => setTimeout(resolve, 100));
const find = text => [...document.querySelectorAll('button')].find(button => button.textContent.trim().startsWith(text));
const assert = (ok, message) => { if (!ok) throw Error(message); };
try {
  for (let i = 0; i < 30 && document.querySelectorAll('.admin-directory-row').length !== 10; i++) await wait();
  assert(document.querySelectorAll('.admin-directory-row').length === 10, 'all students are available in the list');
  assert(!document.querySelector('.admin-directory-detail-head'), 'no student selected initially');
  document.querySelector('.admin-directory-row').click(); await wait();
  assert(document.querySelector('.admin-directory-detail-head h2')?.textContent === 'Student 00', 'student selected on click');
  assert(find('Advising summary'), 'advising student has summary button');
  find('Advising summary').click(); await wait();
  assert(document.querySelector('.admin-directory-content')?.textContent.includes('Test reason'), 'advising summary loads');
  document.querySelectorAll('.admin-directory-row')[1].click(); await wait();
  assert(!find('Advising summary'), 'normal student has no advising summary button');
  assert(!find('Weekly schedule') && !find('Deactivate') && !find('Export CSV'), 'removed actions are absent');
  assert(document.querySelector('.admin-directory-layout.has-detail'), 'details open after selection');
  document.querySelector('[aria-label="Close student details"]').click(); await wait();
  assert(!document.querySelector('.admin-directory-layout.has-detail'), 'closing details centers the list');
  assert(document.activeElement.classList.contains('admin-directory-row'), 'focus returns to the selected student');
  document.getElementById('result').textContent = 'PASS';
} catch (error) { document.getElementById('result').textContent = `FAIL: ${error.message}`; }
