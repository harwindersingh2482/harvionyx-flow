// Checks GitHub for a newer release. Nothing about the user is sent: it is a
// plain GET of the public "latest release" record.
const REPO = 'harwindersingh2482/syllorbit';
const RELEASES_PAGE = `https://github.com/${REPO}/releases/latest`;

function parseVersion(value) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(value || '').trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** 1 when a is newer than b, -1 when older, 0 when equal or unreadable. */
function compareVersions(a, b) {
  const left = parseVersion(a), right = parseVersion(b);
  if (!left || !right) return 0;
  for (let index = 0; index < 3; index++) if (left[index] !== right[index]) return left[index] > right[index] ? 1 : -1;
  return 0;
}

function createUpdateChecker({ currentVersion, fetcher = fetch, repo = REPO }) {
  return Object.freeze({
    async check() {
      const response = await fetcher(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Syllorbit' }, signal: AbortSignal.timeout(10000) });
      if (response.status === 404) return { current: currentVersion, latest: currentVersion, available: false, url: RELEASES_PAGE, notes: '' };
      if (!response.ok) throw new Error(`Could not check for updates (HTTP ${response.status})`);
      const body = await response.json();
      const latest = typeof body?.tag_name === 'string' && parseVersion(body.tag_name) ? body.tag_name.replace(/^v/, '').slice(0, 40) : '';
      if (!latest) throw new Error('The latest release has no readable version');
      // Only ever link to this project's own release pages.
      const prefix = `https://github.com/${repo}/releases/`;
      const url = typeof body.html_url === 'string' && body.html_url.startsWith(prefix) ? body.html_url : RELEASES_PAGE;
      const available = compareVersions(latest, currentVersion) > 0;
      return { current: currentVersion, latest, available, url, notes: typeof body.body === 'string' ? body.body.slice(0, 600) : '', installer: available ? require('./update-install.cjs').pickInstaller(body, repo) : null };
    },
  });
}

module.exports = { REPO, RELEASES_PAGE, parseVersion, compareVersions, createUpdateChecker };
