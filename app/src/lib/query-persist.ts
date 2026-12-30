import type { PersistedClient, Persister } from '@tanstack/react-query-persist-client';
import { Directory, File, Paths } from 'expo-file-system';

const DIR = 'query-cache';
const FILE = 'v1.json';

/**
 * Query keys whose data must never be written to disk.
 *
 * `usage` is the one that matters: a month of billing charges is ~22 MB in
 * memory after folding, and persisting it would mean writing that on every
 * mutation of the cache and reading it back at launch — for a number the screen
 * refetches anyway. `logs` are similar in spirit: large, and stale the moment
 * the build moves.
 */
const NEVER_PERSIST = ['usage', 'deployment-logs', 'runtime-logs'];

/**
 * File-backed persistence for the query cache, so a cold start shows the last
 * known answer instead of skeletons.
 *
 * This is the whole product claim: the app exists to answer "is anything
 * broken" in ten seconds, and a spinner on launch spends most of those ten
 * seconds saying nothing. Restored data is immediately revalidated, so the
 * worst case is a second of a stale-but-labelled answer rather than a blank.
 *
 * `expo-file-system` rather than a new storage dependency: it was already
 * linked as a transitive dependency, so this costs no extra native module.
 */
export function createFilePersister(): Persister {
  const dir = new Directory(Paths.cache, DIR);
  const file = new File(dir, FILE);

  return {
    async persistClient(client: PersistedClient) {
      const queries = client.clientState.queries.filter(
        (q) => !NEVER_PERSIST.includes(String(q.queryKey[0])),
      );
      try {
        if (!dir.exists) dir.create({ intermediates: true });
        file.write(JSON.stringify({ ...client, clientState: { ...client.clientState, queries } }));
      } catch {
        // A cache that cannot be written is a missing optimisation, never an
        // error the user should see.
      }
    },
    async restoreClient() {
      try {
        return file.exists ? (JSON.parse(await file.text()) as PersistedClient) : undefined;
      } catch {
        // Corrupt or written by an older shape: drop it rather than crash on
        // launch, which is the worst possible time to throw.
        try {
          file.delete();
        } catch {}
        return undefined;
      }
    },
    async removeClient() {
      try {
        if (file.exists) file.delete();
      } catch {}
    },
  };
}
