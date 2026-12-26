import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * Every merge gets its own version because Chrome only updates to a higher one.
 * `tags` is the output of `git ls-remote --tags`; null means the commit has already been released.
 */
export function nextVersion(base: string, tags: string, commit: string): string | null {
  const parsed = /^(\d+)\.(\d+)\.(\d+)$/.exec(base);
  if (!parsed) throw new Error(`Unsupported version: ${base}`);
  const [major, minor, patch] = parsed.slice(1).map(Number);
  const released = [...tags.matchAll(/^(\S+)\trefs\/tags\/v(\d+)\.(\d+)\.(\d+)$/gm)];
  if (released.some((t) => t[1] === commit)) return null;
  const patches = released.filter((t) => Number(t[2]) === major && Number(t[3]) === minor).map((t) => Number(t[4]));
  return patches.includes(Number(patch)) ? `${major}.${minor}.${Math.max(...patches) + 1}` : base;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' });
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  console.log(nextVersion(version, git('ls-remote', '--tags', 'origin'), git('rev-parse', 'HEAD').trim()) ?? '');
}
