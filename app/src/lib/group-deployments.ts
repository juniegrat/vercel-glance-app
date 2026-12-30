import { relativeTime, type VercelDeployment, type VercelDeployState } from './vercel-api';

export interface DeploymentSection {
  /** Unique per section — run identity plus the head uid, safe as a list key. */
  key: string;
  /** Run identity only: two adjacent deployments merge when these match. */
  runKey: string;
  /** First line of the commit message, or a fallback for non-git deploys */
  title: string;
  /** Branch name when present */
  branch: string | null;
  /** Relative time of the newest deployment in the group */
  when: string;
  /**
   * Set when every deployment in the group landed on the same state — the
   * common case for a monorepo push. The header renders it once and the rows
   * drop it, instead of stamping the same word down the whole column.
   */
  uniformState: VercelDeployState | null;
  data: VercelDeployment[];
}

/**
 * A single push to a monorepo produces one deployment per project — ten rows
 * carrying the identical commit message. Flat-listing them renders the same
 * sentence ten times and buries the one fact that matters (which projects, what
 * state). Grouping by commit models what actually happened: one push, N targets.
 *
 * Runs are contiguous only. The API returns newest-first, so deployments from
 * the same push arrive adjacent; grouping globally by message would wrongly
 * merge a re-run of the same commit hours later into one group.
 */
export function groupByCommit(deployments: VercelDeployment[]): DeploymentSection[] {
  const sections: DeploymentSection[] = [];

  for (const d of deployments) {
    const message = d.meta?.githubCommitMessage?.split('\n')[0]?.trim();
    const branch = d.meta?.githubCommitRef ?? null;
    // No commit metadata (CLI/manual deploys) — each stands alone rather than
    // collapsing every unrelated manual deploy into one bogus group.
    // Suffix the head uid: merging is contiguous-only, so the same commit
    // deployed twice (a redeploy) yields two runs that would otherwise share
    // a key and collide as FlatList keys.
    const runKey = message ? `${branch ?? ''}:${message}` : `uid:${d.uid}`;

    const last = sections[sections.length - 1];
    if (last && last.runKey === runKey) {
      last.data.push(d);
      continue;
    }

    sections.push({
      runKey,
      key: `${runKey}#${d.uid}`,
      title: message ?? 'Manual deploy',
      branch,
      when: relativeTime(d.createdAt),
      uniformState: null, // resolved below, once the group is complete
      data: [d],
    });
  }

  for (const s of sections) {
    const first = s.data[0].state;
    s.uniformState = s.data.every((d) => d.state === first) ? first : null;
  }

  return sections;
}
