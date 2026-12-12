import { readOwnAcademicProgress } from './studentProgressService.js';
import { ValidationError, AuthorizationError } from '../utils/errors.js';
import { compareTerms, isRecognizedTerm, normalizeTerm } from '../academic/gradeScale.js';

const MAX_MESSAGE_LENGTH = 500;
const LIMIT = 6;

function attemptsByCourse(attempts) {
  const map = new Map();
  for (const attempt of attempts) {
    const id = Number(attempt.programCourseId);
    map.set(id, [...(map.get(id) || []), attempt]);
  }
  return map;
}

function statusFor(course, attempts, progress) {
  const history = attempts.get(Number(course.id)) || [];
  if (history.length === 1 && history[0].grade !== 'F') return 'completed';
  if (history.length > 1) return 'repeat-uncertain';
  if (history.length === 1) return 'failed';
  const eligibility = progress.eligibility?.[Number(course.id)];
  return eligibility?.status || 'eligible';
}

function courseLabel(course) {
  return `${course.code} — ${course.name} (${course.credits} credits)`;
}

function remainingRequired(progress, attemptMap) {
  return progress.courses
    .filter(course => course.isRequired && statusFor(course, attemptMap, progress) !== 'completed')
    .sort((a, b) => Number(a.yearNo) - Number(b.yearNo)
      || Number(a.semesterNo) - Number(b.semesterNo)
      || String(a.code).localeCompare(String(b.code)));
}

function formatCourseStatus(course, progress, attemptMap) {
  const status = statusFor(course, attemptMap, progress);
  const eligibility = progress.eligibility?.[Number(course.id)];
  const placement = `Year ${course.yearNo}, semester ${course.semesterNo}`;
  const kind = course.isRequired ? 'Required course' : 'Elective in this curriculum';
  const groups = eligibility?.explanation || [];
  const missing = groups.filter(group => !group.satisfied).map(group => {
    const codes = (group.remaining || []).join(group.type === 'alternative' ? ' or ' : ', ');
    return codes ? `${group.label}: ${group.type === 'alternative' ? 'one of ' : ''}${codes}` : null;
  }).filter(Boolean);
  if (status === 'completed') return `${courseLabel(course)}. ${kind}; listed in ${placement}. Your saved history has one passing attempt.`;
  if (status === 'repeat-uncertain') return `${courseLabel(course)}. ${kind}; listed in ${placement}. Multiple attempts are recorded, so I can’t confirm completion under the university repeat policy.`;
  if (status === 'failed') return `${courseLabel(course)}. ${kind}; listed in ${placement}. Your saved history records F; ask your academic advisor about the retake and its effect on your plan.`;
  const rule = eligibility?.status === 'blocked'
    ? `Prerequisite requirements are not yet satisfied${missing.length ? `; remaining visible requirements: ${missing.join(', ')}` : ''}${eligibility.reason ? `. ${eligibility.reason}` : '.'}`
    : eligibility?.status === 'unknown'
      ? 'Prerequisite eligibility is uncertain because the repeat policy affects a recorded attempt.'
      : groups.length ? 'The catalog prerequisite groups are satisfied by your saved history.' : 'No prerequisite is recorded for this course in the catalog.';
  return `${courseLabel(course)}. ${kind}; listed in ${placement}. ${rule}`;
}

function findCourse(message, courses) {
  const normalized = message.toLocaleLowerCase();
  return courses.find(course => normalized.includes(String(course.code).toLocaleLowerCase()))
    || courses.find(course => String(course.name).length >= 4 && normalized.includes(String(course.name).toLocaleLowerCase()));
}

function latestRecognizedSemester(progress) {
  return [...(progress.termGpa || [])].filter(item => isRecognizedTerm(item.term)).sort(compareTerms).at(-1) || null;
}

function selectedSemester(progress, requested) {
  if (requested == null) return latestRecognizedSemester(progress);
  return (progress.termGpa || []).find(item => Number(item.academicYear) === Number(requested.academicYear)
    && normalizeTerm(item.term).toLocaleLowerCase() === normalizeTerm(requested.term).toLocaleLowerCase()) || null;
}

function gpaResultText(label, result) {
  return result?.available
    ? `${label}: ${Number(result.value).toFixed(2)} (${result.attemptedCredits} attempted credits).`
    : `${label}: unavailable${result?.reason ? ` — ${result.reason}` : '.'}`;
}

export function answerGpaQuestion(progress, message, requestedSemester = null) {
  const normalized = String(message || '').toLocaleLowerCase();
  const asksCgpa = /\b(cgpa|cumulative\s+gpa|overall\s+gpa)\b/.test(normalized);
  const asksSemester = /\b(semester|term)\b/.test(normalized);
  const parts = [];

  if (asksCgpa || !asksSemester) parts.push(gpaResultText('Self-reported CGPA', progress.cgpa));
  if (asksSemester || !asksCgpa) {
    const semester = selectedSemester(progress, requestedSemester);
    const label = semester
      ? `${normalizeTerm(semester.term)} ${semester.academicYear} GPA`
      : 'Semester GPA';
    parts.push(gpaResultText(label, semester));
    if (!semester) parts.push('Select a saved semester with a recognized term to view its GPA.');
  }
  parts.push('These calculations use the grades and credits saved in your profile; they are not an official transcript.');
  return parts.join(' ');
}

export async function answerStudentAcademicQuestion(user, rawMessage, requestedSemester = null) {
  if (user?.role !== 'student') throw new AuthorizationError('Student account required.');
  if (typeof rawMessage !== 'string' || !rawMessage.trim() || rawMessage.trim().length > MAX_MESSAGE_LENGTH) {
    throw new ValidationError(`Enter a question of 1 to ${MAX_MESSAGE_LENGTH} characters.`);
  }
  if (requestedSemester != null && (!requestedSemester || !Number.isInteger(Number(requestedSemester.academicYear))
    || Number(requestedSemester.academicYear) < 2000 || Number(requestedSemester.academicYear) > 2200
    || typeof requestedSemester.term !== 'string' || !requestedSemester.term.trim() || requestedSemester.term.trim().length > 40)) {
    throw new ValidationError('Select a valid saved semester.');
  }

  const message = rawMessage.trim();
  const normalized = message.toLocaleLowerCase();
  const progress = await readOwnAcademicProgress(user);
  if (!progress.profile?.programId) {
    return {
      answer: 'Choose and save your program in My Academic Progress first. Then I can use that program’s course list and prerequisites to guide you.',
      source: 'student_academic_profile'
    };
  }

  const attemptMap = attemptsByCourse(progress.attempts.filter(attempt => Number(attempt.programId) === Number(progress.profile.programId)));
  const courses = progress.courses;

  if (/\b(total credits|required credits|how many credits|credits to graduate|credit requirement)\b/i.test(normalized)) {
    const total = progress.profile.totalProgramCredits;
    return {
      answer: total
        ? `Your saved profile lists ${total} total program credits, but that number is self-reported and is not the official graduation requirement. The catalog does not provide a verified program credit total, so confirm it with your academic advisor.`
        : 'The catalog does not provide a verified total credit requirement for this program. Confirm the official graduation requirement with your academic advisor.',
      source: 'student_academic_profile'
    };
  }

  if (/\b(cgpa|gpa|grade point)\b/i.test(normalized)) {
    return {
      answer: answerGpaQuestion(progress, message, requestedSemester),
      source: 'student_academic_progress'
    };
  }

  const course = findCourse(message, courses);
  if (course) {
    return { answer: formatCourseStatus(course, progress, attemptMap), source: 'program_curriculum' };
  }

  if (/\b(elective|electives)\b/i.test(normalized)) {
    const electives = courses.filter(item => !item.isRequired);
    const answer = electives.length
      ? `The curriculum marks these ${electives.length} course${electives.length === 1 ? '' : 's'} as electives: ${electives.slice(0, LIMIT).map(courseLabel).join('; ')}${electives.length > LIMIT ? `; and ${electives.length - LIMIT} more` : ''}. The catalog does not specify your personal elective-group choices or current term offerings, so confirm those before registering.`
      : 'I don’t see courses marked as electives in the active catalog for your program. Please confirm the plan with your academic advisor if your program has elective groups.';
    return { answer, source: 'program_curriculum' };
  }

  if (/\b(prereq|prerequisite|prerequisites|eligible|eligibility|requirements)\b/i.test(normalized)) {
    const available = remainingRequired(progress, attemptMap).filter(item => statusFor(item, attemptMap, progress) === 'eligible');
    const answer = available.length
      ? `Based on your saved history and visible prerequisite rules, these required courses have no unsatisfied prerequisite recorded: ${available.slice(0, LIMIT).map(courseLabel).join('; ')}. This checks catalog prerequisites only; it does not confirm registration availability or other university restrictions.`
      : 'I can’t identify a remaining required course with confirmed prerequisite eligibility from the current catalog and saved history. Review your course attempts, and ask an academic advisor about any hidden or unrecorded requirements.';
    return { answer, source: 'program_curriculum_and_self_reported_history' };
  }

  if (/\b(graduate|graduation|finish|fastest|soon|register|registration|next course|what next|remaining|required courses|courses)\b/i.test(normalized)) {
    const remaining = remainingRequired(progress, attemptMap);
    const eligible = remaining.filter(item => statusFor(item, attemptMap, progress) === 'eligible');
    const answer = eligible.length
      ? `For ${progress.profile.programName}, these are the next remaining required courses in curriculum order with no unsatisfied prerequisite recorded: ${eligible.slice(0, LIMIT).map(courseLabel).join('; ')}. I can’t confirm that they are offered this term, fit your credit limit, or produce the earliest graduation date because the system has no live term offerings, registration limits, or verified transcript. Check availability with your advisor before registering.`
      : remaining.length
        ? 'The remaining required courses have unmet or uncertain prerequisites based on the saved history and current catalog. Open a course in the Study Plan to review its prerequisite chain, and confirm repeat rules with an academic advisor.'
        : 'Your saved history has one passing attempt for each course currently marked required in this curriculum. This is self-reported and does not confirm official graduation eligibility or unlisted university requirements.';
    return { answer, source: 'program_curriculum_and_self_reported_history' };
  }

  return {
    answer: `I can help with a course code or name, remaining required courses, electives, prerequisite eligibility, or why CGPA is unavailable. I answer from the active ${progress.profile.programName} curriculum and your self-reported course history.`,
    source: 'student_academic_profile'
  };
}
