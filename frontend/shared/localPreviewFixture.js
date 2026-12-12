const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const PREVIEW_MAX_BYTES = 1024 * 1024;
export const PREVIEW_GRADE_SCALE = [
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
];

function previewNormalizeTerm(value) {
  const trimmed = String(value || '').trim();
  return ['Fall', 'Spring', 'Summer'].find(term => term.toLowerCase() === trimmed.toLowerCase()) || trimmed;
}

function previewGpa(attempts, repeatedReason, emptyReason) {
  if (!attempts.length) return { available: false, reason: emptyReason };
  const seen = new Set();
  for (const attempt of attempts) {
    const id = String(attempt.programCourseId);
    if (seen.has(id)) return { available: false, reason: repeatedReason };
    seen.add(id);
    if (!Number.isFinite(Number(attempt.credits)) || Number(attempt.credits) <= 0) return { available: false, reason: 'GPA is unavailable because a course has missing or zero credits.' };
    if (!Object.hasOwn(Object.fromEntries(PREVIEW_GRADE_SCALE.map(item => [item.grade, item.points])), attempt.grade)) return { available: false, reason: 'GPA is unavailable because a grade is unmapped.' };
  }
  const attemptedCredits = attempts.reduce((sum, item) => sum + Number(item.credits), 0);
  const qualityPoints = attempts.reduce((sum, item) => sum + Number(item.credits) * PREVIEW_GRADE_SCALE.find(grade => grade.grade === item.grade).points, 0);
  return { available: true, value: Number((qualityPoints / attemptedCredits).toFixed(2)), attemptedCredits, qualityPoints: Number(qualityPoints.toFixed(2)) };
}

function previewProgressGpaAnswers(progress, message, semester) {
  const normalized = String(message || '').toLowerCase();
  const asksCgpa = /\b(cgpa|cumulative\s+gpa|overall\s+gpa)\b/.test(normalized);
  const asksSemester = /\b(semester|term)\b/.test(normalized);
  const parts = [];
  if (asksCgpa || !asksSemester) parts.push(progress.cgpa.available
    ? `Self-reported CGPA: ${progress.cgpa.value.toFixed(2)} (${progress.cgpa.attemptedCredits} attempted credits).`
    : `Self-reported CGPA: unavailable — ${progress.cgpa.reason}`);
  if (asksSemester || !asksCgpa) {
    const selected = semester
      ? progress.termGpa.find(item => Number(item.academicYear) === Number(semester.academicYear) && previewNormalizeTerm(item.term).toLowerCase() === previewNormalizeTerm(semester.term).toLowerCase())
      : [...progress.termGpa].filter(item => ['Fall', 'Spring', 'Summer'].includes(previewNormalizeTerm(item.term))).at(-1);
    parts.push(selected?.available
      ? `${previewNormalizeTerm(selected.term)} ${selected.academicYear} GPA: ${selected.value.toFixed(2)} (${selected.attemptedCredits} attempted credits).`
      : `Semester GPA: unavailable${selected?.reason ? ` — ${selected.reason}` : ' — Select a saved semester with a recognized term.'}`);
  }
  return `${parts.join(' ')} These are synthetic preview data, not a transcript.`;
}

export function isLocalPreviewRequested() {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).has('localPreview');
}

export function isLocalPreviewAllowed() {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return LOCAL_HOSTS.has(window.location.hostname) && params.get('localPreview') === '1';
}

export function renderLocalPreviewFatalError(message, overlayId = '') {
  if (typeof document === 'undefined') return;
  if (overlayId) {
    const overlay = document.getElementById(overlayId);
    if (overlay) overlay.hidden = true;
  }
  const safe = String(message || 'Local preview could not be initialized.')
    .replace(/[&<>'"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[ch]));
  document.body.innerHTML = `<main role="alert" style="max-width:680px;margin:48px auto;padding:24px;border:2px solid #b42318;border-radius:14px;background:#fff;color:#172033;font:16px/1.5 system-ui,sans-serif;">
    <h1 style="margin:0 0 10px;color:#b42318;font-size:1.35rem;">Local Preview Blocked</h1>
    <p style="margin:0 0 12px;">${safe}</p>
    <p style="margin:0;color:#475569;font-size:.92rem;">Preview mode only runs on <code>localhost</code>, <code>127.0.0.1</code>, or <code>::1</code> with <code>?localPreview=1</code> and never falls back to a live backend API.</p>
  </main>`;
}

function isoStamp(offsetSeconds = 0) {
  const date = new Date(Date.UTC(2026, 10, 20, 12, 0, offsetSeconds));
  return date.toISOString().replace(/\.\d{3}Z$/, '.000000Z');
}

function createInitialStore() {
  const faculties = [
    { id: 1, name: 'Faculty of Physical Therapy', version: { updatedAt: isoStamp(1) } },
    { id: 2, name: 'Faculty of Engineering', version: { updatedAt: isoStamp(2) } }
  ];

  const programs = [
    { id: 10, facultyId: 1, name: 'Synthetic Physical Therapy Track', durationYears: 5, version: { updatedAt: isoStamp(10) } },
    { id: 11, facultyId: 2, name: 'Synthetic Biomedical Engineering', durationYears: 4, version: { updatedAt: isoStamp(11) } }
  ];

  const programCourses = [
    {
      id: 101, programId: 10, facultyId: 1, courseId: 1001, code: 'SYN101', name: 'Synthetic Anatomy I',
      yearNo: 1, semesterNo: 1, credits: 3, isRequired: true, description: 'Foundational musculoskeletal anatomy (synthetic demo course).',
      version: { updatedAt: isoStamp(101), relatedUpdatedAt: isoStamp(101) },
      prerequisiteCourseIds: [], prerequisiteRelations: [], prerequisiteGroups: []
    },
    {
      id: 102, programId: 10, facultyId: 1, courseId: 1002, code: 'SYN102', name: 'Synthetic Physiology I',
      yearNo: 1, semesterNo: 1, credits: 3, isRequired: true, description: 'Cellular and systemic physiology (synthetic demo course).',
      version: { updatedAt: isoStamp(102), relatedUpdatedAt: isoStamp(102) },
      prerequisiteCourseIds: [], prerequisiteRelations: [], prerequisiteGroups: []
    },
    {
      id: 103, programId: 10, facultyId: 1, courseId: 1003, code: 'SYN103', name: 'Synthetic Biophysics',
      yearNo: 1, semesterNo: 1, credits: 2, isRequired: true, description: 'Mechanics and bioelectricity basics (synthetic demo course).',
      version: { updatedAt: isoStamp(103), relatedUpdatedAt: isoStamp(103) },
      prerequisiteCourseIds: [], prerequisiteRelations: [], prerequisiteGroups: []
    },
    {
      id: 104, programId: 10, facultyId: 1, courseId: 1004, code: 'SYN104', name: 'Synthetic Medical Terminology',
      yearNo: 1, semesterNo: 1, credits: 2, isRequired: true, description: 'Clinical vocabulary and documentation (synthetic demo course).',
      version: { updatedAt: isoStamp(104), relatedUpdatedAt: isoStamp(104) },
      prerequisiteCourseIds: [], prerequisiteRelations: [], prerequisiteGroups: []
    },
    {
      id: 105, programId: 10, facultyId: 1, courseId: 1005, code: 'SYN121', name: 'Synthetic Anatomy II',
      yearNo: 1, semesterNo: 2, credits: 3, isRequired: true, description: 'Regional neuroanatomy and limbs (synthetic demo course).',
      version: { updatedAt: isoStamp(105), relatedUpdatedAt: isoStamp(105) },
      prerequisiteCourseIds: [101],
      prerequisiteRelations: [{ id: 501, courseId: 105, prerequisiteCourseId: 101, visibleToStudents: true }],
      prerequisiteGroups: [{ id: 901, type: 'mandatory', label: 'Required prerequisite', position: 0, members: [{ courseId: 101, minimumGrade: null, position: 0 }] }]
    },
    {
      id: 106, programId: 10, facultyId: 1, courseId: 1006, code: 'SYN122', name: 'Synthetic Kinesiology I',
      yearNo: 1, semesterNo: 2, credits: 3, isRequired: true, description: 'Joint biomechanics and motion analysis (synthetic demo course).',
      version: { updatedAt: isoStamp(106), relatedUpdatedAt: isoStamp(106) },
      prerequisiteCourseIds: [101, 103],
      prerequisiteRelations: [
        { id: 502, courseId: 106, prerequisiteCourseId: 101, visibleToStudents: true },
        { id: 503, courseId: 106, prerequisiteCourseId: 103, visibleToStudents: true }
      ],
      prerequisiteGroups: [
        { id: 902, type: 'mandatory', label: 'Required prerequisite', position: 0, members: [{ courseId: 101, minimumGrade: null, position: 0 }] },
        { id: 903, type: 'mandatory', label: 'Required prerequisite', position: 1, members: [{ courseId: 103, minimumGrade: null, position: 0 }] }
      ]
    },
    {
      id: 107, programId: 10, facultyId: 1, courseId: 1007, code: 'SYN123', name: 'Synthetic Exercise Physiology',
      yearNo: 1, semesterNo: 2, credits: 3, isRequired: true, description: 'Cardiorespiratory responses to load (synthetic demo course).',
      version: { updatedAt: isoStamp(107), relatedUpdatedAt: isoStamp(107) },
      prerequisiteCourseIds: [102],
      prerequisiteRelations: [{ id: 504, courseId: 107, prerequisiteCourseId: 102, visibleToStudents: true }],
      prerequisiteGroups: [{ id: 904, type: 'mandatory', label: 'Required prerequisite', position: 0, members: [{ courseId: 102, minimumGrade: null, position: 0 }] }]
    },
    {
      id: 108, programId: 10, facultyId: 1, courseId: 1008, code: 'SYN211', name: 'Synthetic Therapeutic Modalities',
      yearNo: 2, semesterNo: 1, credits: 3, isRequired: true, description: 'Thermal, electrotherapy, and ultrasound principles (synthetic demo course).',
      version: { updatedAt: isoStamp(108), relatedUpdatedAt: isoStamp(108) },
      prerequisiteCourseIds: [103, 106],
      prerequisiteRelations: [
        { id: 505, courseId: 108, prerequisiteCourseId: 103, visibleToStudents: true },
        { id: 506, courseId: 108, prerequisiteCourseId: 106, visibleToStudents: false }
      ],
      prerequisiteGroups: [
        { id: 905, type: 'mandatory', label: 'Required prerequisite', position: 0, members: [{ courseId: 103, minimumGrade: null, position: 0 }] },
        { id: 906, type: 'mandatory', label: 'Required prerequisite', position: 1, members: [{ courseId: 106, minimumGrade: null, position: 0 }] }
      ]
    },
    {
      id: 109, programId: 10, facultyId: 1, courseId: 1009, code: 'SYN212', name: 'Synthetic Clinical Assessment',
      yearNo: 2, semesterNo: 1, credits: 3, isRequired: true, description: 'Functional screening and patient intake (synthetic demo course).',
      version: { updatedAt: isoStamp(109), relatedUpdatedAt: isoStamp(109) },
      prerequisiteCourseIds: [104, 105],
      prerequisiteRelations: [
        { id: 507, courseId: 109, prerequisiteCourseId: 104, visibleToStudents: true },
        { id: 508, courseId: 109, prerequisiteCourseId: 105, visibleToStudents: true }
      ],
      prerequisiteGroups: [
        {
          id: 907, type: 'alternative', label: 'Foundation intake track', position: 0,
          members: [{ courseId: 104, minimumGrade: null, position: 0 }, { courseId: 105, minimumGrade: null, position: 1 }]
        }
      ]
    },
    {
      id: 110, programId: 10, facultyId: 1, courseId: 1010, code: 'SYN221', name: 'Synthetic Orthopedic Rehab',
      yearNo: 2, semesterNo: 2, credits: 4, isRequired: true, description: 'Post-operative rehabilitation protocols (synthetic demo course).',
      version: { updatedAt: isoStamp(110), relatedUpdatedAt: isoStamp(110) },
      prerequisiteCourseIds: [106, 108],
      prerequisiteRelations: [
        { id: 509, courseId: 110, prerequisiteCourseId: 106, visibleToStudents: true },
        { id: 510, courseId: 110, prerequisiteCourseId: 108, visibleToStudents: true }
      ],
      prerequisiteGroups: [
        { id: 908, type: 'mandatory', label: 'Required prerequisite', position: 0, members: [{ courseId: 106, minimumGrade: null, position: 0 }] },
        { id: 909, type: 'mandatory', label: 'Required prerequisite', position: 1, members: [{ courseId: 108, minimumGrade: null, position: 0 }] }
      ]
    },
    {
      id: 201, programId: 11, facultyId: 2, courseId: 2001, code: 'ENG101', name: 'Synthetic Circuit Theory',
      yearNo: 1, semesterNo: 1, credits: 3, isRequired: true, description: 'DC/AC linear circuit analysis (synthetic demo course).',
      version: { updatedAt: isoStamp(201), relatedUpdatedAt: isoStamp(201) },
      prerequisiteCourseIds: [], prerequisiteRelations: [], prerequisiteGroups: []
    },
    {
      id: 202, programId: 11, facultyId: 2, courseId: 2002, code: 'ENG102', name: 'Synthetic Biomechanics',
      yearNo: 1, semesterNo: 2, credits: 3, isRequired: true, description: 'Statics and tissue mechanics (synthetic demo course).',
      version: { updatedAt: isoStamp(202), relatedUpdatedAt: isoStamp(202) },
      prerequisiteCourseIds: [201],
      prerequisiteRelations: [{ id: 601, courseId: 202, prerequisiteCourseId: 201, visibleToStudents: true }],
      prerequisiteGroups: [{ id: 951, type: 'mandatory', label: 'Required prerequisite', position: 0, members: [{ courseId: 201, minimumGrade: null, position: 0 }] }]
    }
  ];

  const studentUser = {
    id: '00000000-0000-4000-8000-000000000101',
    name: 'Nour El-Din (Demo Student)',
    email: 'demo.student@gu-preview.local',
    username: 'demo_student',
    studentId: '2026-DEMO-01',
    role: 'student',
    status: 'active',
    avatarKey: 'avatar-1',
    avatarData: null,
    lastLogin: '2026-11-24T10:30:00.000Z',
    passwordChangedAt: '2026-10-15T09:00:00.000Z'
  };

  const adminUser = {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Dr. Demo Admin',
    email: 'demo.admin@gu-preview.local',
    username: 'demo_admin',
    studentId: null,
    role: 'super_admin',
    status: 'active',
    avatarKey: 'avatar-3',
    avatarData: null,
    lastLogin: '2026-11-24T11:00:00.000Z',
    passwordChangedAt: '2026-10-10T08:00:00.000Z'
  };

  const studentAttempts = [
    { id: '11111111-1111-4111-8111-111111111101', programId: 10, programCourseId: 101, code: 'SYN101', courseName: 'Synthetic Anatomy I', credits: 3, grade: 'B+', academicYear: 2025, term: 'Fall' },
    { id: '11111111-1111-4111-8111-111111111102', programId: 10, programCourseId: 102, code: 'SYN102', courseName: 'Synthetic Physiology I', credits: 3, grade: 'A-', academicYear: 2025, term: 'Fall' },
    { id: '11111111-1111-4111-8111-111111111103', programId: 10, programCourseId: 103, code: 'SYN103', courseName: 'Synthetic Biophysics', credits: 2, grade: 'F', academicYear: 2025, term: 'Fall' },
    { id: '11111111-1111-4111-8111-111111111104', programId: 10, programCourseId: 104, code: 'SYN104', courseName: 'Synthetic Medical Terminology', credits: 2, grade: 'F', academicYear: 2025, term: 'Fall' },
    { id: '11111111-1111-4111-8111-111111111105', programId: 10, programCourseId: 104, code: 'SYN104', courseName: 'Synthetic Medical Terminology', credits: 2, grade: 'B', academicYear: 2025, term: 'Spring' }
  ];

  const auditLogs = [
    {
      id: 1,
      created_at: '2026-11-24T09:15:00.000Z',
      action: 'Updated Course',
      entity: 'course',
      entity_id: 108,
      actor_name: 'Dr. Demo Admin',
      category: 'catalog',
      outcome: 'success',
      request_id: 'preview-req-001',
      description: 'Preview-only sample audit entry for SYN211',
      old_values: { yearNo: 2, semesterNo: 2 },
      new_values: { yearNo: 2, semesterNo: 1 }
    }
  ];

  return {
    faculties,
    programs,
    programCourses,
    studentUser,
    adminUser,
    selectedProgramId: 10,
    studentAttempts,
    auditLogs,
    notifications: [
      {
        id: 'notification-demo-1',
        notification_key: 'communication:11111111-1111-4111-8111-000000000001',
        title: 'Local Prototype Mode Active (Preview Only)',
        description: 'Changes stay in browser memory only and do not read or write browser profile storage, PostgreSQL, or GitHub.',
        timestamp: '2026-11-25T02:00:00.000Z',
        read: false
      }
    ],
    nextId: 300,
    seq: 500
  };
}

function validatePreviewStore(store) {
  if (
    !store
    || !Array.isArray(store.faculties) || !store.faculties.length
    || !Array.isArray(store.programs) || !store.programs.length
    || !Array.isArray(store.programCourses) || !store.programCourses.length
    || !store.studentUser?.id || !store.adminUser?.id
  ) {
    throw new Error('Synthetic preview fixture data is malformed or incomplete.');
  }
}

function isolateBrowserStorage() {
  if (typeof window === 'undefined' || window.__GU_PREVIEW_STORAGE_ISOLATED__) return;
  const buckets = new WeakMap();
  const getMap = (storage) => {
    let map = buckets.get(storage);
    if (!map) {
      map = new Map();
      buckets.set(storage, map);
    }
    return map;
  };
  const proto = typeof Storage !== 'undefined' ? Storage.prototype : null;
  if (proto) {
    const origGet = proto.getItem;
    const origSet = proto.setItem;
    const origRemove = proto.removeItem;
    const origClear = proto.clear;
    const origKey = proto.key;
    proto.getItem = function getItem(key) {
      if (window.__GU_LOCAL_PREVIEW_ACTIVE__) return getMap(this).get(String(key)) ?? null;
      return origGet.call(this, key);
    };
    proto.setItem = function setItem(key, value) {
      if (window.__GU_LOCAL_PREVIEW_ACTIVE__) { getMap(this).set(String(key), String(value)); return; }
      origSet.call(this, key, value);
    };
    proto.removeItem = function removeItem(key) {
      if (window.__GU_LOCAL_PREVIEW_ACTIVE__) { getMap(this).delete(String(key)); return; }
      origRemove.call(this, key);
    };
    proto.clear = function clear() {
      if (window.__GU_LOCAL_PREVIEW_ACTIVE__) { getMap(this).clear(); return; }
      origClear.call(this);
    };
    proto.key = function key(index) {
      if (window.__GU_LOCAL_PREVIEW_ACTIVE__) return [...getMap(this).keys()][index] ?? null;
      return origKey.call(this, index);
    };
  }
  window.__GU_PREVIEW_STORAGE_ISOLATED__ = true;
}

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'X-Request-ID': `local-preview-${Date.now()}`
    }
  });
}

function createsPrerequisiteCycle(programCourses, targetCourseId, prerequisiteIds) {
  const byId = new Map(programCourses.map((c) => [Number(c.id), c]));
  const visited = new Set();
  const stack = [...prerequisiteIds.map(Number)];
  while (stack.length) {
    const current = stack.pop();
    if (current === Number(targetCourseId)) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    const node = byId.get(current);
    if (node) {
      for (const nextId of node.prerequisiteCourseIds || []) stack.push(Number(nextId));
    }
  }
  return false;
}

function buildStudentProgressResponse(store, requestedProgramId) {
  const programId = requestedProgramId != null ? Number(requestedProgramId) : Number(store.selectedProgramId || 0);
  const selectedProgram = store.programs.find((item) => item.id === programId) || null;
  const faculty = selectedProgram ? store.faculties.find((item) => item.id === selectedProgram.facultyId) : null;
  const courses = store.programCourses
    .filter((item) => item.programId === programId)
    .sort((a, b) => a.yearNo - b.yearNo || a.semesterNo - b.semesterNo || a.code.localeCompare(b.code))
    .map((item) => ({
      id: item.id,
      code: item.code,
      name: item.name,
      credits: item.credits,
      yearNo: item.yearNo,
      semesterNo: item.semesterNo,
      isRequired: item.isRequired !== false
    }));
  const programAttempts = store.studentAttempts.filter(item => Number(item.programId) === programId);
  const termMap = new Map();
  for (const attempt of programAttempts) {
    const term = previewNormalizeTerm(attempt.term);
    const key = `${Number(attempt.academicYear)}:${term.toLowerCase()}`;
    const group = termMap.get(key) || { academicYear: Number(attempt.academicYear), term, attempts: [] };
    group.attempts.push(attempt);
    termMap.set(key, group);
  }
  const termOrder = { Spring: 0, Summer: 1, Fall: 2 };
  const termGpa = [...termMap.values()].map(group => ({
    academicYear: group.academicYear,
    term: group.term,
    ...previewGpa(group.attempts, 'Semester GPA is unavailable because this course has multiple attempts in this semester.', 'Add course attempts for this semester.')
  })).sort((a, b) => a.academicYear - b.academicYear
    || (termOrder[previewNormalizeTerm(a.term)] ?? 3) - (termOrder[previewNormalizeTerm(b.term)] ?? 3)
    || a.term.localeCompare(b.term));
  const cgpa = previewGpa(programAttempts, 'CGPA is unavailable because the GU repeat-course rule is not confirmed and this course has multiple attempts.', 'Add at least one graded course result to calculate CGPA.');

  return {
    previewOnly: true,
    selfReported: true,
    profile: selectedProgram ? {
      programId: selectedProgram.id,
      programName: selectedProgram.name,
      facultyId: selectedProgram.facultyId,
      facultyName: faculty?.name || 'Synthetic Faculty',
      totalProgramCredits: null,
      targetGpa: null,
      verified: false
    } : null,
    programs: store.programs.map((program) => ({
      id: program.id,
      name: program.name,
      facultyId: program.facultyId,
      facultyName: store.faculties.find((f) => f.id === program.facultyId)?.name || 'Synthetic Faculty'
    })),
    courses,
    attempts: store.studentAttempts.map((item) => ({ ...item })),
    eligibility: {},
    termGpa,
    cgpa,
    gradeScale: 'Student-entered grades use the supplied GU grade-point scale; the record is not verified against university records.',
    gradeScaleTable: PREVIEW_GRADE_SCALE
  };
}

function mountPreviewBanner(isAdmin, onReset) {
  if (typeof document === 'undefined' || document.getElementById('guLocalPreviewBanner')) return;
  const bar = document.createElement('div');
  bar.id = 'guLocalPreviewBanner';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'Local prototype preview controls');
  bar.style.cssText = 'position:sticky;top:0;z-index:9999;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:9px 16px;background:#fef3c7;color:#5c3d00;border-bottom:2px solid #d4af37;font:600 13px/1.4 system-ui,sans-serif;';
  const otherHref = isAdmin ? '../dashboard.html?localPreview=1' : './admin/index.html?localPreview=1';
  const otherLabel = isAdmin ? 'Open Student Dashboard Preview' : 'Open Admin Curriculum Organizer Preview';
  const studyPlanHref = isAdmin ? '../student/academic-preview.html?academicDemo=1' : './student/academic-preview.html?academicDemo=1';
  bar.innerHTML = `
    <span><strong>Preview Only · Local Synthetic Fixture</strong> · In-memory data only. No backend requests, browser profile writes, database writes, or GitHub changes occur.</span>
    <span style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
      <a href="${otherHref}" style="color:#002147;text-decoration:underline;font-weight:700;">${otherLabel}</a>
      <a href="${studyPlanHref}" style="color:#002147;text-decoration:underline;font-weight:700;">Hierarchy Fixture</a>
      <button type="button" id="guResetLocalPreview" style="padding:5px 10px;border:1px solid #002147;border-radius:6px;background:#fff;color:#002147;font:700 12px/1.2 system-ui,sans-serif;cursor:pointer;">Reset demo data</button>
    </span>
  `;
  document.body?.prepend(bar);
  bar.querySelector('#guResetLocalPreview')?.addEventListener('click', onReset);
}

export function installLocalPreviewFixture() {
  if (!isLocalPreviewAllowed()) {
    throw new Error('Local preview mode is disabled unless accessed on localhost, 127.0.0.1, or ::1 with ?localPreview=1.');
  }
  if (window.__GU_LOCAL_PREVIEW_INSTALLED__) return { ok: true, mode: 'preview' };

  let store = createInitialStore();
  validatePreviewStore(store);

  window.__GU_LOCAL_PREVIEW_ACTIVE__ = true;
  window.__GU_LOCAL_PREVIEW_INSTALLED__ = true;
  window.__GU_API_BASE__ = `${window.location.origin}/api`;
  isolateBrowserStorage();

  const isAdminPage = window.location.pathname.includes('/admin');
  const params = new URLSearchParams(window.location.search);
  const activeRole = params.get('role') || (isAdminPage ? 'super_admin' : 'student');
  const activeUser = () => (activeRole === 'student' ? store.studentUser : store.adminUser);
  const originalFetch = window.fetch.bind(window);

  if (typeof XMLHttpRequest !== 'undefined' && !window.__GU_PREVIEW_XHR_GUARDED__) {
    const origOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function open(method, url, ...rest) {
      if (window.__GU_LOCAL_PREVIEW_ACTIVE__) {
        const parsed = new URL(String(url), window.location.href);
        if (parsed.origin !== window.location.origin || parsed.pathname.startsWith('/api')) {
          throw new Error('Blocked real API / external network request in local preview mode.');
        }
      }
      return origOpen.call(this, method, url, ...rest);
    };
    window.__GU_PREVIEW_XHR_GUARDED__ = true;
  }

  const installBanner = () => mountPreviewBanner(isAdminPage, () => {
    store = createInitialStore();
    validatePreviewStore(store);
    window.location.reload();
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installBanner, { once: true });
  else installBanner();

  window.fetch = async (input, init = {}) => {
    const rawUrl = typeof input === 'string' ? input : input.url;
    const url = new URL(rawUrl, window.location.href);

    if (url.origin !== window.location.origin) {
      throw new Error(`Blocked external network request in local preview mode: ${url.origin}`);
    }
    if (!url.pathname.startsWith('/api')) {
      return originalFetch(input, init);
    }

    const path = url.pathname.replace(/^\/api/, '') || '/';
    const method = String(init.method || 'GET').toUpperCase();
    const body = init.body && typeof init.body === 'string' ? JSON.parse(init.body || '{}') : {};

    await new Promise((resolve) => setTimeout(resolve, 25));

    if (method === 'GET' && path === '/status') return jsonResponse(200, { status: 'ok', previewOnly: true });
    if (method === 'GET' && path === '/auth/me') return jsonResponse(200, { user: activeUser(), previewOnly: true });
    if (method === 'POST' && path === '/auth/refresh') return jsonResponse(200, { user: activeUser(), previewOnly: true });
    if (method === 'POST' && path === '/auth/logout') return new Response(null, { status: 204 });

    if (method === 'GET' && path === '/dashboard') {
      const user = activeUser();
      return jsonResponse(200, {
        previewOnly: true,
        profile: user,
        notifications: store.notifications,
        recentActivity: store.auditLogs.slice(0, 6),
        catalog: {
          counts: {
            faculties: store.faculties.length,
            programs: store.programs.length,
            courses: store.programCourses.length,
            programCourses: store.programCourses.length,
            relationships: store.programCourses.reduce((sum, item) => sum + item.prerequisiteRelations.length, 0),
            hiddenRelationships: store.programCourses.reduce((sum, item) => sum + item.prerequisiteRelations.filter((r) => !r.visibleToStudents).length, 0)
          }
        },
        systemHealth: { backendStatus: 'green', databaseStatus: 'green' },
        userCounts: { users: 2, active_users: 2, suspended_users: 0 }
      });
    }

    if (method === 'POST' && path === '/notifications/read') {
      const target = store.notifications.find((n) => n.notification_key === body.notificationKey);
      if (target) target.read = true;
      return jsonResponse(200, { notification: { id: target?.notification_key || body.notificationKey }, previewOnly: true });
    }

    if (method === 'POST' && path === '/notifications/read-all') {
      store.notifications.forEach((n) => { n.read = true; });
      return jsonResponse(200, { updatedCount: store.notifications.length, notificationKeys: store.notifications.map((n) => n.notification_key), previewOnly: true });
    }

    if (method === 'PUT' && path === '/profile') {
      const user = activeUser();
      if (typeof body.name === 'string' && body.name.trim()) user.name = body.name.trim();
      if (typeof body.username === 'string' && body.username.trim()) user.username = body.username.trim();
      if (body.avatarKey) { user.avatarKey = body.avatarKey; user.avatarData = null; }
      if (body.avatarData !== undefined) {
        const rawAvatar = String(body.avatarData || '');
        if (rawAvatar && (!/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(rawAvatar) || new TextEncoder().encode(rawAvatar).length > PREVIEW_MAX_BYTES)) {
          return jsonResponse(400, { error: 'Avatar must be a JPG, PNG, or WebP image smaller than 1 MB.' });
        }
        user.avatarData = rawAvatar || null;
      }
      return jsonResponse(200, { user, previewOnly: true });
    }

    if (method === 'GET' && path === '/student/academic-progress') {
      const requested = url.searchParams.get('programId');
      return jsonResponse(200, buildStudentProgressResponse(store, requested));
    }

    if (method === 'POST' && path === '/student/academic-advisor') {
      const user = activeUser();
      if (user.role !== 'student') return jsonResponse(403, { error: 'Student account required.' });
      const message = typeof body.message === 'string' ? body.message.trim() : '';
      if (!message || message.length > 500) return jsonResponse(400, { error: 'Enter a question of 1 to 500 characters.' });
      const progress = buildStudentProgressResponse(store);
      if (/\b(cgpa|gpa|grade point)\b/i.test(message)) {
        return jsonResponse(200, { answer: previewProgressGpaAnswers(progress, message, body.semester), source: 'preview_student_academic_progress', previewOnly: true });
      }
      const normalized = message.toLowerCase();
      const course = progress.courses.find(item => normalized.includes(item.code.toLowerCase())
        || (item.name.length >= 4 && normalized.includes(item.name.toLowerCase())));
      if (course) {
        return jsonResponse(200, {
          answer: `${course.code} — ${course.name}: ${course.credits} credits, Year ${course.yearNo}, semester ${course.semesterNo}; ${course.isRequired ? 'required course' : 'elective in this synthetic curriculum'}. Preview data only; this does not confirm term offerings or registration eligibility.`,
          source: 'preview_program_curriculum', previewOnly: true
        });
      }
      if (/\b(elective|electives)\b/i.test(message)) {
        const electives = progress.courses.filter(item => !item.isRequired);
        return jsonResponse(200, {
          answer: electives.length
            ? `Synthetic electives in this program: ${electives.map(item => `${item.code} — ${item.name}`).join('; ')}. Confirm current offerings before registering.`
            : 'The synthetic curriculum contains no courses marked as electives.',
          source: 'preview_program_curriculum', previewOnly: true
        });
      }
      if (/\b(next|required courses|courses|register|graduat|finish)\b/i.test(message)) {
        const recorded = new Set(progress.attempts.filter(item => Number(item.programId) === Number(progress.profile?.programId))
          .map(item => Number(item.programCourseId)));
        const choices = progress.courses.filter(item => item.isRequired && !recorded.has(Number(item.id))
          && !(store.programCourses.find(courseItem => Number(courseItem.id) === Number(item.id))?.prerequisiteCourseIds || []).length);
        return jsonResponse(200, {
          answer: choices.length
            ? `Required courses with no prerequisite recorded in this synthetic catalog: ${choices.slice(0, 6).map(item => `${item.code} — ${item.name}`).join('; ')}. This does not confirm current offerings, registration limits, or a graduation date.`
            : 'The synthetic catalog and saved history do not identify a remaining required course with no prerequisite. Inspect the Study Plan Portal and confirm your plan with an advisor.',
          source: 'preview_program_curriculum', previewOnly: true
        });
      }
      return jsonResponse(200, {
        answer: `This is a local synthetic preview for ${progress.profile?.programName || 'your program'}. Ask about a course code or name, electives, next required courses, or GPA.`,
        source: 'preview_student_academic_profile', previewOnly: true
      });
    }

    if (method === 'PUT' && path === '/student/academic-progress') {
      const programId = Number(body.programId);
      const program = store.programs.find((item) => item.id === programId);
      if (!program) return jsonResponse(400, { error: 'Select an active program.' });
      if (!Array.isArray(body.attempts) || body.attempts.length > 500) {
        return jsonResponse(400, { error: 'Invalid academic progress payload.' });
      }
      const validGrades = new Set(['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'F']);
      for (const attempt of body.attempts) {
        if (!attempt || !validGrades.has(attempt.grade) || !Number.isInteger(attempt.academicYear) || attempt.academicYear < 2000 || attempt.academicYear > 2200 || !String(attempt.term || '').trim()) {
          return jsonResponse(400, { error: 'Invalid course attempt.' });
        }
      }
      store.selectedProgramId = programId;
      const retainedOther = store.studentAttempts.filter((item) => item.programId !== programId);
      const nextAttempts = body.attempts.map((attempt) => {
        const course = store.programCourses.find((c) => c.id === Number(attempt.programCourseId) && c.programId === programId);
        if (!course) throw new Error('Invalid course in preview.');
        return {
          id: attempt.id || `22222222-2222-4222-8222-${String(store.seq++).padStart(12, '0')}`,
          programId,
          programCourseId: course.id,
          code: course.code,
          courseName: course.name,
          credits: course.credits,
          grade: attempt.grade,
          academicYear: Number(attempt.academicYear),
          term: String(attempt.term || '').trim()
        };
      });
      store.studentAttempts = [...retainedOther, ...nextAttempts];
      return jsonResponse(200, buildStudentProgressResponse(store, programId));
    }

    if (method === 'GET' && path === '/catalog') {
      return jsonResponse(200, {
        previewOnly: true,
        faculties: store.faculties,
        programs: store.programs,
        programCourses: store.programCourses
      });
    }

    if (method === 'GET' && path === '/admin/dashboard') {
      const relationships = store.programCourses.reduce((sum, c) => sum + c.prerequisiteRelations.length, 0);
      const hiddenRelationships = store.programCourses.reduce((sum, c) => sum + c.prerequisiteRelations.filter((r) => !r.visibleToStudents).length, 0);
      const visibleRelationships = relationships - hiddenRelationships;
      const coursesWithoutPrerequisites = store.programCourses.filter((c) => c.prerequisiteRelations.length === 0).length;
      const requiredForSet = new Set(store.programCourses.flatMap((c) => c.prerequisiteCourseIds));
      const coursesWithoutRequiredFor = store.programCourses.filter((c) => !requiredForSet.has(c.id)).length;
      return jsonResponse(200, {
        previewOnly: true,
        counts: {
          faculties: store.faculties.length,
          programs: store.programs.length,
          courses: store.programCourses.length,
          programCourses: store.programCourses.length,
          relationships,
          hiddenRelationships,
          recycleBin: 0
        },
        todayActivity: store.auditLogs.length,
        analytics: {
          averagePrerequisites: (relationships / Math.max(1, store.programCourses.length)).toFixed(2),
          visibleRelationships,
          coursesWithoutPrerequisites,
          coursesWithoutRequiredFor,
          largestProgram: { name: 'Synthetic Physical Therapy Track', count: store.programCourses.filter((c) => c.programId === 10).length },
          smallestProgram: { name: 'Synthetic Biomedical Engineering', count: store.programCourses.filter((c) => c.programId === 11).length },
          mostConnectedCourse: { code: 'SYN101', count: 4 },
          averageCoursesPerSemester: '3.00',
          unusedCourses: 0
        },
        latestActivity: store.auditLogs.slice(0, 8)
      });
    }

    if (method === 'GET' && path === '/admin/audit-logs') return jsonResponse(200, store.auditLogs);
    if (method === 'GET' && path === '/admin/recycle-bin') return jsonResponse(200, []);
    if (method === 'GET' && path === '/admin/backups') return jsonResponse(200, []);
    if (method === 'GET' && path === '/admin/import/stages') return jsonResponse(200, []);
    if (method === 'GET' && path === '/admin/system-health') {
      return jsonResponse(200, { previewOnly: true, backendStatus: 'green', databaseStatus: 'green', renderApiStatus: 'green', supabaseStatus: 'green', migrationVersion: 'local-preview' });
    }
    if (method === 'GET' && path === '/admin/users') return jsonResponse(200, { users: [store.adminUser, store.studentUser] });
    if (method === 'GET' && path === '/admin/password-reset-requests') return jsonResponse(200, { requests: [] });
    if (method === 'GET' && path.startsWith('/admin/complaints')) return jsonResponse(200, { complaints: [], total: 0, page: { limit: 50, offset: 0, total: 0 } });
    if (method === 'GET' && path.startsWith('/admin/communications')) return jsonResponse(200, { communications: [], total: 0, page: { limit: 50, offset: 0, total: 0 } });
    if (method === 'GET' && path.startsWith('/admin/error-reports')) return jsonResponse(200, { reports: [], page: { limit: 25, offset: 0, total: 0 } });

    if (method === 'POST' && path === '/faculties') {
      const name = String(body.name || '').trim();
      if (name.length < 2) return jsonResponse(400, { error: 'Invalid faculty name' });
      const created = { id: store.nextId++, name, version: { updatedAt: isoStamp(store.seq++) }, previewOnly: true };
      store.faculties.push(created);
      return jsonResponse(201, created);
    }

    if (method === 'POST' && path === '/programs') {
      const name = String(body.name || '').trim();
      const facultyId = Number(body.facultyId);
      const durationYears = Number(body.durationYears);
      if (!facultyId || name.length < 2 || ![4, 5].includes(durationYears)) return jsonResponse(400, { error: 'Invalid program fields' });
      const created = { id: store.nextId++, facultyId, name, durationYears, version: { updatedAt: isoStamp(store.seq++) }, previewOnly: true };
      store.programs.push(created);
      return jsonResponse(201, created);
    }

    if (method === 'POST' && path === '/program-courses') {
      const program = store.programs.find((p) => p.id === Number(body.programId));
      if (!program) return jsonResponse(400, { error: 'Invalid programId' });
      const code = String(body.code || '').trim().toUpperCase();
      const name = String(body.name || '').trim();
      const yearNo = Number(body.yearNo);
      const semesterNo = Number(body.semesterNo);
      const credits = Number(body.credits);
      if (!code) return jsonResponse(400, { error: 'Invalid code' });
      if (name.length < 2) return jsonResponse(400, { error: 'Invalid name' });
      if (!Number.isInteger(yearNo) || yearNo < 1 || yearNo > 5) return jsonResponse(400, { error: 'Invalid yearNo' });
      if (!Number.isInteger(semesterNo) || semesterNo < 1 || semesterNo > 10) return jsonResponse(400, { error: 'Invalid semesterNo' });
      if (!Number.isInteger(credits) || credits < 0 || credits > 30) return jsonResponse(400, { error: 'Invalid credits' });
      if (store.programCourses.some((c) => c.code.toLowerCase() === code.toLowerCase() || c.name.toLowerCase() === name.toLowerCase())) {
        return jsonResponse(409, { error: 'This course already exists.' });
      }
      const prereqIds = Array.isArray(body.prerequisiteCourseIds) ? body.prerequisiteCourseIds.map(Number) : [];
      if (prereqIds.some((pid) => !store.programCourses.some((c) => c.id === pid && c.programId === program.id))) {
        return jsonResponse(400, { error: 'Prerequisites must be active courses in the same program.' });
      }
      const id = store.nextId++;
      const stamp = isoStamp(store.seq++);
      const created = {
        id,
        programId: program.id,
        facultyId: program.facultyId,
        courseId: id + 1000,
        code,
        name,
        yearNo,
        semesterNo,
        credits,
        isRequired: true,
        description: body.description || null,
        version: { updatedAt: stamp, relatedUpdatedAt: stamp },
        prerequisiteCourseIds: prereqIds,
        prerequisiteRelations: prereqIds.map((pid) => ({ id: store.seq++, courseId: id, prerequisiteCourseId: pid, visibleToStudents: true })),
        prerequisiteGroups: prereqIds.map((pid, idx) => ({ id: store.seq++, type: 'mandatory', label: 'Required prerequisite', position: idx, members: [{ courseId: pid, minimumGrade: null, position: 0 }] })),
        previewOnly: true
      };
      store.programCourses.push(created);
      store.auditLogs.unshift({
        id: store.seq++, created_at: new Date().toISOString(), action: 'Created Course (Preview Only)', entity: 'course', entity_id: id,
        actor_name: store.adminUser.name, category: 'catalog', outcome: 'success', request_id: 'preview', description: `Preview-only: created course ${code}`
      });
      return jsonResponse(201, created);
    }

    const courseMatch = path.match(/^\/program-courses\/(\d+)$/);
    if (courseMatch) {
      const id = Number(courseMatch[1]);
      const course = store.programCourses.find((c) => c.id === id);
      if (!course) return jsonResponse(404, { error: 'Program course not found' });
      if (method === 'PUT') {
        if (!body.expectedVersion || typeof body.expectedVersion !== 'object'
          || body.expectedVersion.updatedAt !== course.version.updatedAt
          || body.expectedVersion.relatedUpdatedAt !== course.version.relatedUpdatedAt) {
          return jsonResponse(409, { error: 'This record changed since you loaded it. Refresh the catalog, compare the latest values, then retry.', code: 'STALE_WRITE' });
        }
        if (body.yearNo !== undefined && (!Number.isInteger(body.yearNo) || body.yearNo < 1 || body.yearNo > 5)) {
          return jsonResponse(400, { error: 'Invalid yearNo' });
        }
        if (body.semesterNo !== undefined && (!Number.isInteger(body.semesterNo) || body.semesterNo < 1 || body.semesterNo > 10)) {
          return jsonResponse(400, { error: 'Invalid semesterNo' });
        }
        if (body.credits !== undefined && (!Number.isInteger(body.credits) || body.credits < 0 || body.credits > 30)) {
          return jsonResponse(400, { error: 'Invalid credits' });
        }
        if (body.code !== undefined && !String(body.code).trim()) return jsonResponse(400, { error: 'Invalid code' });
        if (body.name !== undefined && String(body.name).trim().length < 2) return jsonResponse(400, { error: 'Invalid name' });
        if (body.code !== undefined || body.name !== undefined) {
          const nextCode = (body.code ?? course.code).trim().toLowerCase();
          const nextName = (body.name ?? course.name).trim().toLowerCase();
          if (store.programCourses.some((c) => c.id !== id && (c.code.toLowerCase() === nextCode || c.name.toLowerCase() === nextName))) {
            return jsonResponse(409, { error: 'This course already exists.' });
          }
        }
        if (body.prerequisiteCourseIds !== undefined) {
          const nextIds = body.prerequisiteCourseIds.map(Number);
          const targetProgramId = Number(body.programId ?? course.programId);
          if (nextIds.includes(id) || nextIds.some((pid) => !store.programCourses.some((c) => c.id === pid && c.programId === targetProgramId))) {
            return jsonResponse(400, { error: 'Prerequisites must be active courses in the same program.' });
          }
          if (createsPrerequisiteCycle(store.programCourses, id, nextIds)) {
            return jsonResponse(400, { error: 'Prerequisite selection would create a cycle.' });
          }
        }
        const prevTerm = `Y${course.yearNo} S${course.semesterNo}`;
        if (body.programId !== undefined) course.programId = Number(body.programId);
        if (body.yearNo !== undefined) course.yearNo = Number(body.yearNo);
        if (body.semesterNo !== undefined) course.semesterNo = Number(body.semesterNo);
        if (body.code !== undefined) course.code = String(body.code).trim().toUpperCase();
        if (body.name !== undefined) course.name = String(body.name).trim();
        if (body.credits !== undefined) course.credits = Number(body.credits);
        if (body.description !== undefined) course.description = body.description;
        if (body.prerequisiteCourseIds !== undefined) {
          const ids = body.prerequisiteCourseIds.map(Number);
          const prevVis = new Map(course.prerequisiteRelations.map((r) => [Number(r.prerequisiteCourseId), r.visibleToStudents]));
          course.prerequisiteCourseIds = ids;
          course.prerequisiteRelations = ids.map((pid) => ({ id: store.seq++, courseId: id, prerequisiteCourseId: pid, visibleToStudents: prevVis.get(pid) ?? true }));
        }
        const nextStamp = isoStamp(store.seq++);
        course.version = { updatedAt: nextStamp, relatedUpdatedAt: nextStamp };
        store.auditLogs.unshift({
          id: store.seq++, created_at: new Date().toISOString(), action: 'Updated Course (Preview Only)', entity: 'course', entity_id: id,
          actor_name: store.adminUser.name, category: 'catalog', outcome: 'success', request_id: 'preview',
          description: `Preview-only: moved/updated ${course.code} (${prevTerm} -> Y${course.yearNo} S${course.semesterNo})`,
          old_values: { term: prevTerm }, new_values: { term: `Y${course.yearNo} S${course.semesterNo}` }
        });
        return jsonResponse(200, { ...course, previewOnly: true });
      }
      if (method === 'DELETE') {
        store.programCourses = store.programCourses.filter((c) => c.id !== id);
        return jsonResponse(200, { deleted: true, id, previewOnly: true });
      }
    }

    const impactMatch = path.match(/^\/program-courses\/(\d+)\/delete-impact$/);
    if (method === 'GET' && impactMatch) {
      const id = Number(impactMatch[1]);
      const course = store.programCourses.find((c) => c.id === id);
      if (!course) return jsonResponse(404, { error: 'Program course not found' });
      const requiredForLinks = store.programCourses
        .filter((other) => other.prerequisiteCourseIds.includes(id))
        .map((other) => ({ courseCode: other.code, prerequisiteCode: course.code }));
      return jsonResponse(200, { course, prerequisiteLinks: course.prerequisiteRelations, requiredForLinks, previewOnly: true });
    }

    return jsonResponse(200, { ok: true, previewOnly: true });
  };

  return { ok: true, mode: 'preview' };
}
