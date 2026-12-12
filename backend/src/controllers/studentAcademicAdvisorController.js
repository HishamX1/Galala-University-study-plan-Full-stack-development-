import { env } from '../config/env.js';
import { json, parseBody } from '../middleware/http.js';
import { answerStudentAcademicQuestion } from '../services/studentAcademicAdvisorService.js';

export async function handleStudentAcademicAdvisorRequest(req, res, url, user) {
  const path = `${env.apiBasePath}/student/academic-advisor`;
  if (url.pathname !== path) return false;
  if (user?.role !== 'student') return json(res, 403, { error: 'Student account required.' });
  if (req.method !== 'POST') return false;
  const body = await parseBody(req, 2048);
  const result = await answerStudentAcademicQuestion(user, body?.message, body?.semester ?? null);
  return json(res, 200, result);
}
