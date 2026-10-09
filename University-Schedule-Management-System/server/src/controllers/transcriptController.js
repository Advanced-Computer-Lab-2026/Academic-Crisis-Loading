import Joi from 'joi';
import { User } from '../models/User.js';
import { Transcript } from '../models/Transcript.js';

const studentIdSchema = Joi.string().trim().min(1).max(32).pattern(/^[A-Za-z0-9-]+$/);
const yearSchema = Joi.string().trim().min(1).max(20);
const advisingRoles = ['advising-student', 'advising_student'];
const termOrder = ['Winter', 'Spring', 'Summer', 'First Makeup', 'Second Makeup'];

async function resolveStudent(rawStudentId) {
  if (!rawStudentId) return { invalid: true };
  const { error, value: studentId } = studentIdSchema.validate(rawStudentId);
  if (error) return { invalid: true };
  const isMongoId = /^[a-f\d]{24}$/i.test(studentId);
  const lookup = isMongoId ? { _id: studentId } : { studentId };
  const student = await User.findOne({ ...lookup, role: { $in: advisingRoles } })
    .select('_id name fullName email studentId');
  return { student: student || null };
}

function sortTerms(terms = []) {
  return [...terms].sort((a, b) => termOrder.indexOf(a.term) - termOrder.indexOf(b.term));
}

function publicStudent(student) {
  return {
    id: student?._id?.toString() || null,
    studentId: student?.studentId || null,
    name: student?.name || student?.fullName || 'Student',
    email: student?.email || null
  };
}

function publicTranscript(transcript, student = transcript.student) {
  return {
    student: publicStudent(student),
    academicYear: transcript.academicYear,
    terms: sortTerms(transcript.terms).map(term => ({
      term: term.term,
      results: term.results.map(result => ({
        courseCode: result.courseCode,
        courseName: result.courseName,
        grade: result.grade,
        credits: result.credits
      }))
    }))
  };
}

function validateYear(rawYear, res) {
  const { error, value } = yearSchema.validate(rawYear);
  if (error) {
    res.status(400).json({ message: 'A valid academicYear is required' });
    return null;
  }
  return value;
}

function canViewStudent(req, student) {
  return ['advisor', 'coordinator'].includes(req.transcriptRole) ||
    (req.transcriptRole === 'advising-student' &&
      String(req.user?.id) === student._id.toString());
}

export async function getTranscriptYears(req, res, next) {
  try {
    const resolved = await resolveStudent(req.query.studentId);
    if (resolved.invalid) return res.status(400).json({ message: 'A valid studentId is required' });
    if (!resolved.student) return res.status(404).json({ message: 'Advising student not found' });
    if (!canViewStudent(req, resolved.student)) {
      return res.status(403).json({ message: 'You are not authorized to view this transcript' });
    }

    const years = await Transcript.find({ student: resolved.student._id })
      .distinct('academicYear');
    years.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    res.json({
      student: publicStudent(resolved.student),
      academicYears: years
    });
  } catch (err) {
    next(err);
  }
}

export async function getTranscript(req, res, next) {
  try {
    const academicYear = validateYear(req.query.academicYear, res);
    if (!academicYear) return;

    const resolved = await resolveStudent(req.query.studentId);
    if (resolved.invalid) return res.status(400).json({ message: 'A valid studentId is required' });
    if (!resolved.student) return res.status(404).json({ message: 'Advising student not found' });
    if (!canViewStudent(req, resolved.student)) {
      return res.status(403).json({ message: 'You are not authorized to view this transcript' });
    }

    const transcript = await Transcript.findOne({ student: resolved.student._id, academicYear });
    if (!transcript) return res.status(404).json({ message: 'Transcript not found for that academic year' });
    res.json({ transcript: publicTranscript(transcript, resolved.student) });
  } catch (err) {
    next(err);
  }
}

export async function getAllTranscriptYears(req, res, next) {
  try {
    const years = await Transcript.distinct('academicYear');
    years.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    res.json({ academicYears: years });
  } catch (err) {
    next(err);
  }
}

async function transcriptsForYear(academicYear) {
  const transcripts = await Transcript.find({ academicYear })
    .populate('student', 'name fullName email studentId')
    .lean()
    .sort({ student: 1 });
  return transcripts.map(transcript => publicTranscript(transcript));
}

export async function getAllTranscripts(req, res, next) {
  try {
    const academicYear = validateYear(req.query.academicYear, res);
    if (!academicYear) return;
    res.json({
      academicYear,
      transcripts: await transcriptsForYear(academicYear)
    });
  } catch (err) {
    next(err);
  }
}

function pdfLineText(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '?')
    .replace(/[\\()]/g, '\\$&');
}

function transcriptPage(transcript) {
  const lines = [
    { text: 'UNIVERSITY ACADEMIC TRANSCRIPT', bold: true, size: 16 },
    { text: `Academic year: ${transcript.academicYear}`, bold: true, size: 11 },
    { text: `Student: ${transcript.student.name}` },
    { text: `Student ID: ${transcript.student.studentId || 'N/A'}` },
    { text: `Email: ${transcript.student.email || 'N/A'}` },
    { text: '' }
  ];

  for (const term of transcript.terms) {
    lines.push({ text: `${term.term} (${term.results.length} courses)`, bold: true, size: 10 });
    if (!term.results.length) {
      lines.push({ text: 'No course results recorded.' });
      continue;
    }
    lines.push({ text: 'Course code | Course title | Credits | Grade', bold: true, size: 8 });
    for (const result of term.results) {
      const courseName = result.courseName.length > 48
        ? `${result.courseName.slice(0, 45)}...`
        : result.courseName;
      lines.push({
        text: `${result.courseCode} | ${courseName} | ${result.credits} | ${result.grade}`,
        size: 8
      });
    }
    lines.push({ text: '' });
  }

  const pageWidth = 612;
  const pageHeight = 792;
  const top = 744;
  const bottom = 42;
  const lineGap = Math.min(15, (top - bottom) / Math.max(lines.length - 1, 1));
  let y = top;
  return lines.map(line => {
    const command = line.text
      ? `BT /${line.bold ? 'F2' : 'F1'} ${Math.min(line.size || 9, lineGap * 0.72)} Tf 42 ${y.toFixed(2)} Td (${pdfLineText(line.text)}) Tj ET`
      : '';
    y -= lineGap;
    return command;
  }).filter(Boolean).join('\n');
}

export function buildBulkTranscriptPdf(transcripts) {
  const pageWidth = 612;
  const pageHeight = 792;
  const pages = transcripts.map(transcriptPage);
  const objects = [];
  const addObject = content => {
    objects.push(content);
    return objects.length;
  };

  addObject('<< /Type /Catalog /Pages 2 0 R >>');
  const pagesObjectId = addObject('');
  const regularFontId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const boldFontId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const pageIds = pages.map(content => {
    const contentId = addObject(`<< /Length ${Buffer.byteLength(content, 'utf8')} >>\nstream\n${content}\nendstream`);
    return addObject(
      `<< /Type /Page /Parent ${pagesObjectId} 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] ` +
      `/Resources << /Font << /F1 ${regularFontId} 0 R /F2 ${boldFontId} 0 R >> >> ` +
      `/Contents ${contentId} 0 R >>`
    );
  });
  objects[pagesObjectId - 1] =
    `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf, 'utf8');
}

export async function downloadAllTranscriptsPdf(req, res, next) {
  try {
    const academicYear = validateYear(req.query.academicYear, res);
    if (!academicYear) return;
    const transcripts = await transcriptsForYear(academicYear);
    if (!transcripts.length) {
      return res.status(404).json({ message: 'No transcripts found for that academic year' });
    }

    const pdf = buildBulkTranscriptPdf(transcripts);
    const safeYear = academicYear.replace(/[^A-Za-z0-9-]/g, '-');
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="transcripts-${safeYear}.pdf"`,
      'Content-Length': pdf.length
    });
    res.send(pdf);
  } catch (err) {
    next(err);
  }
}
