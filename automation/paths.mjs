import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Order: HIEC_STATE_DIR (relative paths are from the project folder), then the original
// ..\..\work\hiec-automation folder if it exists, then a per-user folder. run-task.ps1 mirrors this.
export function resolveStateDir(projectDir, env = process.env) {
  if (env.HIEC_STATE_DIR) return path.resolve(projectDir, env.HIEC_STATE_DIR);
  const legacy = path.resolve(projectDir, '..', '..', 'work', 'hiec-automation');
  if (fs.existsSync(legacy) && fs.statSync(legacy).isDirectory()) return legacy;
  return env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'hiec-automation') : path.join(os.homedir(), '.hiec-automation');
}
