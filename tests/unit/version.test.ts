import { describe, expect, it } from 'vitest';
import { nextVersion } from '../../scripts/next-version';

const line = (sha: string, tag: string) => `${sha}\trefs/tags/${tag}`;

describe('release version', () => {
  it('uses the version in package.json when it has not been released', () => {
    expect(nextVersion('0.3.0', [line('a', 'v0.2.0'), line('b', 'v0.2.7')].join('\n'), 'c')).toBe('0.3.0');
    expect(nextVersion('0.2.0', '', 'c')).toBe('0.2.0');
  });
  it('raises the patch number numerically after that', () => {
    expect(nextVersion('0.2.0', [line('a', 'v0.2.0'), line('b', 'v0.2.10'), line('c', 'v0.2.9')].join('\n'), 'd')).toBe('0.2.11');
  });
  it('releases a commit only once', () => {
    expect(nextVersion('0.2.0', line('a', 'v0.2.0'), 'a')).toBeNull();
  });
  it('ignores other tags and refuses versions Chrome does not accept', () => {
    expect(nextVersion('0.2.0', [line('a', 'v0.2.0'), line('b', 'v0.2.5-beta'), line('d', 'nightly')].join('\n'), 'c')).toBe('0.2.1');
    expect(() => nextVersion('0.2.0-beta', '', 'c')).toThrow();
  });
});
