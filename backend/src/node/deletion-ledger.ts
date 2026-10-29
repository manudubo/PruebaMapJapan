import { mkdir, open, readFile } from 'node:fs/promises';
import path from 'node:path';
import { LedgerError, type DeletionLedger } from '../account/deletion';

/**
 * The deletion ledger of the self-hosted server (ACC-01, owner decision 7): one line per deleted account,
 * `<keycloak id> <UTC time>`, and nothing else. A Keycloak id is a random UUID that points to nobody once
 * the user is gone, which is why it is the one thing kept after a deletion.
 *
 * The file lives OUTSIDE the backups (a Docker volume, deploy/selfhost docker-compose.prod.yml): a backup
 * made before a deletion still holds the person, and restore.sh reads this file afterwards to delete
 * them again. It only ever grows by one short line per deletion, so it is never rotated by the app.
 *
 * Appending is idempotent (a retried deletion does not add a second line) and durable (the line is
 * fsynced before the deletion goes on to delete the Keycloak user). Node only: the Worker has no file
 * system and never installs a ledger (production then refuses to delete, see deletionAvailable).
 */

/** A Keycloak id (UUID) or anything else made of these characters; refuses whitespace so one id is one line. */
const LEDGER_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;

export function fileDeletionLedger(file: string): DeletionLedger {
  return {
    async record(sub: string, at: Date): Promise<void> {
      if (!LEDGER_ID_RE.test(sub)) throw new LedgerError('refusing to write an id that is not a plain token');
      try {
        await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
        let existing = '';
        try {
          existing = await readFile(file, 'utf8');
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
        }
        if (existing.split('\n').some((line) => line.split(' ')[0] === sub)) return;
        // A file that does not end in a newline (a torn write) must not glue the new id to the old line.
        const prefix = existing === '' || existing.endsWith('\n') ? '' : '\n';
        const handle = await open(file, 'a', 0o600);
        try {
          await handle.appendFile(`${prefix}${sub} ${at.toISOString()}\n`);
          await handle.sync();
        } finally {
          await handle.close();
        }
      } catch (err) {
        if (err instanceof LedgerError) throw err;
        throw new LedgerError(`deletion ledger write failed (${(err as NodeJS.ErrnoException).code ?? 'error'})`);
      }
    },
  };
}
