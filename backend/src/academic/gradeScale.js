export const GRADE_SCALE = Object.freeze([
  { grade: 'A+', minimumPercent: 97, points: 4.0, description: 'Excellent' },
  { grade: 'A', minimumPercent: 93, points: 4.0, description: 'Excellent' },
  { grade: 'A-', minimumPercent: 89, points: 3.7, description: 'Excellent' },
  { grade: 'B+', minimumPercent: 84, points: 3.3, description: 'Very Good' },
  { grade: 'B', minimumPercent: 80, points: 3.0, description: 'Very Good' },
  { grade: 'B-', minimumPercent: 76, points: 2.7, description: 'Good' },
  { grade: 'C+', minimumPercent: 73, points: 2.3, description: 'Good' },
  { grade: 'C', minimumPercent: 70, points: 2.0, description: 'Good' },
  { grade: 'C-', minimumPercent: 67, points: 1.7, description: 'Pass' },
  { grade: 'D+', minimumPercent: 64, points: 1.3, description: 'Pass' },
  { grade: 'D', minimumPercent: 60, points: 1.0, description: 'Pass' },
  { grade: 'F', minimumPercent: 0, points: 0.0, description: 'Fail' }
]);

export const GRADE_POINTS = Object.freeze(Object.fromEntries(GRADE_SCALE.map(({ grade, points }) => [grade, points])));

export function gradeForPercent(value) {
  if ((typeof value === 'string' && !value.trim()) || value == null) return null;
  const percent = Number(value);
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) return null;
  return GRADE_SCALE.find(item => percent >= item.minimumPercent)?.grade || null;
}

function unavailable(reason) { return { available: false, reason }; }

function calculateWeightedGpa(attempts, { repeatedCourseReason, emptyReason }) {
  if (!Array.isArray(attempts) || attempts.length === 0) return unavailable(emptyReason);
  const seen = new Set();
  for (const attempt of attempts) {
    const id = attempt.programCourseId == null ? null : String(attempt.programCourseId);
    if (id !== null && seen.has(id)) return unavailable(repeatedCourseReason);
    if (id !== null) seen.add(id);
    if (!Number.isFinite(Number(attempt.credits)) || Number(attempt.credits) <= 0) {
      return unavailable('GPA is unavailable because one or more course credit values are missing or zero.');
    }
    if (!Object.hasOwn(GRADE_POINTS, attempt.grade)) return unavailable('GPA is unavailable because a grade is unmapped.');
  }
  const attemptedCredits = attempts.reduce((sum, attempt) => sum + Number(attempt.credits), 0);
  const qualityPoints = attempts.reduce((sum, attempt) => sum + Number(attempt.credits) * GRADE_POINTS[attempt.grade], 0);
  return {
    available: true,
    value: Number((qualityPoints / attemptedCredits).toFixed(2)),
    attemptedCredits,
    qualityPoints: Number(qualityPoints.toFixed(2))
  };
}

export function calculateTermGpa(attempts) {
  return calculateWeightedGpa(attempts, {
    emptyReason: 'Add course attempts for this semester.',
    repeatedCourseReason: 'Semester GPA is unavailable because the same course has multiple attempts in this semester.'
  });
}

export function calculateCgpa(attempts) {
  return calculateWeightedGpa(attempts, {
    emptyReason: 'Add at least one graded course result to calculate CGPA.',
    repeatedCourseReason: 'CGPA is unavailable because the GU repeat-course rule is not confirmed and this course has multiple attempts.'
  });
}

export function normalizeTerm(term) {
  const trimmed = String(term ?? '').trim();
  const canonical = { fall: 'Fall', spring: 'Spring', summer: 'Summer' }[trimmed.toLocaleLowerCase()];
  return canonical || trimmed;
}

export function termKey(academicYear, term) {
  return `${Number(academicYear)}:${normalizeTerm(term).toLocaleLowerCase()}`;
}

export function compareTerms(a, b) {
  const yearDifference = Number(a.academicYear) - Number(b.academicYear);
  if (yearDifference) return yearDifference;
  const order = { Spring: 0, Summer: 1, Fall: 2 };
  const aTerm = normalizeTerm(a.term);
  const bTerm = normalizeTerm(b.term);
  const aOrder = Object.hasOwn(order, aTerm) ? order[aTerm] : 3;
  const bOrder = Object.hasOwn(order, bTerm) ? order[bTerm] : 3;
  if (aOrder !== bOrder) return aOrder - bOrder;
  return aTerm.localeCompare(bTerm);
}

export function isRecognizedTerm(term) {
  return ['Fall', 'Spring', 'Summer'].includes(normalizeTerm(term));
}

export function gradePasses(grade, minimumGrade = null) {
  if (!Object.hasOwn(GRADE_POINTS, grade) || grade === 'F') return false;
  return minimumGrade ? GRADE_POINTS[grade] >= GRADE_POINTS[minimumGrade] : true;
}
