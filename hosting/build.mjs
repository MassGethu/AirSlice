import { copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises';

const target = process.argv[2] ?? 'sites';
if (!['sites', 'pages', 'netlify'].includes(target)) throw new Error(`Unknown build target ${target}`);
const sites = target === 'sites';
const client = sites ? 'dist/client' : `dist/${target}`;
await mkdir(client, { recursive: true });
const html = await readFile('index.html', 'utf8');
const features = target === 'pages' ? 'data-hosted' : 'data-hosted data-shared-scores';
await Promise.all([
  writeFile(`${client}/index.html`, html.replace('<html ', `<html ${features} `)),
  cp('src', `${client}/src`, { recursive: true }),
  cp('assets', `${client}/assets`, { recursive: true }),
]);

if (sites) {
  await Promise.all([
    mkdir('dist/server/hosting', { recursive: true }),
    mkdir('dist/server/src', { recursive: true }),
  ]);
  const configuration = {
    name: 'airslice',
    main: './index.js',
    compatibility_date: '2026-05-15',
    assets: { directory: '../client', binding: 'ASSETS' },
  };
  await Promise.all([
    writeFile('dist/server/index.js', "export { default } from './hosting/worker.mjs';\n"),
    copyFile('hosting/worker.mjs', 'dist/server/hosting/worker.mjs'),
    copyFile('hosting/leaderboard-api.mjs', 'dist/server/hosting/leaderboard-api.mjs'),
    copyFile('src/scores.mjs', 'dist/server/src/scores.mjs'),
    writeFile('dist/server/wrangler.json', JSON.stringify(configuration, null, 2) + '\n'),
  ]);
}
