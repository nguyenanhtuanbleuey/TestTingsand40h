export function durationMinutes(text) {
  const match = String(text).match(/\b(?:(\d+)h\s*)?(?:(\d+)m)?\b/i);
  if (!match || (!match[1] && !match[2])) return 0;
  return Number(match[1] || 0) * 60 + Number(match[2] || 0);
}

export function chooseCourses(courses, targetMinutes = 480, maxConcurrent = 4) {
  const list = courses.filter((item) => item.minutes > 0 && item.minutes <= 600);
  let best = null;
  function visit(start, picked, total) {
    if (total >= targetMinutes) {
      const candidate = { courses: [...picked], total, maxMinutes: Math.max(...picked.map((x) => x.minutes)) };
      if (!best || candidate.maxMinutes < best.maxMinutes ||
          (candidate.maxMinutes === best.maxMinutes && candidate.total < best.total) ||
          (candidate.maxMinutes === best.maxMinutes && candidate.total === best.total && candidate.courses.length < best.courses.length)) {
        best = candidate;
      }
      return;
    }
    if (picked.length >= maxConcurrent) return;
    for (let i = start; i < list.length; i++) visit(i + 1, [...picked, list[i]], total + list[i].minutes);
  }
  visit(0, [], 0);
  return best;
}

// "POINTS (DEC) / View details / 0" -> 0. Returns null while loading ("...") or if unrecognised.
export function parseCardValue(text, kind) {
  const value = String(text).trim().split(/\n|\bright\b|View details/i).pop().trim();
  if (kind === 'hours') {
    const match = value.match(/^(\d+(?:\.\d+)?)\s*h(?:\s*(\d+)\s*m)?$/i);
    return match ? Number(match[1]) + Number(match[2] || 0) / 60 : null;
  }
  return /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : null;
}

export function durationFromCard(text) {
  const match = String(text).match(/(?:^|\n)\s*(\d+h\s*\d+m|\d+h|\d+m)\s*(?:\n|$)/i);
  return durationMinutes(match?.[1] || '');
}

export function isLoginUrl(url) {
  const { hostname, pathname } = new URL(url);
  if (hostname === 'login.microsoftonline.com') return true;
  return /^\/(?:[a-z-]+\/)?(?:login|signin|sign-in|uas|checkpoint|authwall|learning-login|signup)(?:\/|$)/i.test(pathname);
}

// Query strings and fragments can carry SSO codes and tokens, so they never reach logs.
export function safeUrl(url) {
  try {
    const { origin, pathname } = new URL(url);
    return origin + pathname;
  } catch { return '(invalid url)'; }
}

export function redact(text) {
  return String(text).replace(/(https?:\/\/[^\s"'?#]+)[?#][^\s"']*/g, '$1');
}

export function courseSlugOf(url) {
  const [, root, slug] = new URL(url).pathname.split('/');
  return root === 'learning' && slug ? slug : null;
}

// Courses already watched on this account outside the runner (as of 2026-12-04).
const knownPartial = new Set(['devops foundations', 'urban futures', 'measuring sustainable development']);

// Exact title match, so "DevOps Foundations: DevSecOps" stays eligible.
export function isKnownPartial(title) {
  return knownPartial.has(String(title).trim().toLowerCase().replace(/\s+by sdg academy$/, ''));
}

// Contents entries end like "What is DevOps? (Viewed) 4m 56s video".
export function lessonSeconds(text) {
  const match = String(text).trim().match(/(?:\b(\d+)h\s*)?(?:\b(\d+)m\s*)?(?:\b(\d+)s\s*)?\bvideo$/i);
  return match ? Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0) : 0;
}

// Trailers and format notes are not course content. They are ignored everywhere: viewed or not.
export function isTrailer(title) {
  const name = String(title).replace(/\s*(?:\d+h\s*)?(?:\d+m\s*)?(?:\d+s\s*)?video$/i, '').trim();
  return /\btrailer$|\bcourse format$|^format note$/i.test(name);
}

export const contentLessons = (lessons) => lessons.filter((lesson) => !isTrailer(lesson.title));

// LinkedIn can withhold a certificate when an article is unread; quizzes remain optional.
export const requiredUnviewedItems = (items) => items.filter((item) =>
  !item.completed && !item.path.includes('/quiz/') && !isTrailer(item.title));

export function tocProgress(lessons) {
  const content = contentLessons(lessons);
  const unviewed = content.filter((lesson) => !lesson.completed);
  const minutes = (list) => Math.floor(list.reduce((sum, lesson) => sum + lesson.seconds, 0) / 60);
  return {
    viewedVideos: content.length - unviewed.length,
    unviewedMinutes: minutes(unviewed),
    videoMinutes: minutes(content)
  };
}

// Some catalog courses are mostly text articles with a token video; playing videos cannot cover those.
export const hasVideoContent = (videoMinutes, catalogMinutes) => videoMinutes > 0 && videoMinutes >= catalogMinutes / 2;

export function rejectionReason(found, catalogMinutes) {
  if (!hasVideoContent(found.videoMinutes, catalogMinutes)) return 'no_video_content';
  if (found.viewedVideos > 0) return 'partly_viewed';
  return found.unviewedMinutes > 0 ? null : 'no_video_content';
}

// The target counts only video time verified as unviewed in each opened course. Catalog durations are just the
// estimate used to pick what to open next. The number of courses opened is bounded.
export async function selectFreshCourses({ candidates, target = 480, maxCourses = 4, maxInspections = 20, inspect,
  reject, release, onError }) {
  const accepted = [];
  const tried = new Set();
  const look = async (item) => {
    tried.add(item.title);
    try {
      const found = await inspect(item);
      const reason = rejectionReason(found, item.minutes);
      if (!reason) return { item, ...found };
      await reject(item, found, reason);
    } catch (error) {
      if (error.name === 'AuthError') throw error;
      await onError(item, error);
    }
    return null;
  };
  while (tried.size < maxInspections) {
    const need = target - accepted.reduce((sum, entry) => sum + entry.unviewedMinutes, 0);
    if (need <= 0) break;
    const untried = candidates.filter((item) => !tried.has(item.title) && item.minutes > 0 && item.minutes <= 600);
    const longest = [...untried].sort((a, b) => b.minutes - a.minutes)[0];
    if (!longest) break;
    const slots = maxCourses - accepted.length;
    if (slots > 0) {
      // When no combination can reach the target, still fill the slots with the longest courses left.
      const plan = chooseCourses(untried.slice(-40), need, slots);
      const entry = await look(plan ? plan.courses[0] : longest);
      if (entry) accepted.push(entry);
      continue;
    }
    // Every slot is used but verified time is short: swap the shortest course for a longer one.
    const shortest = accepted.reduce((a, b) => (b.unviewedMinutes < a.unviewedMinutes ? b : a));
    if (longest.minutes <= shortest.unviewedMinutes) break;
    const enough = untried.filter((item) => item.minutes >= shortest.unviewedMinutes + need)
      .sort((a, b) => a.minutes - b.minutes)[0];
    const entry = await look(enough || longest);
    if (!entry) continue;
    const longer = entry.unviewedMinutes > shortest.unviewedMinutes;
    await release(longer ? shortest : entry);
    if (longer) accepted.splice(accepted.indexOf(shortest), 1, entry);
  }
  return accepted;
}
