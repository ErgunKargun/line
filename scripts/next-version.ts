import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * Every release gets a higher version because Chrome only updates upward.
 * `refs` is the output of `git ls-remote`. Null means there is nothing to publish: the commit
 * is already released, or master has moved on and the newer commit's own run publishes both.
 */
export function nextVersion(base: string, refs: string, commit: string): string | null {
  const parsed = /^(\d+)\.(\d+)\.(\d+)$/.exec(base);
  if (!parsed) throw new Error(`Unsupported version: ${base}`);
  if (!refs.split('\n').includes(`${commit}\trefs/heads/master`)) return null;
  const wanted = parsed.slice(1).map(Number);
  const released = [...refs.matchAll(/^(\S+)\trefs\/tags\/v(\d+)\.(\d+)\.(\d+)$/gm)];
  if (released.some((tag) => tag[1] === commit)) return null;
  const highest = released.map((tag) => tag.slice(2).map(Number)).sort(compare).at(-1);
  if (!highest || compare(wanted, highest) > 0) return base;
  const [major, minor, patch] = highest;
  if (wanted[0] !== major || wanted[1] !== minor) throw new Error(`${base} is older than the released ${highest.join('.')}`);
  return `${major}.${minor}.${Number(patch) + 1}`;
}

const compare = (a: number[], b: number[]): number => a.map((n, i) => n - (b[i] ?? 0)).find((d) => d !== 0) ?? 0;

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' });
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  console.log(nextVersion(version, git('ls-remote', 'origin'), git('rev-parse', 'HEAD').trim()) ?? '');
}
