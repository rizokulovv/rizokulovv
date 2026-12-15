// Reads public numbers from the GitHub GraphQL API and saves them to profile/data/github.json.
// Needs GITHUB_TOKEN. Without one it prints a note and exits cleanly, so render.mjs falls back to sample data.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(await fs.readFile(path.join(ROOT, 'config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;
const username = process.env.PROFILE_USERNAME || cfg.username; // the env var is for testing only

if (!token) {
  console.log('No GITHUB_TOKEN set: skipping the fetch. The cards will use sample data.');
  process.exit(0);
}
if (!username || username === 'YOUR-USERNAME') {
  console.log('Set "username" in profile/config.json first: skipping the fetch.');
  process.exit(0);
}

const API = process.env.GITHUB_GRAPHQL_URL || 'https://api.github.com/graphql'; // override is for testing only
const gql = async (query, variables = {}) => {
  const res = await fetch(API, {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-cards' },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`GitHub API answered ${res.status} ${res.statusText}`);
  const json = await res.json();
  if (json.errors?.length) throw new Error(json.errors.map((e) => e.message).join('; '));
  return json.data;
};

const LEVELS = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };

const MAIN = `
query($login: String!, $after: String) {
  user(login: $login) {
    login
    createdAt
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date weekday contributionCount contributionLevel } }
      }
    }
    repositories(first: 100, after: $after, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name color } } }
      }
    }
  }
}`;

try {
  let after = null;
  let first = null;
  const repos = [];
  do {
    const { user } = await gql(MAIN, { login: username, after });
    if (!user) throw new Error(`No GitHub user called "${username}"`);
    first ??= user;
    repos.push(...user.repositories.nodes);
    after = user.repositories.pageInfo.hasNextPage ? user.repositories.pageInfo.endCursor : null;
  } while (after);

  // Commits are counted per calendar year, so add up every year since the account was created.
  const created = new Date(first.createdAt);
  const now = new Date();
  const years = [];
  for (let y = created.getUTCFullYear(); y <= now.getUTCFullYear(); y++) years.push(y);
  const yearQuery = `query($login: String!) { user(login: $login) { ${years
    .map((y) => {
      const to = y === now.getUTCFullYear() ? now.toISOString() : `${y}-12-31T23:59:59Z`;
      return `y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${to}") { totalCommitContributions }`;
    })
    .join(' ')} } }`;
  const byYear = (await gql(yearQuery, { login: username })).user;
  const commits = years.reduce((sum, y) => sum + byYear[`y${y}`].totalCommitContributions, 0);

  const sizes = new Map();
  for (const repo of repos) {
    for (const edge of repo.languages.edges) {
      const prev = sizes.get(edge.node.name) ?? { name: edge.node.name, color: edge.node.color, size: 0 };
      prev.size += edge.size;
      sizes.set(edge.node.name, prev);
    }
  }

  const calendar = first.contributionsCollection.contributionCalendar;
  const out = {
    sample: false,
    login: first.login,
    createdAt: first.createdAt,
    totals: {
      commits,
      pullRequests: first.pullRequests.totalCount,
      issues: first.issues.totalCount,
      stars: repos.reduce((sum, r) => sum + r.stargazerCount, 0),
      repos: first.repositories.totalCount,
      followers: first.followers.totalCount,
    },
    calendar: {
      total: calendar.totalContributions,
      days: calendar.weeks.flatMap((w) =>
        w.contributionDays.map((d) => ({
          date: d.date,
          weekday: d.weekday,
          count: d.contributionCount,
          level: LEVELS[d.contributionLevel] ?? 0,
        })),
      ),
    },
    languages: [...sizes.values()].sort((a, b) => b.size - a.size),
  };
  await fs.mkdir(path.join(ROOT, 'data'), { recursive: true });
  await fs.writeFile(path.join(ROOT, 'data/github.json'), `${JSON.stringify(out, null, 2)}\n`);
  console.log(`Saved data for ${out.login}: ${commits} commits, ${out.totals.repos} repos, ${out.calendar.total} contributions this year.`);
} catch (err) {
  console.error(`Fetch failed: ${err.message}`);
  process.exit(1);
}
