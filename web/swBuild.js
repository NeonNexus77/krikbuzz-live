import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Writes dist/sw.js after a build: service-worker.js with the list of the built
// files, and a version that changes when any of them changes.

const TEMPLATE = fileURLToPath(new URL('./service-worker.js', import.meta.url));

export function serviceWorkerFor(dir) {
  const template = readFileSync(TEMPLATE, 'utf8');
  const paths = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `/${relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/')}`)
    // Not itself, and not the old font format: these browsers all read woff2.
    .filter((path) => path !== '/sw.js' && !path.endsWith('.woff'))
    .sort();

  const hash = createHash('sha256').update(template);
  for (const path of paths) hash.update(path).update(readFileSync(join(dir, path)));
  const version = hash.digest('hex').slice(0, 12);

  return template.replace("'__VERSION__'", `'${version}'`).replace('__FILES__', JSON.stringify(paths));
}

export function serviceWorker() {
  let outDir;
  return {
    name: 'krikbuzz-service-worker',
    apply: 'build', // never while developing
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
    },
    closeBundle() {
      writeFileSync(join(outDir, 'sw.js'), serviceWorkerFor(outDir));
    },
  };
}
