import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveStateDir } from './paths.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const stateDir = resolveStateDir(here);
const statePath = path.join(stateDir, 'state.json');
const auditPath = path.join(stateDir, 'completion-audit.json');
const lockPath = path.join(stateDir, 'run.lock');
if (fs.existsSync(lockPath)) throw new Error('Runner holds the Chrome profile; reconcile after it stops');

const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
const audit = JSON.parse(fs.readFileSync(auditPath, 'utf8'));
const checkedAt = Date.parse(audit.checkedAt);
if (!Number.isFinite(checkedAt) || Date.now() - checkedAt > 30 * 60_000 || checkedAt > Date.now() + 60_000)
  throw new Error('Completion audit is stale; run audit:completion first');

const now = new Date().toISOString();
const eligible = (result) => result.historyComplete && result.history?.confirmed && !result.error
  && result.totalVideos > 0 && result.viewedVideos === result.totalVideos
  && result.unviewed?.length === 0 && result.unviewedItems?.length === 0;
const updates = [];
for (const result of audit.results || []) {
  const record = state.courses?.[result.slug];
  if (!record || record.status === 'history_confirmed' || !eligible(result)) continue;
  updates.push({ slug: result.slug, title: record.title, completedOn: result.history.completedOn });
  if (!process.argv.includes('--apply')) continue;
  for (const entry of [record, ...(state.runs || []).flatMap((run) => (run.courses || [])
    .filter((course) => course.slug === result.slug))]) {
    entry.status = 'history_confirmed';
    entry.historyConfirmedAt = now;
    entry.completedOn = result.history.completedOn;
    entry.reconciledFromAuditAt = audit.checkedAt;
    delete entry.error;
  }
}
if (process.argv.includes('--apply') && updates.length) {
  const temp = statePath + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(state, null, 2));
  fs.renameSync(temp, statePath);
}
console.log(JSON.stringify({ applied: process.argv.includes('--apply'), auditAt: audit.checkedAt, updates }));
