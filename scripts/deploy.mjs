// Legt den Inhalt von app/ (samt Texterkennung) als einzelnen Commit auf den Branch gh-pages.
// Ohne Verlauf, damit das Repository klein bleibt. --dry-run baut nur lokal und lädt nichts hoch.
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const index = `${root}.git/deploy-index`;
const env = { ...process.env, GIT_INDEX_FILE: index, GIT_DIR: `${root}.git`, GIT_WORK_TREE: `${root}app` };
const git = (...args) => execFileSync('git', args, { cwd: `${root}app`, env, encoding: 'utf8' }).trim();

if (!existsSync(`${root}app/vendor/worker.min.js`)) throw new Error('Texterkennung fehlt. Bitte zuerst npm install ausführen.');
rmSync(index, { force: true });
try {
  git('add', '--force', '--all', '.', ':(exclude,glob)**/.DS_Store');
  const commit = git('commit-tree', git('write-tree'), '-m', `App-Stand ${git('rev-parse', '--short', 'HEAD')}`);
  if (process.argv.includes('--dry-run')) console.log(commit);
  else {
    git('push', '--force', 'origin', `${commit}:refs/heads/gh-pages`);
    console.log('Hochgeladen. GitHub Pages braucht etwa eine Minute.');
  }
} finally {
  rmSync(index, { force: true });
}
