import { describe, expect, it } from 'vitest';
import { nextVersion } from '../../scripts/next-version';

const HEAD = 'head';
const refs = (tags: Record<string, string>, master = HEAD) =>
  [`${master}\trefs/heads/master`, ...Object.entries(tags).map(([tag, sha]) => `${sha}\trefs/tags/${tag}`)].join('\n');

describe('release version', () => {
  it('uses the version in package.json when it is newer than every release', () => {
    expect(nextVersion('0.2.0', refs({}), HEAD)).toBe('0.2.0');
    expect(nextVersion('0.3.0', refs({ 'v0.2.0': 'a', 'v0.2.7': 'b' }), HEAD)).toBe('0.3.0');
  });
  it('raises the patch number numerically after that, even when the first tag is gone', () => {
    expect(nextVersion('0.2.0', refs({ 'v0.2.0': 'a', 'v0.2.10': 'b', 'v0.2.9': 'c' }), HEAD)).toBe('0.2.11');
    expect(nextVersion('0.2.0', refs({ 'v0.2.7': 'a' }), HEAD)).toBe('0.2.8');
  });
  it('releases a commit only once', () => {
    expect(nextVersion('0.2.0', refs({ 'v0.2.0': HEAD }), HEAD)).toBeNull();
  });
  it('never publishes a commit that master has moved past', () => {
    expect(nextVersion('0.2.0', refs({ 'v0.2.0': 'a' }, 'newer'), HEAD)).toBeNull();
  });
  it('refuses to move backward', () => {
    expect(() => nextVersion('0.2.0', refs({ 'v0.3.0': 'a' }), HEAD)).toThrow();
    expect(() => nextVersion('0.9.0', refs({ 'v1.0.0': 'a' }), HEAD)).toThrow();
  });
  it('ignores other tags and refuses versions Chrome does not accept', () => {
    expect(nextVersion('0.2.0', refs({ 'v0.2.0': 'a', 'v0.2.5-beta': 'b', nightly: 'd' }), HEAD)).toBe('0.2.1');
    expect(() => nextVersion('0.2.0-beta', refs({}), HEAD)).toThrow();
  });
});
