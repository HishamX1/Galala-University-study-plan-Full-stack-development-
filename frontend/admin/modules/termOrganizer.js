import { escapeHtml } from '../../shared/dom.js';
import { request } from './apiClient.js';
import { setMessage, withButtonBusy } from './adminDom.js';
import { loadRelations } from './dataLoader.js';
import { loadAdminOps } from './adminOps.js';
import { prerequisiteRelationItems } from './prerequisites.js';
import { cache } from './state.js';

const ORDER_STORAGE_PREFIX = 'gu_admin_term_order_';
const previewTermOrder = new Map();
let selectedProgramId = 0;
let lastMovedCourseId = null;
let draggingCourseId = null;
let organizerBound = false;

function isPreviewMode() {
  return typeof window !== 'undefined' && window.__GU_LOCAL_PREVIEW_ACTIVE__ === true;
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function orderStorageKey(programId, yearNo, semesterNo) {
  return `${ORDER_STORAGE_PREFIX}${programId}_y${yearNo}_s${semesterNo}`;
}

function readTermOrder(programId, yearNo, semesterNo) {
  const key = orderStorageKey(programId, yearNo, semesterNo);
  if (isPreviewMode()) {
    return previewTermOrder.get(key) || [];
  }
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(Number) : [];
  } catch {
    return [];
  }
}

function writeTermOrder(programId, yearNo, semesterNo, orderedIds) {
  const key = orderStorageKey(programId, yearNo, semesterNo);
  const cleanIds = orderedIds.map(Number);
  if (isPreviewMode()) {
    previewTermOrder.set(key, cleanIds);
    return;
  }
  try {
    localStorage.setItem(key, JSON.stringify(cleanIds));
  } catch { /* ignore storage quota errors */ }
}

function sortCoursesInTerm(courses, programId, yearNo, semesterNo) {
  const saved = readTermOrder(programId, yearNo, semesterNo);
  const rank = new Map(saved.map((id, index) => [Number(id), index]));
  return [...courses].sort((left, right) => {
    const lRank = rank.has(Number(left.id)) ? rank.get(Number(left.id)) : Number.MAX_SAFE_INTEGER;
    const rRank = rank.has(Number(right.id)) ? rank.get(Number(right.id)) : Number.MAX_SAFE_INTEGER;
    if (lRank !== rRank) return lRank - rRank;
    return String(left.code).localeCompare(String(right.code), undefined, { numeric: true });
  });
}

function termBucketsForProgram(program, programCourses) {
  const years = Math.max(1, Number(program?.durationYears || 4));
  const extraSemesters = new Set([1, 2]);
  for (const course of programCourses) {
    if (Number(course.semesterNo) > 0) extraSemesters.add(Number(course.semesterNo));
  }
  const semesters = [...extraSemesters].sort((a, b) => a - b);
  const buckets = [];
  for (let yearNo = 1; yearNo <= years; yearNo += 1) {
    for (const semesterNo of semesters) {
      if (semesterNo > 2 && !programCourses.some(c => Number(c.yearNo) === yearNo && Number(c.semesterNo) === semesterNo)) continue;
      buckets.push({ yearNo, semesterNo, label: `Year ${yearNo} · Semester ${semesterNo}` });
    }
  }
  return buckets;
}

function termCompare(left, right) {
  return (Number(left.yearNo) * 100 + Number(left.semesterNo)) - (Number(right.yearNo) * 100 + Number(right.semesterNo));
}

function prerequisiteSequencingAlerts(course) {
  const relations = prerequisiteRelationItems(course);
  const alerts = [];
  for (const rel of relations) {
    const prereq = rel.prerequisite;
    if (!prereq) continue;
    if (termCompare(prereq, course) >= 0) {
      alerts.push(`${prereq.code} (Y${prereq.yearNo} S${prereq.semesterNo})`);
    }
  }
  return alerts;
}

function announceOrganizer(text) {
  const region = document.getElementById('termOrganizerStatus');
  if (region) region.textContent = text;
}

function animateFlipCards(board, previousPositions, movedId) {
  if (!board || prefersReducedMotion()) return;
  board.querySelectorAll('.term-course-card[data-term-course-id]').forEach((card) => {
    const id = Number(card.dataset.termCourseId);
    const prev = previousPositions.get(id);
    const next = card.getBoundingClientRect();
    if (prev && typeof card.animate === 'function') {
      const dx = prev.left - next.left;
      const dy = prev.top - next.top;
      if (dx || dy) {
        card.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
          { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
        );
      }
    }
    if (movedId && id === Number(movedId)) {
      card.classList.add('is-moved-flash');
      setTimeout(() => card.classList.remove('is-moved-flash'), 900);
    }
  });
}

function captureCardRects(board) {
  const map = new Map();
  if (!board) return map;
  board.querySelectorAll('.term-course-card[data-term-course-id]').forEach((card) => {
    map.set(Number(card.dataset.termCourseId), card.getBoundingClientRect());
  });
  return map;
}

async function moveCourseToTerm(courseId, targetYear, targetSemester, triggerEl = null) {
  const course = cache.programCourses.find((item) => Number(item.id) === Number(courseId));
  if (!course) return;
  const yearNo = Number(targetYear);
  const semesterNo = Number(targetSemester);
  if (Number(course.yearNo) === yearNo && Number(course.semesterNo) === semesterNo) return;

  if (!course.version?.updatedAt || !course.version?.relatedUpdatedAt) {
    const msg = `Refresh the catalog before moving ${course.code} so version checks remain valid.`;
    setMessage('error', msg);
    announceOrganizer(msg);
    return;
  }

  const board = document.getElementById('termOrganizerBoard');
  const previousPositions = captureCardRects(board);

  const runMove = async () => {
    setMessage('progress', `Moving ${course.code} to Year ${yearNo} · Semester ${semesterNo}…`);
    let persisted = false;
    try {
      await request(`/program-courses/${course.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          yearNo,
          semesterNo,
          expectedVersion: course.version
        })
      });
      persisted = true;
      lastMovedCourseId = Number(course.id);
      await loadRelations();
      await loadAdminOps();
      const updatedBoard = document.getElementById('termOrganizerBoard');
      animateFlipCards(updatedBoard, previousPositions, lastMovedCourseId);
      const updatedCard = updatedBoard?.querySelector(`.term-course-card[data-term-course-id="${lastMovedCourseId}"]`);
      updatedCard?.focus();
      const msg = isPreviewMode()
        ? `Moved ${course.code} to Year ${yearNo} · Semester ${semesterNo} (preview only — stored in memory, not persisted).`
        : `Moved ${course.code} to Year ${yearNo} · Semester ${semesterNo} and saved to catalog.`;
      setMessage('success', msg);
      announceOrganizer(msg);
    } catch (error) {
      if (persisted) {
        const msg = isPreviewMode()
          ? `Moved ${course.code} (preview only), but refreshing the view failed: ${error.message}`
          : `Saved ${course.code} to Year ${yearNo} · Semester ${semesterNo}, but refreshing the catalog failed: ${error.message}`;
        setMessage('error', msg);
        announceOrganizer(msg);
        return;
      }
      if (error.code === 'STALE_WRITE') {
        await loadRelations().catch(() => {});
        await loadAdminOps().catch(() => {});
        const msg = `${course.code} changed on the server while you were organizing. The latest catalog was reloaded.`;
        setMessage('error', msg);
        announceOrganizer(msg);
      } else {
        setMessage('error', error.message);
        announceOrganizer(error.message);
      }
    }
  };

  if (triggerEl && triggerEl.tagName === 'BUTTON') {
    await withButtonBusy(triggerEl, runMove);
  } else {
    await runMove();
  }
}

function reorderCourseWithinTerm(courseId, directionOrTargetId) {
  const course = cache.programCourses.find((item) => Number(item.id) === Number(courseId));
  if (!course) return;
  const programId = Number(course.programId);
  const yearNo = Number(course.yearNo);
  const semesterNo = Number(course.semesterNo);
  const termCourses = sortCoursesInTerm(
    cache.programCourses.filter(c => Number(c.programId) === programId && Number(c.yearNo) === yearNo && Number(c.semesterNo) === semesterNo),
    programId,
    yearNo,
    semesterNo
  );
  const ids = termCourses.map(c => Number(c.id));
  const fromIndex = ids.indexOf(Number(courseId));
  if (fromIndex === -1) return;

  let toIndex = fromIndex;
  if (directionOrTargetId === 'up') toIndex = Math.max(0, fromIndex - 1);
  else if (directionOrTargetId === 'down') toIndex = Math.min(ids.length - 1, fromIndex + 1);
  else toIndex = ids.indexOf(Number(directionOrTargetId));

  if (toIndex === -1 || toIndex === fromIndex) return;

  const board = document.getElementById('termOrganizerBoard');
  const previousPositions = captureCardRects(board);
  const [moved] = ids.splice(fromIndex, 1);
  ids.splice(toIndex, 0, moved);
  writeTermOrder(programId, yearNo, semesterNo, ids);
  lastMovedCourseId = Number(courseId);
  renderTermOrganizer();
  const updatedBoard = document.getElementById('termOrganizerBoard');
  animateFlipCards(updatedBoard, previousPositions, lastMovedCourseId);
  const updatedCard = updatedBoard?.querySelector(`.term-course-card[data-term-course-id="${lastMovedCourseId}"]`);
  updatedCard?.focus();
  const scopeNote = isPreviewMode() ? 'preview only — in-memory order' : 'local browser display sequence only; cross-term moves save to catalog';
  announceOrganizer(`Reordered ${course.code} to position ${toIndex + 1} of ${ids.length} in Year ${yearNo} · Semester ${semesterNo} (${scopeNote}).`);
}

export function renderTermOrganizer() {
  const select = document.getElementById('organizerProgram');
  const board = document.getElementById('termOrganizerBoard');
  if (!select || !board) return;

  const programs = cache.programs || [];
  if (!programs.length) {
    select.innerHTML = '<option value="">No active programs</option>';
    board.innerHTML = '<p class="empty-state">Create a faculty and program first to organize courses by term.</p>';
    return;
  }

  if (!selectedProgramId || !programs.some(p => Number(p.id) === Number(selectedProgramId))) {
    selectedProgramId = Number(programs[0].id);
  }

  select.innerHTML = programs
    .map(p => `<option value="${escapeHtml(p.id)}" ${Number(p.id) === Number(selectedProgramId) ? 'selected' : ''}>${escapeHtml(p.name)}</option>`)
    .join('');

  const program = programs.find(p => Number(p.id) === Number(selectedProgramId));
  const programCourses = cache.programCourses.filter(c => Number(c.programId) === Number(selectedProgramId));
  const buckets = termBucketsForProgram(program, programCourses);
  const termOptionMarkup = (currentYear, currentSemester) => buckets
    .map(b => `<option value="${escapeHtml(b.yearNo)}:${escapeHtml(b.semesterNo)}" ${b.yearNo === currentYear && b.semesterNo === currentSemester ? 'selected' : ''}>${escapeHtml(b.label)}</option>`)
    .join('');

  board.innerHTML = buckets.map((bucket, bucketIndex) => {
    const rawCourses = programCourses.filter(c => Number(c.yearNo) === bucket.yearNo && Number(c.semesterNo) === bucket.semesterNo);
    const courses = sortCoursesInTerm(rawCourses, selectedProgramId, bucket.yearNo, bucket.semesterNo);
    const totalCredits = courses.reduce((sum, c) => sum + Number(c.credits || 0), 0);
    const prevBucket = bucketIndex > 0 ? buckets[bucketIndex - 1] : null;
    const nextBucket = bucketIndex < buckets.length - 1 ? buckets[bucketIndex + 1] : null;

    return `<section class="term-column" data-term-year="${escapeHtml(bucket.yearNo)}" data-term-semester="${escapeHtml(bucket.semesterNo)}" aria-label="${escapeHtml(bucket.label)}">
      <header class="term-column-header">
        <div>
          <h4>${escapeHtml(bucket.label)}</h4>
          <span class="term-column-meta">${courses.length} course${courses.length === 1 ? '' : 's'} · ${totalCredits} cr</span>
        </div>
        <button type="button" class="secondary term-add-btn" data-add-in-term="${escapeHtml(bucket.yearNo)}:${escapeHtml(bucket.semesterNo)}" aria-label="Add course in ${escapeHtml(bucket.label)}">+ Add here</button>
      </header>
      <div class="term-course-list">
        ${courses.length ? courses.map((course, index) => {
          const prereqs = prerequisiteRelationItems(course);
          const hiddenCount = prereqs.filter(r => !r.visibleToStudents).length;
          const alerts = prerequisiteSequencingAlerts(course);
          return `<article class="term-course-card" draggable="true" tabindex="0" data-term-course-id="${escapeHtml(course.id)}" aria-label="${escapeHtml(course.code)} ${escapeHtml(course.name)}, ${escapeHtml(course.credits)} credits in ${escapeHtml(bucket.label)}. Use Alt+Arrow keys or card buttons to reorder or move terms.">
            <div class="term-card-top">
              <span class="term-card-code">${escapeHtml(course.code)}</span>
              <span class="term-card-credits">${escapeHtml(course.credits)} cr</span>
            </div>
            <strong class="term-card-title">${escapeHtml(course.name)}</strong>
            <div class="term-card-badges">
              <span class="term-badge">${prereqs.length} prereq${hiddenCount ? ` · ${hiddenCount} hidden` : ''}</span>
              ${alerts.length ? `<span class="term-badge term-badge--warn" title="Prerequisite placed in same or later term">⚠ Prereq: ${escapeHtml(alerts.join(', '))}</span>` : ''}
            </div>
            <div class="term-card-controls">
              <div class="term-step-buttons" role="group" aria-label="Keyboard reorder and move controls for ${escapeHtml(course.code)}">
                <button type="button" class="secondary" data-reorder-course="up" data-course-id="${escapeHtml(course.id)}" ${index === 0 ? 'disabled' : ''} aria-label="Move ${escapeHtml(course.code)} earlier in term" title="Move up (Alt+Up)">↑</button>
                <button type="button" class="secondary" data-reorder-course="down" data-course-id="${escapeHtml(course.id)}" ${index === courses.length - 1 ? 'disabled' : ''} aria-label="Move ${escapeHtml(course.code)} later in term" title="Move down (Alt+Down)">↓</button>
                <button type="button" class="secondary" data-step-term="prev" data-course-id="${escapeHtml(course.id)}" data-target-term="${prevBucket ? `${escapeHtml(prevBucket.yearNo)}:${escapeHtml(prevBucket.semesterNo)}` : ''}" ${prevBucket ? '' : 'disabled'} aria-label="Move ${escapeHtml(course.code)} to previous term" title="Previous term (Alt+Left)">← Term</button>
                <button type="button" class="secondary" data-step-term="next" data-course-id="${escapeHtml(course.id)}" data-target-term="${nextBucket ? `${escapeHtml(nextBucket.yearNo)}:${escapeHtml(nextBucket.semesterNo)}` : ''}" ${nextBucket ? '' : 'disabled'} aria-label="Move ${escapeHtml(course.code)} to next term" title="Next term (Alt+Right)">Term →</button>
              </div>
              <label class="term-move-label">
                <span class="sr-only">Move ${escapeHtml(course.code)} to term</span>
                <select class="term-move-select" data-move-term-select="${escapeHtml(course.id)}" aria-label="Move ${escapeHtml(course.code)} to term">${termOptionMarkup(bucket.yearNo, bucket.semesterNo)}</select>
              </label>
              <div class="term-card-links">
                <button type="button" class="secondary" data-view-course="${escapeHtml(course.id)}">Details</button>
                <button type="button" class="secondary" data-manage-relations="${escapeHtml(course.id)}">Relations</button>
              </div>
            </div>
          </article>`;
        }).join('') : '<p class="term-empty-drop">Drop a course here or choose + Add here</p>'}
      </div>
    </section>`;
  }).join('');
}

export function bindTermOrganizer() {
  if (organizerBound) return;
  organizerBound = true;

  const select = document.getElementById('organizerProgram');
  const board = document.getElementById('termOrganizerBoard');
  if (!select || !board) return;

  select.addEventListener('change', () => {
    selectedProgramId = Number(select.value || 0);
    renderTermOrganizer();
  });

  board.addEventListener('click', async (event) => {
    const addBtn = event.target.closest('[data-add-in-term]');
    if (addBtn) {
      const [yearNo, semesterNo] = addBtn.dataset.addInTerm.split(':');
      const courseProgram = document.getElementById('courseProgram');
      const courseYearNo = document.getElementById('courseYearNo');
      const courseSemesterNo = document.getElementById('courseSemesterNo');
      const courseCode = document.getElementById('courseCode');
      const addCard = document.getElementById('addCourseCard');
      if (courseProgram && selectedProgramId) courseProgram.value = String(selectedProgramId);
      if (courseYearNo) courseYearNo.value = yearNo;
      if (courseSemesterNo) courseSemesterNo.value = semesterNo;
      if (addCard) {
        addCard.open = true;
        addCard.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
        addCard.classList.add('is-highlighted-panel');
        setTimeout(() => addCard.classList.remove('is-highlighted-panel'), 1200);
      }
      courseCode?.focus();
      announceOrganizer(`Ready to add a course in Year ${yearNo} · Semester ${semesterNo}.`);
      return;
    }

    const reorderBtn = event.target.closest('[data-reorder-course]');
    if (reorderBtn) {
      reorderCourseWithinTerm(Number(reorderBtn.dataset.courseId), reorderBtn.dataset.reorderCourse);
      return;
    }

    const stepBtn = event.target.closest('[data-step-term]');
    if (stepBtn && stepBtn.dataset.targetTerm) {
      const [yearNo, semesterNo] = stepBtn.dataset.targetTerm.split(':');
      await moveCourseToTerm(Number(stepBtn.dataset.courseId), yearNo, semesterNo, stepBtn);
    }
  });

  board.addEventListener('change', async (event) => {
    const moveSelect = event.target.closest('[data-move-term-select]');
    if (!moveSelect || !moveSelect.value) return;
    const [yearNo, semesterNo] = moveSelect.value.split(':');
    await moveCourseToTerm(Number(moveSelect.dataset.moveTermSelect), yearNo, semesterNo, moveSelect);
  });

  board.addEventListener('keydown', async (event) => {
    const card = event.target.closest('.term-course-card[data-term-course-id]');
    if (!card || !event.altKey) return;
    const courseId = Number(card.dataset.termCourseId);
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      reorderCourseWithinTerm(courseId, 'up');
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      reorderCourseWithinTerm(courseId, 'down');
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      const prevBtn = card.querySelector('[data-step-term="prev"]');
      if (prevBtn && !prevBtn.disabled && prevBtn.dataset.targetTerm) {
        const [y, s] = prevBtn.dataset.targetTerm.split(':');
        await moveCourseToTerm(courseId, y, s, prevBtn);
      }
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      const nextBtn = card.querySelector('[data-step-term="next"]');
      if (nextBtn && !nextBtn.disabled && nextBtn.dataset.targetTerm) {
        const [y, s] = nextBtn.dataset.targetTerm.split(':');
        await moveCourseToTerm(courseId, y, s, nextBtn);
      }
    }
  });

  board.addEventListener('dragstart', (event) => {
    const card = event.target.closest('.term-course-card[data-term-course-id]');
    if (!card) return;
    draggingCourseId = Number(card.dataset.termCourseId);
    card.classList.add('is-dragging');
    event.dataTransfer?.setData('text/plain', String(draggingCourseId));
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  });

  board.addEventListener('dragend', () => {
    draggingCourseId = null;
    board.querySelectorAll('.is-dragging, .is-drop-target').forEach(el => {
      el.classList.remove('is-dragging', 'is-drop-target');
    });
  });

  board.addEventListener('dragover', (event) => {
    const column = event.target.closest('.term-column[data-term-year]');
    if (!column || !draggingCourseId) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    board.querySelectorAll('.term-column.is-drop-target').forEach(el => {
      if (el !== column) el.classList.remove('is-drop-target');
    });
    column.classList.add('is-drop-target');
  });

  board.addEventListener('dragleave', (event) => {
    const column = event.target.closest('.term-column[data-term-year]');
    if (column && !column.contains(event.relatedTarget)) {
      column.classList.remove('is-drop-target');
    }
  });

  board.addEventListener('drop', async (event) => {
    const column = event.target.closest('.term-column[data-term-year]');
    if (!column) return;
    event.preventDefault();
    column.classList.remove('is-drop-target');
    const courseId = draggingCourseId || Number(event.dataTransfer?.getData('text/plain') || 0);
    draggingCourseId = null;
    if (!courseId) return;

    const targetYear = Number(column.dataset.termYear);
    const targetSemester = Number(column.dataset.termSemester);
    const draggedCourse = cache.programCourses.find(c => Number(c.id) === courseId);
    if (!draggedCourse) return;

    if (Number(draggedCourse.yearNo) === targetYear && Number(draggedCourse.semesterNo) === targetSemester) {
      const targetCard = event.target.closest('.term-course-card[data-term-course-id]');
      if (targetCard && Number(targetCard.dataset.termCourseId) !== courseId) {
        reorderCourseWithinTerm(courseId, Number(targetCard.dataset.termCourseId));
      }
      return;
    }

    await moveCourseToTerm(courseId, targetYear, targetSemester);
  });
}
