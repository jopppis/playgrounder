import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { buildVersion, changelogVersion } from './changelog.ts';

const RELEASED = `# Changelog

Intro.

## [Unreleased]

### Added

## [2026.12.13] - 2026-12-13

### Added

- A feature.

## [1.0.0] - 2026-12-11

- A rewrite.
`;

describe('changelogVersion', () => {
  it('is the newest version when Unreleased lists no changes', () => {
    expect(changelogVersion(RELEASED)).toBe('2026.12.13');
    expect(changelogVersion(RELEASED.replace('### Added\n\n## [2026', '## [2026'))).toBe(
      '2026.12.13',
    );
  });

  it('is unreleased when Unreleased lists changes', () => {
    expect(changelogVersion(RELEASED.replace('### Added\n\n', '### Added\n\n- New.\n\n'))).toBe(
      'unreleased',
    );
  });

  it('is unreleased when the changelog has no version', () => {
    expect(changelogVersion('# Changelog\n\n## [Unreleased]\n')).toBe('unreleased');
  });

  it("reads the repo's changelog as committed", () => {
    const text = execFileSync('git', ['show', 'HEAD:CHANGELOG.md'], { encoding: 'utf8' });
    expect(changelogVersion(text)).toMatch(/^(unreleased|\d+(\.\d+)+)$/);
  });
});

describe('buildVersion', () => {
  const unreleased = RELEASED.replace('### Added\n\n', '### Added\n\n- New.\n\n');

  it('is the version of the release CI made before the build', () => {
    expect(buildVersion('2026.12.14', unreleased)).toBe('2026.12.14');
    expect(buildVersion('2026.12.14.2', unreleased)).toBe('2026.12.14.2');
  });

  it("is the changelog's version without one", () => {
    expect(buildVersion(undefined, RELEASED)).toBe('2026.12.13');
    expect(buildVersion('', unreleased)).toBe('unreleased');
  });

  it('refuses a version that is not one', () => {
    expect(() => buildVersion('2026.12.14 <b>', RELEASED)).toThrow('not a version');
    expect(() => buildVersion('unreleased', RELEASED)).toThrow('not a version');
  });
});
