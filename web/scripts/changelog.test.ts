import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { changelogVersion } from './changelog.ts';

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
