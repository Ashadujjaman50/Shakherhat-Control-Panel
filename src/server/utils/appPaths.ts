import fs from 'fs';
import path from 'path';

function uniqueDirs(dirs: Array<string | undefined | null>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const dir of dirs) {
    if (!dir) continue;
    const resolved = path.resolve(dir);
    if (!seen.has(resolved)) {
      seen.add(resolved);
      out.push(resolved);
    }
  }
  return out;
}

/** Returns candidate directories where the application root may live under dev, tsx, or Passenger/LiteSpeed. */
export function getAppRootCandidates(): string[] {
  const currentDir = typeof __dirname !== 'undefined' ? __dirname : process.cwd();
  const mainDir =
    typeof require !== 'undefined' && (require as any).main?.filename
      ? path.dirname((require as any).main.filename)
      : null;

  return uniqueDirs([
    process.cwd(),
    path.resolve(currentDir, '..'),
    mainDir,
    currentDir,
  ]);
}

/** Resolves the project/deployment root directory regardless of Phusion Passenger working directory. */
export function resolveAppRoot(): string {
  const candidates = getAppRootCandidates();
  const markerMatch = candidates.find(
    (dir) =>
      fs.existsSync(path.join(dir, 'management_logs.sqlite')) ||
      fs.existsSync(path.join(dir, '.env')) ||
      fs.existsSync(path.join(dir, 'app.cjs')) ||
      fs.existsSync(path.join(dir, 'package.json'))
  );
  return markerMatch || candidates[0] || process.cwd();
}

/** Resolves a runtime file path (e.g. management_logs.sqlite or .env) across app root candidates. */
export function resolveAppFile(fileName: string): string {
  const candidates = getAppRootCandidates();
  const existing = candidates.find((dir) => fs.existsSync(path.join(dir, fileName)));
  if (existing) {
    return path.join(existing, fileName);
  }
  return path.join(resolveAppRoot(), fileName);
}
