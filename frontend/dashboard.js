import { getApiCandidates, saveApiBase } from './shared/apiConfig.js';
import { portalPath, restoreSession, signOut, startInactivityTimeout } from './shared/session.js';
import { adminQuickAccessActions } from './shared/adminNavigation.js';

if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('localPreview')) {
  try {
    const { installLocalPreviewFixture } = await import('./shared/localPreviewFixture.js');
    const status = installLocalPreviewFixture();
    if (!status?.ok || window.__GU_LOCAL_PREVIEW_ACTIVE__ !== true) {
      throw new Error('Local preview fixture did not activate.');
    }
  } catch (error) {
    try {
      const mod = await import('./shared/localPreviewFixture.js');
      mod.renderLocalPreviewFatalError(error?.message || 'Local preview failed to initialize.', 'dashboardLoadingOverlay');
    } catch {
      const overlay = document.getElementById('dashboardLoadingOverlay');
      if (overlay) overlay.hidden = true;
      document.body.innerHTML = '<main role="alert" style="max-width:640px;margin:48px auto;padding:24px;border:2px solid #b42318;border-radius:12px;background:#fff;font:16px/1.5 system-ui,sans-serif;"><h1>Local Preview Unavailable</h1><p>Preview fixture failed to load and did not fall back to a real API.</p></main>';
    }
    throw error;
  }
}

const avatars = ['👨🏻‍🎓', '👨🏽‍💼', '👨🏿‍🏫', '👩🏻‍🎓', '👩🏽‍💼', '👩🏿‍🏫'];
const labels = { student: 'Student', regular_admin: 'Academic Administrator', super_admin: 'Super Admin' };
const GRADE_OPTIONS = ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'F'];
const STANDARD_TERMS = ['Fall', 'Spring', 'Summer'];
const SAFE_AVATAR_DATA_URL = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/i;
const MAX_AVATAR_FILE_BYTES = 700 * 1024;
const MAX_AVATAR_DATA_URL_BYTES = 1024 * 1024;
const isPreviewMode = () => typeof window !== 'undefined' && window.__GU_LOCAL_PREVIEW_ACTIVE__ === true;
const prefersReducedMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
const escapeHtml = (value = '') => String(value).replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
const date = value => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : 'Not available';
let user = await restoreSession();
if (user?.unavailable) {
  document.body.innerHTML = '<main role="alert" class="auth-unavailable"><h1>Dashboard temporarily unavailable</h1><p>Your session could not be verified because the API is unreachable. Reconnect and reload. No authentication decision has been made.</p><button type="button" onclick="location.reload()">Try again</button></main>';
  throw new Error('Session verification unavailable.');
}
if (!user) { location.replace('./index.html'); throw new Error('Dashboard session is not valid.'); }
if (user.role === 'regular_admin' || user.role === 'super_admin') window.__GU_ADMIN_ROLE__ = user.role;
startInactivityTimeout(user, './index.html');
let dashboardData;

async function api(path, options = {}) {
  let lastError;
  const method = String(options.method || 'GET').toUpperCase();
  const safeToTryAnotherBase = ['GET', 'HEAD', 'OPTIONS'].includes(method);
  for (const base of getApiCandidates()) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const response = await fetch(`${base}${path}`, { credentials: 'include', headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(options.headers || {}) }, ...options, signal: controller.signal });
      const data = response.status === 204 ? null : await response.json().catch(() => ({}));
      if (!response.ok) { const error = new Error(data?.error || 'Request failed.'); error.status = response.status; error.code = data?.code; error.requestId = data?.requestId || response.headers.get('x-request-id'); if (response.status === 401) void signOut('./index.html', { sessionExpiredRole: user.role }); throw error; }
      saveApiBase(base);
      return data;
    } catch (error) {
      lastError = error;
      if (!safeToTryAnotherBase || error.status || controller.signal.aborted) {
        if (controller.signal.aborted) { error.code = 'REQUEST_TIMEOUT'; error.message = `${method} request timed out. Check your connection before trying again.`; }
        throw error;
      }
    } finally { clearTimeout(timeout); }
  }
  throw lastError;
}

function isValidAvatarDataUrl(value) {
  return typeof value === 'string'
    && SAFE_AVATAR_DATA_URL.test(value)
    && new TextEncoder().encode(value).length <= MAX_AVATAR_DATA_URL_BYTES;
}

function avatar(profile) {
  const safeData = isValidAvatarDataUrl(profile.avatarData) ? profile.avatarData : '';
  return safeData
    ? `<img class="avatar custom-image" src="${escapeHtml(safeData)}" alt="Custom avatar for ${escapeHtml(profile.name)}">`
    : `<span class="avatar" aria-label="Selected avatar">${avatars[Number((profile.avatarKey || 'avatar-1').split('-')[1]) - 1] || avatars[0]}</span>`;
}

function actions(role) {
  const student = [
    ['Open study plan', portalPath('student')],
    ['Browse courses', `${portalPath('student')}#programs`],
    ['Academic progress', '#academic-progress'],
    ['Notifications', '#notifications'],
    ['Profile settings', 'data:profile'],
    ['Reset password', './student-password-reset-request.html']
  ];
  return role === 'student' ? student : adminQuickAccessActions(role, portalPath('admin'), portalPath('student')) || [];
}

function card(title, body, extra = '', id = '') { return `<section${id ? ` id="${id}"` : ''} class="dash-card ${extra}"><h2>${title}</h2>${body}</section>`; }
function metrics(counts = {}) { return `<div class="metric-grid">${[['Faculties', counts.faculties], ['Programs', counts.programs], ['Courses', counts.courses], ['Program courses', counts.programCourses], ['Relationships', counts.relationships], ['Hidden relations', counts.hiddenRelationships]].map(([k, v]) => `<div><strong>${v ?? 0}</strong><span>${k}</span></div>`).join('')}</div>`; }

function render(data) {
  dashboardData = data;
  user = data.profile;
  const welcome = user.role === 'student'
    ? `Welcome back, ${escapeHtml(user.name)}.`
    : user.role === 'regular_admin'
      ? `Welcome back, ${escapeHtml(user.name)}. Here's today's academic administration overview.`
      : `Welcome back, ${escapeHtml(user.name)}. Here's your system overview.`;
  document.getElementById('identity-header').innerHTML = `${avatar(user)}<div><p class="role-label">${labels[user.role]}</p><h1>${escapeHtml(user.name)}</h1><p>@${escapeHtml(user.username || 'username')} · <span class="status">${escapeHtml(user.status)}</span></p>${user.studentId ? `<p>Student ID: ${escapeHtml(user.studentId)}</p>` : ''}</div><button id="edit-profile" class="button secondary">Profile</button>`;
  const unread = data.notifications.filter(n => !n.read).length;
  document.getElementById('notification-count').hidden = !unread;
  document.getElementById('notification-count').textContent = unread;
  const noticeList = data.notifications.length ? `<div id="notification-feedback" class="notification-feedback" role="status" aria-live="polite" tabindex="-1"></div>${unread ? '<button class="button secondary mark-all-notifications" data-notification-action="all">Mark all shown as read</button>' : ''}<ul class="activity-list">${data.notifications.map(n => `<li class="notification-item${n.read ? '' : ' unread'}" ${n.notification_key ? `data-notification-key="${escapeHtml(n.notification_key)}"` : ''}><strong>${escapeHtml(n.title)}</strong><span>${escapeHtml(n.description)}</span><time>${date(n.timestamp)}</time><span class="notification-status">${n.read ? 'Read' : 'Unread'}</span>${!n.read && n.notification_key ? `<button class="button secondary mark-notification-read" data-notification-action="one" data-notification-key="${escapeHtml(n.notification_key)}">Mark as read</button>` : ''}</li>`).join('')}</ul>` : '<p class="empty">No stored notifications yet.</p>';
  const recent = data.recentActivity.length ? `<ul class="activity-list">${data.recentActivity.map(a => `<li><strong>${escapeHtml(a.action)}</strong><span>${escapeHtml(a.description || '')}</span><time>${date(a.created_at)}</time></li>`).join('')}</ul>` : '<p class="empty">No recorded activity yet.</p>';
  const quick = `<div class="quick-grid">${actions(user.role).map(([label, href]) => href === 'data:profile'
    ? `<button type="button" class="quick-action" data-dashboard-action="profile">${label}<span aria-hidden="true">→</span></button>`
    : `<a href="${href}" class="quick-action">${label}<span aria-hidden="true">→</span></a>`).join('')}</div>`;
  const resetHref = user.role === 'student' ? './student-password-reset-request.html' : './password-reset-request.html';
  const security = `<dl class="security-list"><div><dt>Email</dt><dd>${escapeHtml(user.email)}</dd></div><div><dt>Username</dt><dd>@${escapeHtml(user.username || '')}</dd></div><div><dt>Account status</dt><dd>${escapeHtml(user.status)}</dd></div><div><dt>Last login</dt><dd>${date(user.lastLogin)}</dd></div><div><dt>Password last changed</dt><dd>${date(user.passwordChangedAt)}</dd></div></dl><div class="inline-actions"><a class="button secondary" href="${resetHref}">Change Password</a><button id="security-sign-out" class="button danger">Sign Out</button></div>`;
  const progress = user.role === 'student' ? card('My academic progress', '<p class="muted">Loading your saved study plan…</p>', 'academic-progress-card', 'academic-progress') : '';
  const advisor = user.role === 'student' ? card('Academic course assistant', `<p class="muted">Ask about your program courses, prerequisites, electives, or recommended next courses. Answers use your saved program, active catalog, and self-reported history.</p>
    <div id="advisor-messages" class="advisor-messages" aria-live="polite" aria-relevant="additions text"><p class="advisor-message advisor-message--assistant">Hi ${escapeHtml(user.name.split(' ')[0] || 'there')}. Ask me about a course, your prerequisites, electives, or what to consider next.</p></div>
    <div class="advisor-prompts" aria-label="Suggested questions"><button type="button" class="button secondary" data-advisor-prompt="Which required courses can I take next?">Next courses</button><button type="button" class="button secondary" data-advisor-prompt="What electives are in my program?">Electives</button><button type="button" class="button secondary" data-advisor-prompt="Can you estimate my CGPA?">CGPA</button></div>
    <form id="advisor-form" class="advisor-form"><label class="visually-hidden" for="advisor-question">Ask about your academic plan</label><input id="advisor-question" name="message" maxlength="500" autocomplete="off" placeholder="Ask about a course or your curriculum" required><button class="button primary" type="submit">Ask</button></form>
    <p id="advisor-note" class="advisor-note">Your saved program and course history are self-reported. The assistant can’t confirm term offerings, registration limits, official CGPA, or graduation eligibility.</p><a class="button secondary" href="${portalPath('student')}">Open Study Plan</a>`, 'academic-advisor-card', 'academic-advisor') : '';
  const system = user.role === 'super_admin' ? card('System Health', `<p><strong>${escapeHtml(data.systemHealth?.backendStatus || 'Unknown')}</strong> backend · <strong>${escapeHtml(data.systemHealth?.databaseStatus || 'Unknown')}</strong> database</p>${data.userCounts ? `<p class="muted">${data.userCounts.users} users · ${data.userCounts.active_users} active · ${data.userCounts.suspended_users} suspended</p>` : ''}`) : '';
  const overview = user.role === 'student' ? '' : card(user.role === 'super_admin' ? 'Full System Overview' : 'Academic Catalog Overview', metrics(data.catalog?.counts));
  document.getElementById('dashboard-content').innerHTML = `<section class="welcome"><p class="role-label">Dashboard</p><h2>${welcome}</h2></section>${overview}${card('Quick Access', quick)}${progress}${advisor}${card('Notifications', `<div id="notifications">${noticeList}</div>`)}${card('Recent Activity', recent)}${system}${card('Account & Security', security)}`;
  document.getElementById('edit-profile').addEventListener('click', openProfile);
  document.getElementById('security-sign-out').addEventListener('click', logout);
  document.getElementById('notification-button').addEventListener('click', () => document.getElementById('notifications').scrollIntoView({ behavior: 'smooth' }));
  document.querySelector('[data-dashboard-action="profile"]')?.addEventListener('click', openProfile);
  if (user.role === 'student') {
    initializeAcademicAdvisor();
    loadAcademicProgress();
  }
}

function initializeAcademicAdvisor() {
  const form = document.getElementById('advisor-form');
  const input = document.getElementById('advisor-question');
  const messages = document.getElementById('advisor-messages');
  if (!form || !input || !messages) return;

  const addMessage = (text, speaker) => {
    const item = document.createElement('p');
    item.className = `advisor-message advisor-message--${speaker}`;
    item.textContent = text;
    messages.append(item);
    messages.scrollTop = messages.scrollHeight;
  };

  document.querySelectorAll('[data-advisor-prompt]').forEach(button => button.addEventListener('click', () => {
    input.value = button.dataset.advisorPrompt || '';
    form.requestSubmit();
  }));

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const message = input.value.trim();
    if (!message || form.dataset.sending === 'true') return;
    form.dataset.sending = 'true';
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    input.value = '';
    addMessage(message, 'student');
    try {
      if (hasUnsavedAcademicChanges) {
        addMessage('Save your academic progress first. I answer from saved records, so unsaved edits are not included yet.', 'assistant');
        return;
      }
      const semester = academicState?.termGpa?.find(item => gpaTermKey(item) === selectedGpaTermKey);
      const result = await api('/student/academic-advisor', {
        method: 'POST',
        body: JSON.stringify({
          message,
          ...(semester ? { semester: { academicYear: Number(semester.academicYear), term: semester.term } } : {})
        })
      });
      addMessage(result.answer || 'I could not prepare an answer from the current curriculum data.', 'assistant');
    } catch (error) {
      addMessage(`${error.message} Your question was not answered. Please try again later.`, 'assistant');
    } finally {
      form.dataset.sending = 'false';
      submit.disabled = false;
      input.focus();
    }
  });
}

let academicState;
const inProgressByProgram = new Map();
let trackerState = { status: 'all', search: '' };
let hasUnsavedAcademicChanges = false;
let selectedGpaTermKey = '';

function normalizeTermLabel(value) {
  const trimmed = String(value || '').trim();
  return STANDARD_TERMS.find(term => term.toLowerCase() === trimmed.toLowerCase()) || trimmed;
}

function gpaTermKey(item) {
  return encodeURIComponent(`${Number(item.academicYear)}\u0000${normalizeTermLabel(item.term).toLowerCase()}`);
}

function recognizedTerm(item) {
  return STANDARD_TERMS.includes(normalizeTermLabel(item.term));
}

function gradeOptionsHtml() {
  const scale = Array.isArray(academicState.gradeScaleTable) ? academicState.gradeScaleTable : null;
  const options = scale?.length ? scale.map(item => ({
    grade: item.grade,
    label: `${item.grade} — ${item.description} · ${Number(item.points).toFixed(1)} points`
  })) : GRADE_OPTIONS.map(grade => ({ grade, label: grade === 'F' ? 'F — Fail · 0.0 points' : grade }));
  return options.map(item => `<option value="${escapeHtml(item.grade)}">${escapeHtml(item.label)}</option>`).join('');
}

function gradeRangeLabel(scale, index) {
  const item = scale[index];
  if (!item) return '';
  if (item.grade === 'F') return `Less than ${item.minimumPercent}%`;
  const nextHigher = scale[index - 1]?.minimumPercent;
  return nextHigher == null
    ? `${item.minimumPercent}% and above`
    : `${item.minimumPercent}% to less than ${nextHigher}%`;
}

function gradeForMarks(value) {
  if (value === '' || !Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 100) return null;
  return (academicState.gradeScaleTable || []).find(item => Number(value) >= Number(item.minimumPercent))?.grade || null;
}

function currentCalendarTerm(date = new Date()) {
  const month = date.getMonth();
  if (month <= 4) return 'Spring';
  if (month <= 7) return 'Summer';
  return 'Fall';
}

function readInProgressSet(programId) {
  const key = Number(programId || 0);
  if (!key) return new Set();
  if (inProgressByProgram.has(key)) return inProgressByProgram.get(key);
  if (isPreviewMode()) {
    const set = new Set();
    inProgressByProgram.set(key, set);
    return set;
  }
  try {
    const raw = sessionStorage.getItem(`gu_in_progress_${user?.id || 'anon'}_${key}`);
    const parsed = raw ? JSON.parse(raw) : [];
    const set = new Set(Array.isArray(parsed) ? parsed.map(Number) : []);
    inProgressByProgram.set(key, set);
    return set;
  } catch {
    const set = new Set();
    inProgressByProgram.set(key, set);
    return set;
  }
}

function writeInProgressSet(programId, set) {
  const key = Number(programId || 0);
  if (!key) return;
  inProgressByProgram.set(key, set);
  if (isPreviewMode()) return;
  try {
    sessionStorage.setItem(`gu_in_progress_${user?.id || 'anon'}_${key}`, JSON.stringify([...set]));
  } catch { /* ignore storage quota errors */ }
}

function classifyProgramCourse(course, history = [], inProgressIds = new Set()) {
  const courseId = Number(course.id);
  const latest = history.at(-1);
  if (history.length > 0) {
    if (latest?.grade === 'F') {
      return {
        status: 'failed',
        badge: 'Failed · Retake required',
        detail: history.length > 1
          ? `Attempts: ${history.map(item => item.grade).join(' → ')} · Failed - F - Retake required`
          : `Failed - F - Retake required (${latest.academicYear} ${latest.term})`
      };
    }
    if (history.length > 1) {
      return {
        status: 'retake',
        badge: `Retake recorded · ${latest.grade}`,
        detail: `Attempts: ${history.map(item => item.grade).join(' → ')} · repeat policy unconfirmed`
      };
    }
    return {
      status: 'passed',
      badge: `Passed · ${latest.grade}`,
      detail: `Completed · ${latest.grade} (${latest.academicYear} ${latest.term})`
    };
  }
  if (inProgressIds.has(courseId)) {
    return {
      status: 'in_progress',
      badge: 'In progress',
      detail: 'Current term only — not completed and does not satisfy prerequisites'
    };
  }
  return {
    status: 'not_completed',
    badge: 'Not yet completed',
    detail: 'No saved grade recorded yet'
  };
}

async function loadAcademicProgress() {
  const root = document.querySelector('.academic-progress-card'); if (!root) return;
  try {
    academicState = await api('/student/academic-progress');
    hasUnsavedAcademicChanges = false;
    renderAcademicProgress(root);
  } catch (error) {
    root.innerHTML = `<h2>My academic progress</h2><p class="error">${escapeHtml(error.message)}</p>`;
  }
}

function renderAcademicProgress(root) {
  const selected = Number(academicState.profile?.programId || 0);
  const selectedProgram = academicState.programs.find(program => Number(program.id) === selected);
  const programOptions = academicState.programs.map(program => `<option value="${program.id}" ${Number(program.id) === selected ? 'selected' : ''}>${escapeHtml(program.name)} · ${escapeHtml(program.facultyName)}</option>`).join('');
  const courses = academicState.courses.map(course => `<option value="${course.id}">${escapeHtml(course.code)} — ${escapeHtml(course.name)} (${course.credits} credits)</option>`).join('');
  const attempts = academicState.attempts.filter(attempt => Number(attempt.programId) === selected);
  const attemptsByCourse = new Map();
  for (const attempt of attempts) {
    const id = Number(attempt.programCourseId);
    const history = attemptsByCourse.get(id) || [];
    history.push(attempt);
    attemptsByCourse.set(id, history);
  }
  const inProgressIds = readInProgressSet(selected);
  for (const courseId of [...inProgressIds]) {
    if (attemptsByCourse.has(courseId)) inProgressIds.delete(courseId);
  }
  writeInProgressSet(selected, inProgressIds);

  const classifiedCourses = academicState.courses.map(course => {
    const history = attemptsByCourse.get(Number(course.id)) || [];
    return { ...course, history, classification: classifyProgramCourse(course, history, inProgressIds) };
  });
  const passedCourses = classifiedCourses.filter(item => item.classification.status === 'passed');
  const retakeCourses = classifiedCourses.filter(item => item.classification.status === 'retake');
  const failedCourses = classifiedCourses.filter(item => item.classification.status === 'failed');
  const inProgressCourses = classifiedCourses.filter(item => item.classification.status === 'in_progress');
  const notCompletedCourses = classifiedCourses.filter(item => item.classification.status === 'not_completed');

  const passedCount = passedCourses.length;
  const retakeCount = retakeCourses.length;
  const failedCount = failedCourses.length;
  const inProgressCount = inProgressCourses.length;
  const notCompletedCount = notCompletedCourses.length;
  const totalProgramCourses = classifiedCourses.length;
  const passedPercent = totalProgramCourses ? Math.round((passedCount / totalProgramCourses) * 100) : 0;
  const termResults = Array.isArray(academicState.termGpa) ? academicState.termGpa : [];
  const latestRecognizedTerm = [...termResults].filter(recognizedTerm).at(-1);
  if (!termResults.some(item => gpaTermKey(item) === selectedGpaTermKey)) {
    selectedGpaTermKey = latestRecognizedTerm ? gpaTermKey(latestRecognizedTerm) : '';
  }
  const selectedGpa = termResults.find(item => gpaTermKey(item) === selectedGpaTermKey) || null;
  const termOptions = termResults.map(item => `<option value="${escapeHtml(gpaTermKey(item))}" ${gpaTermKey(item) === selectedGpaTermKey ? 'selected' : ''}>${escapeHtml(normalizeTermLabel(item.term))} ${escapeHtml(item.academicYear)}${recognizedTerm(item) ? '' : ' · saved custom term'}</option>`).join('');
  const gpaMetric = result => result?.available
    ? `<strong class="academic-gpa-value">${Number(result.value).toFixed(2)}</strong><span>${Number(result.attemptedCredits)} attempted credits · ${Number.isFinite(Number(result.qualityPoints)) ? Number(result.qualityPoints).toFixed(2) : '—'} quality points</span>`
    : `<strong class="academic-gpa-unavailable">Unavailable</strong><span>${escapeHtml(result?.reason || 'Add saved graded results to calculate this value.')}</span>`;

  const profileStepsComplete = [selected > 0, attempts.length > 0].filter(Boolean).length;
  const profilePercent = Math.round(profileStepsComplete / 2 * 100);
  const inProgressStorageNotice = isPreviewMode()
    ? 'In-progress courses stay in browser memory for this local preview only and clear on reload or reset. They never count as passed and never satisfy prerequisites.'
    : 'In-progress courses are stored temporarily in this browser tab session (sessionStorage) and clear when you close the tab or sign out. They are not saved to your academic record, never count as passed, and never satisfy prerequisites.';

  const nextActionCopy = !selected
    ? 'Choose your program to load its course list and begin recording results.'
    : hasUnsavedAcademicChanges
      ? 'You have unsaved changes. Review your course history and choose Save changes below.'
      : failedCount > 0
        ? `${failedCount} course${failedCount === 1 ? '' : 's'} marked Failed - F - Retake required (${failedCourses.slice(0, 3).map(c => escapeHtml(c.code)).join(', ')}). Log a retake attempt below or inspect prerequisite chains in the Study Plan Portal.`
        : inProgressCount > 0
          ? `${inProgressCount} course${inProgressCount === 1 ? '' : 's'} marked In progress (temporary — not counted as completed). Enter final grades only after results are officially posted.`
          : totalProgramCourses > 0 && passedCount === totalProgramCourses
            ? 'All listed program courses have a single saved passing attempt (self-reported). Keep your history updated if anything changes.'
            : 'Use the course list below to mark in-progress courses, add a saved result, or browse prerequisite chains in the Study Plan Portal.';

  const visibleTrackerCourses = classifiedCourses.filter(course => {
    const matchesStatus = trackerState.status === 'all'
      || (trackerState.status === 'passed' && (course.classification.status === 'passed' || course.classification.status === 'retake'))
      || course.classification.status === trackerState.status;
    const q = trackerState.search.trim().toLowerCase();
    const matchesQuery = !q || `${course.code} ${course.name}`.toLowerCase().includes(q);
    return matchesStatus && matchesQuery;
  });

  root.innerHTML = `<h2>My academic progress</h2>
    <p class="future-note">Your academic history is self-reported and is not an official university record. Courses marked in progress or without a grade are never counted as completed.</p>
    <form id="academic-progress-form">
      <fieldset class="academic-profile-settings"><legend>Your study plan</legend>
        <div class="academic-setup-progress">
          <div><strong>Academic profile setup</strong><span>${profileStepsComplete} of 2 tasks complete</span></div>
          <progress max="2" value="${profileStepsComplete}" aria-label="${profileStepsComplete} of 2 profile setup tasks complete"></progress>
          <p>This indicator tracks profile setup only. Your self-reported history is not an official university record.</p>
        </div>
        <label>Program<select name="programId" required><option value="">Choose your program</option>${programOptions}</select></label>
        <p class="academic-profile-faculty">Faculty <strong>${escapeHtml(selectedProgram?.facultyName || academicState.profile?.facultyName || 'Choose a program')}</strong></p>
      </fieldset>

      <section class="academic-task-grid" aria-label="Academic profile tasks">
        <article class="academic-task-card"><strong>Choose or confirm your program</strong><p>${selectedProgram ? escapeHtml(selectedProgram.facultyName) + ' - ' + escapeHtml(selectedProgram.name) : 'Select your faculty and program; you can edit these later.'}</p><button class="button secondary" type="button" data-focus-program>Choose or edit program</button><span>${selected ? 'Complete' : 'Next'}</span></article>
        <article class="academic-task-card"><strong>Record courses and retakes</strong><p>${attempts.length} saved attempts · ${passedCount} passed${retakeCount ? ` · ${retakeCount} retake pending policy` : ''} · ${failedCount} failed · ${inProgressCount} in progress</p><button class="button secondary" type="button" data-open-result ${selected ? '' : 'disabled'}>Add a result</button><span>${attempts.length ? 'Complete' : 'Next'}</span></article>
        <article class="academic-task-card"><strong>Save changes</strong><p>Review your program and course history, then use the single Save changes action below.</p><span>${profileStepsComplete === 2 && !hasUnsavedAcademicChanges ? 'Complete' : hasUnsavedAcademicChanges ? 'Unsaved edits' : 'Remaining'}</span></article>
      </section>

      <section class="academic-progress-overview" aria-label="Course completion overview">
        <div class="academic-progress-heading">
          <div>
            <span class="eyebrow">COURSE COMPLETION OVERVIEW</span>
            <h3>${escapeHtml(selectedProgram?.name || 'Choose a program to begin')}</h3>
            <p class="academic-progress-caveat">Completed count reflects single passing self-reported attempts; retakes with multiple attempts remain flagged until repeat rules are verified.</p>
          </div>
          <span class="progress-orbit" style="--progress-value:${totalProgramCourses ? passedPercent : profilePercent}%" aria-label="${totalProgramCourses ? `${passedPercent}% of program courses with a single passing attempt` : `${profilePercent}% profile setup complete`}"><span>${totalProgramCourses ? `${passedPercent}%` : `${profilePercent}%`}</span></span>
        </div>
        ${totalProgramCourses ? `<div class="academic-progress-track"><progress max="${totalProgramCourses}" value="${passedCount}" aria-label="${passedCount} of ${totalProgramCourses} courses recorded as passed"></progress><div class="academic-progress-numbers"><span><strong>${passedCount}</strong> of ${totalProgramCourses} courses passed${retakeCount ? ` (+ ${retakeCount} retake pending repeat policy)` : ''}</span><span><strong>${notCompletedCount}</strong> not yet completed</span></div></div>` : ''}
        <div class="academic-status-pills" role="group" aria-label="Filter courses by completion status">
          <button type="button" class="status-pill${trackerState.status === 'all' ? ' is-active' : ''}" data-tracker-status="all" aria-pressed="${trackerState.status === 'all'}"><strong>${totalProgramCourses}</strong><span>All courses</span></button>
          <button type="button" class="status-pill status-pill--passed${trackerState.status === 'passed' ? ' is-active' : ''}" data-tracker-status="passed" aria-pressed="${trackerState.status === 'passed'}"><strong>${passedCount}</strong><span>Passed${retakeCount ? ` (+${retakeCount} retake)` : ''}</span></button>
          <button type="button" class="status-pill status-pill--failed${trackerState.status === 'failed' ? ' is-active' : ''}" data-tracker-status="failed" aria-pressed="${trackerState.status === 'failed'}"><strong>${failedCount}</strong><span>Failed · Retake</span></button>
          <button type="button" class="status-pill status-pill--progress${trackerState.status === 'in_progress' ? ' is-active' : ''}" data-tracker-status="in_progress" aria-pressed="${trackerState.status === 'in_progress'}"><strong>${inProgressCount}</strong><span>In progress</span></button>
          <button type="button" class="status-pill status-pill--remaining${trackerState.status === 'not_completed' ? ' is-active' : ''}" data-tracker-status="not_completed" aria-pressed="${trackerState.status === 'not_completed'}"><strong>${notCompletedCount}</strong><span>Not completed</span></button>
        </div>
        <div class="academic-next-steps" role="note">
          <div>
            <strong>What you can do next</strong>
            <p>${nextActionCopy}</p>
          </div>
          <div class="academic-next-actions">
            <a class="button secondary" href="${portalPath('student')}">Open Study Plan</a>
          </div>
        </div>
      </section>

      <section class="academic-gpa-panel" aria-label="Self-reported GPA calculations">
        <div class="academic-gpa-heading"><div><span class="eyebrow">PLANNING ESTIMATES</span><h3>GPA overview</h3></div><p>${hasUnsavedAcademicChanges ? 'These values reflect your saved records. Save changes to refresh them.' : 'Based on grades and credits you entered. These are not official university results.'}</p></div>
        <div class="academic-gpa-grid">
          <article class="academic-gpa-card"><h4>Current CGPA</h4>${gpaMetric(academicState.cgpa)}</article>
          <article class="academic-gpa-card academic-gpa-card--term"><div><h4>Semester GPA</h4><label for="gpa-semester-select">Saved semester</label><select id="gpa-semester-select" data-gpa-semester ${termOptions ? '' : 'disabled'}><option value="">${termOptions ? 'Select a semester' : 'No saved semester results'}</option>${termOptions}</select></div><div class="academic-gpa-result" data-gpa-result>${selectedGpa ? gpaMetric(selectedGpa) : '<strong class="academic-gpa-unavailable">Select a semester</strong><span>Only saved graded results are included. In-progress courses are excluded.</span>'}</div></article>
        </div>
        <details class="academic-grade-scale"><summary>View grading scale</summary><div class="academic-grade-scale-grid">${(academicState.gradeScaleTable || []).map((item, index, scale) => `<span><strong>${escapeHtml(item.grade)}</strong> · ${escapeHtml(gradeRangeLabel(scale, index))} · ${Number(item.points).toFixed(1)} points · ${escapeHtml(item.description)}</span>`).join('')}</div></details>
      </section>

      <section class="academic-course-tracker" aria-label="Program course completion tracker">
        <div class="tracker-header">
          <div>
            <h3>Program courses &amp; completion status</h3>
            <p class="muted">${escapeHtml(inProgressStorageNotice)}</p>
          </div>
          <label class="tracker-search-label">Find course
            <input type="search" data-tracker-search placeholder="Code or course name" value="${escapeHtml(trackerState.search)}">
          </label>
        </div>
        <div class="tracker-course-list" aria-live="polite">
          ${selected === 0
            ? '<p class="empty">Choose a program above to see your curriculum courses and track completion.</p>'
            : visibleTrackerCourses.length
              ? visibleTrackerCourses.map(course => {
                const { status, badge, detail } = course.classification;
                const termText = course.yearNo && course.semesterNo ? `Y${course.yearNo} S${course.semesterNo} · ` : '';
                const canToggleInProgress = status === 'not_completed' || status === 'in_progress';
                const actionLabel = status === 'failed' ? 'Log retake' : status === 'in_progress' ? 'Enter final grade' : status === 'not_completed' ? 'Log result' : 'Add retake';
                return `<article class="tracker-course-row" data-course-status="${escapeHtml(status)}">
                  <div class="tracker-course-main">
                    <div class="tracker-course-title">
                      <span class="tracker-code">${escapeHtml(course.code)}</span>
                      <strong>${escapeHtml(course.name)}</strong>
                      <span class="tracker-meta">${escapeHtml(termText)}${escapeHtml(course.credits)} credits</span>
                    </div>
                    <p class="tracker-course-detail">${escapeHtml(detail)}</p>
                  </div>
                  <div class="tracker-course-actions">
                    <span class="completion-badge completion-badge--${escapeHtml(status)}">${escapeHtml(badge)}</span>
                    ${canToggleInProgress ? `<button type="button" class="button secondary" data-toggle-in-progress="${escapeHtml(course.id)}">${status === 'in_progress' ? 'Clear in-progress' : 'Mark in progress'}</button>` : ''}
                    <button type="button" class="button secondary" data-open-course="${escapeHtml(course.id)}" data-entry-mode="${status === 'failed' || status === 'passed' || status === 'retake' ? 'retake' : 'add'}">${actionLabel}</button>
                  </div>
                </article>`;
              }).join('')
              : '<p class="empty">No courses match the active status filter or search query.</p>'}
        </div>
      </section>

      <section class="academic-history">
        <h3>Your saved attempt history</h3>
        <p>Each result is saved by course, grade, year, and term. Retakes are kept as separate attempts.</p>
        <div class="academic-history-controls">
          <label>Search attempts<input type="search" data-history-search placeholder="Filter by code or course name"></label>
          <label>Outcome<select data-history-filter><option value="all">All attempts</option><option value="passed">Passed (A+–D)</option><option value="failed">Failed (F · Retake)</option></select></label>
        </div>
        <div class="academic-attempt-list">${attempts.map((attempt, index) => {
          const isFailed = attempt.grade === 'F';
          return `<div class="academic-attempt-row" data-outcome="${isFailed ? 'failed' : 'passed'}" data-code="${escapeHtml(attempt.code.toLowerCase())}" data-name="${escapeHtml(attempt.courseName.toLowerCase())}">
            <span><strong>${escapeHtml(attempt.code)}</strong> · ${escapeHtml(attempt.courseName)} — ${escapeHtml(isFailed ? 'Failed - F - Retake required' : attempt.grade)}, ${escapeHtml(attempt.academicYear)} ${escapeHtml(attempt.term)}</span>
            <button type="button" class="button secondary" data-edit-attempt="${index}" aria-label="Edit ${escapeHtml(attempt.code)} ${escapeHtml(attempt.grade)} result">Edit</button>
            <button type="button" class="button secondary" data-open-course="${escapeHtml(attempt.programCourseId)}" data-entry-mode="retake" aria-label="Add retake for ${escapeHtml(attempt.code)}">Retake</button>
            <button type="button" class="button secondary" data-remove-attempt="${index}" aria-label="Remove ${escapeHtml(attempt.code)} ${escapeHtml(attempt.grade)} result">Remove</button>
          </div>`;
        }).join('') || '<p class="empty">No saved attempts yet. Add your first course result below.</p>'}</div>
      </section>

      <div class="academic-save-bar"><p class="academic-progress-message" role="status" aria-live="polite">${hasUnsavedAcademicChanges ? 'You have unsaved changes. Choose Save changes when ready.' : 'Your changes are saved only after you choose Save changes.'}</p><button class="button primary" type="submit">Save changes</button></div>
    </form>

    <dialog class="academic-result-dialog" data-result-dialog aria-labelledby="academic-result-title"><form data-result-form>
      <div class="academic-result-heading"><div><span class="eyebrow">COURSE HISTORY</span><h3 id="academic-result-title">Add a result</h3></div><button class="icon-button" type="button" data-result-cancel aria-label="Close result form">Close</button></div>
      <p class="muted">Use the final grade on your record, or enter a mark percentage to map it using the supplied GU scale. The letter grade is saved.</p>
      <label>Course<select name="programCourseId" required><option value="">Choose a course</option>${courses}</select></label>
      <label>Letter grade<select name="grade" required><option value="">Choose a grade</option>${gradeOptionsHtml()}<option value="__in_progress">In progress (not included in GPA)</option></select></label>
      <label>Marks (%) <span class="muted">optional</span><input name="marksPercent" type="number" min="0" max="100" step="0.01" inputmode="decimal" aria-describedby="marks-grade-message"></label>
      <p id="marks-grade-message" class="academic-result-message" role="status" aria-live="polite">Marks are converted to a letter grade; only the grade is saved.</p>
      <div class="academic-result-fields"><label>Calendar year<input name="academicYear" type="number" min="2000" max="2200" value="${new Date().getFullYear()}" required></label><label>Term<select name="term" required>${[...STANDARD_TERMS, ...new Set(attempts.map(item => normalizeTermLabel(item.term)).filter(term => !STANDARD_TERMS.includes(term)))].map(term => `<option value="${escapeHtml(term)}" ${term === currentCalendarTerm() ? 'selected' : ''}>${escapeHtml(STANDARD_TERMS.includes(term) ? term : `${term} (saved term)`)}</option>`).join('')}</select></label></div>
      <p class="academic-result-error" data-result-error role="alert"></p>
      <div class="dialog-actions"><button class="button secondary" type="button" data-result-cancel>Cancel</button><button class="button primary" type="submit" data-result-submit>Add to history</button></div>
    </form></dialog>
  `;

  const form = root.querySelector('#academic-progress-form');
  const resultDialog = root.querySelector('[data-result-dialog]');
  const resultForm = root.querySelector('[data-result-form]');
  let editingAttemptIndex = null;
  root.querySelector('[data-focus-program]')?.addEventListener('click', () => form.elements.programId.focus());

  const openResultDialog = ({ courseId = '', attemptIndex = null, mode = 'add' } = {}) => {
    if (!selected) return;
    editingAttemptIndex = attemptIndex;
    resultForm.reset();
    resultForm.elements.programCourseId.value = courseId ? String(courseId) : '';
    resultForm.elements.academicYear.value = String(new Date().getFullYear());
    resultForm.elements.term.value = currentCalendarTerm();
    resultForm.querySelector('[data-result-error]').textContent = '';
    resultForm.querySelector('#marks-grade-message').textContent = 'Marks are converted to a letter grade; only the grade is saved.';
    if (attemptIndex !== null) {
      const attempt = academicState.attempts.filter(item => Number(item.programId) === selected)[attemptIndex];
      if (!attempt) return;
      resultForm.elements.programCourseId.value = String(attempt.programCourseId);
      resultForm.elements.grade.value = attempt.grade;
      resultForm.elements.academicYear.value = String(attempt.academicYear);
      resultForm.elements.term.value = normalizeTermLabel(attempt.term);
      resultForm.querySelector('#academic-result-title').textContent = 'Edit course result';
      resultForm.querySelector('[data-result-submit]').textContent = 'Update history';
    } else {
      resultForm.querySelector('#academic-result-title').textContent = mode === 'retake' ? 'Add retake result' : 'Add a result';
      resultForm.querySelector('[data-result-submit]').textContent = mode === 'retake' ? 'Add retake to history' : 'Add to history';
    }
    resultDialog.showModal();
    resultForm.elements.programCourseId.focus();
  };

  resultForm.addEventListener('input', event => {
    if (event.target.name !== 'marksPercent') return;
    const grade = gradeForMarks(event.target.value);
    resultForm.elements.grade.value = grade || '';
    resultForm.querySelector('#marks-grade-message').textContent = grade
      ? `${event.target.value}% maps to ${grade} (${(academicState.gradeScaleTable || []).find(item => item.grade === grade)?.points ?? '—'} GPA points). The letter grade is saved.`
      : 'Enter a percentage from 0 to 100 to map it to a letter grade.';
  });
  resultForm.elements.grade.addEventListener('change', () => {
    resultForm.elements.marksPercent.value = '';
    resultForm.querySelector('#marks-grade-message').textContent = 'Marks are converted to a letter grade; only the grade is saved.';
  });
  resultForm.addEventListener('submit', event => {
    event.preventDefault();
    if (!resultForm.reportValidity()) return;
    const error = resultForm.querySelector('[data-result-error]');
    const courseId = Number(resultForm.elements.programCourseId.value);
    const course = academicState.courses.find(item => Number(item.id) === courseId);
    const year = Number(resultForm.elements.academicYear.value);
    const term = normalizeTermLabel(resultForm.elements.term.value);
    const grade = resultForm.elements.grade.value;
    if (!course || !Number.isInteger(year) || year < 2000 || year > 2200 || !term) {
      error.textContent = 'Choose a course, valid calendar year, and term.';
      return;
    }
    if (grade === '__in_progress') {
      const set = readInProgressSet(selected);
      set.add(courseId);
      writeInProgressSet(selected, set);
      if (editingAttemptIndex !== null) {
        const selectedAttempts = academicState.attempts.filter(item => Number(item.programId) === selected);
        const removed = selectedAttempts.splice(editingAttemptIndex, 1);
        academicState.attempts = [...academicState.attempts.filter(item => Number(item.programId) !== selected), ...selectedAttempts];
        if (removed[0]?.id) hasUnsavedAcademicChanges = true;
      }
      resultDialog.close();
      renderAcademicProgress(root);
      return;
    }
    const nextAttempt = {
      ...(editingAttemptIndex !== null ? { id: academicState.attempts.filter(item => Number(item.programId) === selected)[editingAttemptIndex]?.id } : {}),
      programId: selected,
      programCourseId: courseId,
      code: course.code,
      courseName: course.name,
      credits: Number(course.credits),
      grade,
      academicYear: year,
      term
    };
    const selectedAttempts = academicState.attempts.filter(item => Number(item.programId) === selected);
    if (editingAttemptIndex !== null) selectedAttempts.splice(editingAttemptIndex, 1, nextAttempt);
    else selectedAttempts.push(nextAttempt);
    academicState.attempts = [...academicState.attempts.filter(item => Number(item.programId) !== selected), ...selectedAttempts];
    const inProgress = readInProgressSet(selected);
    inProgress.delete(courseId);
    writeInProgressSet(selected, inProgress);
    hasUnsavedAcademicChanges = true;
    resultDialog.close();
    renderAcademicProgress(root);
    root.querySelector('.academic-progress-message').textContent = 'Result added to your unsaved history. Choose Save changes to keep it.';
  });
  resultForm.querySelectorAll('[data-result-cancel]').forEach(button => button.addEventListener('click', () => resultDialog.close()));
  root.querySelectorAll('[data-open-result]').forEach(button => button.addEventListener('click', () => openResultDialog()));

  const filterHistory = () => {
    const query = root.querySelector('[data-history-search]')?.value.trim().toLowerCase() || '';
    const outcome = root.querySelector('[data-history-filter]')?.value || 'all';
    root.querySelectorAll('.academic-attempt-row[data-code]').forEach(row => {
      const matchesText = !query || row.dataset.code.includes(query) || row.dataset.name.includes(query);
      const matchesOutcome = outcome === 'all' || row.dataset.outcome === outcome;
      row.hidden = !(matchesText && matchesOutcome);
    });
  };
  root.querySelectorAll('[data-history-search],[data-history-filter]').forEach(control => control.addEventListener('input', filterHistory));

  root.querySelector('[data-tracker-search]')?.addEventListener('input', event => {
    trackerState.search = event.target.value;
    const cursorPos = event.target.selectionStart;
    renderAcademicProgress(root);
    const nextSearch = root.querySelector('[data-tracker-search]');
    if (nextSearch) {
      nextSearch.focus();
      if (typeof cursorPos === 'number') nextSearch.setSelectionRange(cursorPos, cursorPos);
    }
  });

  form.addEventListener('input', event => {
    if (event.target.matches('[data-tracker-search],[data-history-search],[data-history-filter],[data-gpa-semester]')) return;
    const complete = [Boolean(Number(form.elements.programId.value)), academicState.attempts.some(item => Number(item.programId) === Number(form.elements.programId.value))].filter(Boolean).length;
    const progress = form.querySelector('.academic-setup-progress progress');
    const count = form.querySelector('.academic-setup-progress span');
    if (progress) { progress.value = complete; progress.setAttribute('aria-label', `${complete} of 2 profile setup tasks selected`); }
    if (count) count.textContent = `${complete} of 2 tasks selected`;
  });

  form.querySelector('[data-gpa-semester]')?.addEventListener('change', event => {
    selectedGpaTermKey = event.target.value;
    const item = termResults.find(result => gpaTermKey(result) === selectedGpaTermKey);
    const result = form.querySelector('[data-gpa-result]');
    result.innerHTML = item ? gpaMetric(item) : '<strong class="academic-gpa-unavailable">Select a semester</strong><span>Only saved graded results are included. In-progress courses are excluded.</span>';
  });

  form.addEventListener('click', event => {
    const statusButton = event.target.closest('[data-tracker-status]');
    if (statusButton) {
      trackerState.status = statusButton.dataset.trackerStatus;
      renderAcademicProgress(root);
      return;
    }

    const toggleInProgress = event.target.closest('[data-toggle-in-progress]');
    if (toggleInProgress) {
      const courseId = Number(toggleInProgress.dataset.toggleInProgress);
      const set = readInProgressSet(selected);
      if (set.has(courseId)) set.delete(courseId);
      else set.add(courseId);
      writeInProgressSet(selected, set);
      renderAcademicProgress(root);
      const msg = root.querySelector('.academic-progress-message');
      if (msg) msg.textContent = set.has(courseId) ? 'Course marked in progress for the current term (not counted as completed).' : 'Course removed from in-progress list.';
      return;
    }

    const openResult = event.target.closest('[data-open-result]');
    if (openResult) {
      openResultDialog();
      return;
    }

    const openCourseResult = event.target.closest('[data-open-course]');
    if (openCourseResult) {
      openResultDialog({ courseId: openCourseResult.dataset.openCourse, mode: openCourseResult.dataset.entryMode || 'add' });
      return;
    }

    const editAttempt = event.target.closest('[data-edit-attempt]');
    if (editAttempt) {
      openResultDialog({ attemptIndex: Number(editAttempt.dataset.editAttempt), mode: 'edit' });
      return;
    }

    const remove = event.target.closest('[data-remove-attempt]');
    if (remove) {
      const rows = attempts.slice();
      rows.splice(Number(remove.dataset.removeAttempt), 1);
      academicState.attempts = [...academicState.attempts.filter(item => Number(item.programId) !== selected), ...rows];
      hasUnsavedAcademicChanges = true;
      renderAcademicProgress(root);
      return;
    }

  });

  form.addEventListener('change', event => {
    if (event.target.name === 'programId') {
      const programId = Number(event.target.value);
      const previousProgramId = Number(academicState.profile?.programId || 0);
      if (hasUnsavedAcademicChanges && programId !== previousProgramId
        && !window.confirm('Discard unsaved edits before changing programs?')) {
        event.target.value = String(previousProgramId || '');
        return;
      }
      const program = academicState.programs.find(item => Number(item.id) === programId);
      academicState.profile = program ? { programId, programName: program.name, verified: false } : null;
      trackerState = { status: 'all', search: '' };
      hasUnsavedAcademicChanges = true;
      form.querySelector('.academic-progress-message').textContent = 'Program selection changed. Choose Save changes to keep it.';
      loadAcademicProgressForProgram(root, programId);
    }
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const message = form.querySelector('.academic-progress-message');
    const button = form.querySelector('button[type="submit"]');
    const programId = Number(form.elements.programId.value);
    const submitted = academicState.attempts.filter(item => Number(item.programId) === programId).map(({ id, programCourseId, grade, academicYear, term }) => ({ ...(id ? { id } : {}), programCourseId, grade, academicYear, term }));
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    message.textContent = 'Saving your academic profile and progress…';
    try {
      const saved = await api('/student/academic-progress', { method: 'PUT', body: JSON.stringify({ programId, attempts: submitted }) });
      academicState = saved;
      hasUnsavedAcademicChanges = false;
      renderAcademicProgress(root);
      root.querySelector('.academic-progress-message').textContent = 'Saved. Your profile and course history can be updated whenever you need.';
      root.querySelector('.academic-save-bar')?.classList.add('is-saved');
    } catch (error) {
      message.textContent = `${error.message} Your previous saved information is unchanged.`;
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  });
}

async function loadAcademicProgressForProgram(root, programId) {
  try {
    if (!programId) {
      academicState.profile = null;
      academicState.courses = [];
      academicState.termGpa = [];
      academicState.cgpa = { available: false, reason: 'Choose a program and save graded course results to calculate CGPA.' };
      renderAcademicProgress(root);
      return;
    }
    academicState = await api(`/student/academic-progress?programId=${encodeURIComponent(programId)}`);
    renderAcademicProgress(root);
  } catch (error) {
    root.querySelector('.academic-progress-message').textContent = error.message;
  }
}

function applyReadState(keys) {
  const readKeys = new Set(keys);
  for (const notification of dashboardData.notifications) if (readKeys.has(notification.notification_key)) notification.read = true;
  for (const row of document.querySelectorAll('#notifications li[data-notification-key]')) {
    if (!readKeys.has(row.dataset.notificationKey)) continue;
    row.classList.remove('unread');
    const status = row.querySelector('.notification-status'); if (status) status.textContent = 'Read';
    row.querySelector('[data-notification-action="one"]')?.remove();
  }
  const unread = dashboardData.notifications.filter(notification => !notification.read).length;
  const badge = document.getElementById('notification-count'); badge.hidden = !unread; badge.textContent = unread;
  if (!unread) document.querySelector('[data-notification-action="all"]')?.remove();
}

document.getElementById('dashboard-content').addEventListener('click', async event => {
  const button = event.target.closest('[data-notification-action]'); if (!button) return;
  const action = button.dataset.notificationAction; button.disabled = true;
  const feedback = document.getElementById('notification-feedback'); if (feedback) feedback.textContent = '';
  try {
    if (action === 'one') {
      const result = await api('/notifications/read', { method: 'POST', body: JSON.stringify({ notificationKey: button.dataset.notificationKey }) });
      applyReadState([result.notification.id]);
      const status = document.getElementById('notification-feedback'); status.textContent = 'Notification marked as read.'; status.focus();
    } else {
      const result = await api('/notifications/read-all', { method: 'POST', body: '{}' });
      applyReadState(result.notificationKeys);
      const status = document.getElementById('notification-feedback'); status.textContent = `${result.updatedCount} notification${result.updatedCount === 1 ? '' : 's'} marked as read.`; status.focus();
    }
  } catch (error) {
    button.disabled = false;
    const status = document.getElementById('notification-feedback'); if (status) status.textContent = `${error.message} Your unread notification state has not been changed on this screen.`;
  }
});

function openProfile() {
  const form = document.getElementById('profile-form');
  form.name.value = user.name;
  form.username.value = user.username || '';
  const upload = document.getElementById('avatar-upload');
  if (upload) upload.value = '';
  document.getElementById('avatar-options').innerHTML = avatars.map((icon, i) => `<label class="avatar-choice"><input type="radio" name="avatarKey" value="avatar-${i + 1}" ${user.avatarKey === `avatar-${i + 1}` ? 'checked' : ''}><span>${icon}</span><b>${i < 3 ? 'Masc.' : 'Fem.'} ${i % 3 + 1}</b></label>`).join('');
  document.getElementById('profile-error').textContent = '';
  document.getElementById('profile-dialog').showModal();
}

document.getElementById('profile-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    const payload = { name: form.name.value, username: form.username.value, avatarKey: new FormData(form).get('avatarKey') };
    const file = document.getElementById('avatar-upload').files[0];
    if (file) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Custom avatar must be a JPG, PNG, or WebP image.');
      if (file.size > MAX_AVATAR_FILE_BYTES) throw new Error('Custom avatar must be smaller than 700 KB.');
      const dataUrl = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); });
      if (!isValidAvatarDataUrl(dataUrl)) throw new Error('Avatar must be a JPG, PNG, or WebP image smaller than 1 MB.');
      payload.avatarData = dataUrl;
    }
    const response = await api('/profile', { method: 'PUT', body: JSON.stringify(payload) });
    user = response.user;
    document.getElementById('profile-dialog').close();
    render(await api('/dashboard'));
  } catch (error) {
    document.getElementById('profile-error').textContent = error.message;
  }
});

document.getElementById('close-profile').addEventListener('click', () => document.getElementById('profile-dialog').close());
document.getElementById('cancel-profile').addEventListener('click', () => document.getElementById('profile-dialog').close());
document.getElementById('remove-avatar').addEventListener('click', async () => {
  try {
    await api('/profile', { method: 'PUT', body: JSON.stringify({ avatarData: '' }) });
    document.getElementById('profile-dialog').close();
    render(await api('/dashboard'));
  } catch (error) {
    document.getElementById('profile-error').textContent = error.message;
  }
});

async function logout() { await signOut('./index.html'); }
document.getElementById('sign-out').addEventListener('click', logout);
try { render(await api('/dashboard')); } catch (error) { document.getElementById('dashboard-content').innerHTML = `<p class="error">${escapeHtml(error.message)}</p>`; }
finally { const overlay = document.getElementById('dashboardLoadingOverlay'); if (overlay) overlay.hidden = true; }
