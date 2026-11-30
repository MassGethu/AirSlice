import { copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises';

const sites = process.argv[2] !== 'pages';
const client = sites ? 'dist/client' : 'dist/pages';
await mkdir(client, { recursive: true });
const html = await readFile('index.html', 'utf8');
const features = sites ? 'data-hosted data-shared-scores' : 'data-hosted';
await Promise.all([
  writeFile(`${client}/index.html`, html.replace('<html ', `<html ${features} `)),
  cp('src', `${client}/src`, { recursive: true }),
  cp('assets', `${client}/assets`, { recursive: true }),
]);

if (sites) {
  await mkdir('dist/server', { recursive: true });
  const configuration = {
    name: 'airslice',
    main: './index.js',
    compatibility_date: '2026-05-15',
    assets: { directory: '../client', binding: 'ASSETS' },
  };
  await Promise.all([
    copyFile('hosting/worker.mjs', 'dist/server/index.js'),
    copyFile('src/scores.mjs', 'dist/server/scores.mjs'),
    writeFile('dist/server/wrangler.json', JSON.stringify(configuration, null, 2) + '\n'),
  ]);
}
