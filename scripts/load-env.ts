import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Minimal .env loader for the CLI scripts (`next` loads these itself). Runs
 * before any module that reads process.env is imported, which is why the
 * scripts import their app modules dynamically.
 */
export function loadEnv(): void {
  for (const file of ['.env.local', '.env']) {
    const absolute = path.join(process.cwd(), file);
    if (!existsSync(absolute)) continue;
    for (const line of readFileSync(absolute, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = value;
    }
  }
}
