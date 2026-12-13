// The version that the build (vite.config.ts) writes into index.html for the about page.

/**
 * The build's version. On a push to main, CI releases before it builds the app, and passes the
 * version of the release it made as `released` (BUILD_VERSION, ci.yml), as the commit it builds
 * comes just before the release's commit. Otherwise, it's the changelog's version.
 */
export function buildVersion(released: string | undefined, changelog: string): string {
  if (!released) return changelogVersion(changelog);
  if (!/^\d+(\.\d+)+$/.test(released)) {
    throw new Error(`BUILD_VERSION is ${JSON.stringify(released)}, not a version`);
  }
  return released;
}

/**
 * The newest version in CHANGELOG.md, such as 2026.12.13, or `unreleased` when Unreleased lists
 * changes, which no release has yet. That's the same test as `pg release`'s
 * (tools/src/pgtools/release.py). Local builds and staging are usually `unreleased`.
 */
export function changelogVersion(text: string): string {
  const lines = text.split('\n');
  const unreleased = lines.findIndex((line) => line.trimEnd() === '## [Unreleased]');
  for (const line of lines.slice(unreleased + 1)) {
    if (line.startsWith('## ')) {
      const [, version] = /^## \[([^\]]+)\] - /.exec(line) ?? [];
      return version ?? 'unreleased';
    }
    if (line.trim() && !line.startsWith('### ')) return 'unreleased';
  }
  return 'unreleased';
}
