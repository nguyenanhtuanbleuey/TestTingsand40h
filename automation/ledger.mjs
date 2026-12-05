// Durable record of every selected course, keyed by LinkedIn slug, with per-lesson evidence. A selected course
// stays "unfinished" (selected / in_progress) until all its videos are marked Viewed; Learning History then
// takes it to history_confirmed.
import { awaitingHistory, applyHistory } from './history.mjs';

export const courseURL = (slug) => 'https://www.linkedin.com/learning/' + slug;
export const unfinished = (record) => record.status === 'selected' || record.status === 'in_progress';
export const unfinishedCourses = (state) => Object.values(state.courses || {}).filter(unfinished)
  .sort((a, b) => String(a.selectedAt).localeCompare(String(b.selectedAt)));

export function selectCourse(state, { slug, title, catalogMinutes }, at, status = 'selected') {
  state.courses ||= {};
  return (state.courses[slug] ||= { slug, title, catalogMinutes, url: courseURL(slug), status, selectedAt: at,
    viewedLessons: {}, runsWithoutProgress: 0 });
}

// Brings in courses selected by runs made before this record existed. urlByTitle comes from the run log.
export function seedLedger(state, urlByTitle) {
  const added = [];
  const missing = [];
  for (const run of state.runs || [])
    for (const course of run.courses || []) {
      if (course.status === 'invalid_no_video' || !(course.unviewedVideoMinutes > 0)) continue;
      const slug = course.slug || String(urlByTitle[course.title] || '').match(/\/learning\/([^/?#]+)/)?.[1];
      if (!slug) { missing.push(course.title); continue; }
      course.slug = slug;
      if (state.courses?.[slug]) continue;
      const kept = ['videos_viewed', 'history_pending', 'history_confirmed'].includes(course.status);
      selectCourse(state, { slug, title: course.title, catalogMinutes: course.catalogMinutes }, run.startedAt,
        kept ? course.status : 'selected');
      added.push(course.title);
    }
  return { added, missing };
}

// One entry per lesson path, so retries and reruns can never count a lesson twice.
export function recordViewed(record, lesson, { at, date, runStartedAt, counted }) {
  record.viewedLessons ||= {};
  if (record.viewedLessons[lesson.path]) return false;
  record.viewedLessons[lesson.path] = { title: lesson.title, seconds: lesson.seconds, viewedAt: at, date,
    runStartedAt, counted };
  return true;
}

const minutesWhere = (records, matches) => Math.floor(records
  .flatMap((record) => Object.values(record.viewedLessons || {}))
  .filter((lesson) => lesson.counted && matches(lesson))
  .reduce((sum, lesson) => sum + lesson.seconds, 0) / 60);

export const dayMinutes = (state, date) => minutesWhere(Object.values(state.courses || {}), (lesson) => lesson.date === date);
export const runMinutes = (record, runStartedAt) => minutesWhere([record], (lesson) => lesson.runStartedAt === runStartedAt);
export const courseMinutes = (record) => minutesWhere([record], () => true);

// A course that gained nothing in its last two runs is still resumed, but today's target does not rely on it.
export const plannedMinutes = (record, unviewedMinutes) => (record.runsWithoutProgress >= 2 ? 0 : unviewedMinutes);
export const freshTarget = (target, viewedToday, resumedMinutes) => Math.max(0, target - viewedToday - resumedMinutes);

// Plays every video LinkedIn does not show as Viewed. Evidence is saved after each verified lesson, so an
// interruption keeps it. "view" resolves true only when LinkedIn marks the lesson Viewed.
export async function watchCourse({ record, lessons, isContent, view, save, runStartedAt, resumed, clock,
  onViewed = () => {}, onError = () => {} }) {
  record.status = 'in_progress';
  save();
  const unverified = [];
  let added = 0;
  let failedInARow = 0;
  for (const lesson of lessons) {
    if (lesson.completed) continue;
    let verified = false;
    for (let attempt = 1; attempt <= 2 && !verified; attempt++) {
      try { verified = await view(lesson, attempt); }
      catch (error) {
        if (error.name === 'AuthError') throw error;
        await onError(lesson, attempt, error);
      }
    }
    if (verified) {
      const counted = isContent(lesson);
      if (recordViewed(record, lesson, { ...clock(), runStartedAt, counted }) && counted) added++;
      save();
      onViewed(lesson);
    } else unverified.push(lesson.title);
    failedInARow = verified ? 0 : failedInARow + 1;
    if (failedInARow >= 3) throw new Error('Stopped after 3 lessons in a row could not be viewed');
  }
  if (unverified.length) throw new Error(unverified.length + ' of ' + lessons.length + ' videos not marked viewed by LinkedIn');
  // A newly selected course had unviewed video, so finding nothing to play means the page was misread.
  if (!added && !resumed) throw new Error('No video was newly viewed in this run');
  record.status = 'videos_viewed';
  record.videosViewedAt = clock().at;
  delete record.lastError;
  save();
  return { newVideos: added };
}

// Applies a Learning History answer to the course record and to the run entries waiting for it.
export function confirmRecord(state, record, result, at) {
  if (!awaitingHistory(record)) return false;
  applyHistory(record, result, at);
  for (const run of state.runs || [])
    for (const course of run.courses || [])
      if (course.slug === record.slug) applyHistory(course, result, at);
  return true;
}
