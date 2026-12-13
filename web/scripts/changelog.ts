// The version that the build (vite.config.ts) writes into index.html for the about page.

/**
 * The newest version in CHANGELOG.md, such as 2026.12.13, or `unreleased` when Unreleased lists
 * changes, which no release has yet. That's the same test as `pg release`'s
 * (tools/src/pgtools/release.py). On a push to main, CI releases before it deploys the app, so
 * the app's build has the version. Local builds and staging are usually `unreleased`.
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
