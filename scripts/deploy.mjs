// Legt den Inhalt von app/ (samt Texterkennung) als einzelnen Commit auf den Branch gh-pages.
// Ohne Verlauf, damit das Repository klein bleibt. --dry-run baut nur lokal und lädt nichts hoch.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const index = `${root}.git/deploy-index`;
const env = { ...process.env, GIT_INDEX_FILE: index, GIT_DIR: `${root}.git`, GIT_WORK_TREE: `${root}app` };
const git = (...args) => execFileSync('git', args, { cwd: `${root}app`, env, encoding: 'utf8' }).trim();
const put = (path, content) => {
  const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { env, input: content, encoding: 'utf8' }).trim();
  git('update-index', '--add', '--cacheinfo', `100644,${blob},${path}`);
};
const stamp = (path, version) => {
  const text = readFileSync(`${root}app/${path}`, 'utf8');
  const changed = text.replace(/(?<=')(buchhaltung-)?lokal(?=')/, `$1${version}`);
  if (changed === text) throw new Error(`Platz für die Version fehlt in ${path}.`);
  put(path, changed);
};

if (!existsSync(`${root}app/vendor/worker.min.js`)) throw new Error('Texterkennung fehlt. Bitte zuerst npm install ausführen.');
rmSync(index, { force: true });
try {
  git('add', '--force', '--all', '.', ':(exclude,glob)**/.DS_Store');
  // Nummer zählt die Änderungen an der App, dazu Datum und Prüfsumme des Inhalts.
  const version = `1.${git('rev-list', '--count', 'HEAD', '--', '.')}-${git('log', '-1', '--format=%cs', '--', '.')}-${git('write-tree').slice(0, 7)}`;
  stamp('js/version.js', version);
  stamp('sw.js', version);
  put('version.txt', `${version}\n`);
  const commit = git('commit-tree', git('write-tree'), '-m', `App-Stand ${git('rev-parse', '--short', 'HEAD')}`);
  if (process.argv.includes('--dry-run')) console.log(commit);
  else {
    git('push', '--force', 'origin', `${commit}:refs/heads/gh-pages`);
    console.log(`Version ${version} hochgeladen. GitHub Pages braucht etwa eine Minute.`);
  }
} finally {
  rmSync(index, { force: true });
}
