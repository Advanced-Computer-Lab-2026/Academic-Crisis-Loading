import { dashboards } from './features.js';

export default function workspaceFeatures(role) {
  const ids = new Set();
  const titles = new Set();
  return (dashboards[role] || [])
    .filter(item =>
      !(role === 'coordinator' && [14, 85, 86, 103, 110, 112].includes(item.id)) &&
      !(role === 'administrator' && [17, 18, 20, 21, 22, 25, 26, 27].includes(item.id)) &&
      !(role === 'advisor' && [62, 64].includes(item.id)) &&
      !(['advising-student', 'advisor', 'coordinator'].includes(role) && item.id === 56) &&
      !(['normal-student', 'advising-student'].includes(role) && item.id === 49)
    )
    .map(item => {
      if (role === 'administrator' && item.id === 16) return { ...item, title: 'Academic Terms' };
      if (role === 'administrator' && item.id === 19) return { ...item, title: 'Course Catalogues' };
      if (role === 'administrator' && item.id === 23) return { ...item, title: 'Course Offerings' };
      if (role === 'coordinator' && item.id === 122) return { ...item, title: 'Pending dashboard' };
      if (role === 'coordinator' && item.id === 28) return { ...item, title: 'Normal student schedule template' };
      if (role === 'coordinator' && item.id === 11) return { ...item, title: 'Advisor management' };
      if (role === 'coordinator' && item.id === 111) return { ...item, title: 'Search / filter submitted graduation plans' };
      if (role === 'normal-student' && item.id === 31) return { ...item, title: 'My Schedule' };
      if (role === 'advising-student' && item.id === 31) return { ...item, title: 'My schedule' };
      if (role === 'advising-student' && item.id === 119) return { ...item, title: 'Slot-Change request' };
      if (['normal-student', 'advising-student'].includes(role) && item.id === 33) {
        return { ...item, title: 'My registered Courses' };
      }
      return item;
    })
    .filter(item => {
      const id = String(item.id);
      const title = item.title.trim().toLowerCase().replace(/\s+/g, ' ');
      if (ids.has(id) || titles.has(title)) return false;
      ids.add(id);
      titles.add(title);
      return true;
    });
}