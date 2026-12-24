// Stamps each build with an ID and the newest release-notes week, both into the
// code (__PANAFIDE_BUILD__, __PANAFIDE_NOTES__) and into /version.json, which open
// tabs poll to notice a newer deploy (js/features/app-update/app-update.js).
import fs from 'fs';
import { execSync } from 'child_process';

const NOTES_FILE = 'js/features/release-notes/release-notes-data.js';

function newestNotesWeek() {
  const m = fs.readFileSync(NOTES_FILE, 'utf8').match(/week:\s*'(\d{4}-\d{2}-\d{2})'/);
  return m ? m[1] : '';
}

function commit() {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'nogit';
  }
}

export default function buildVersion() {
  let build = 'dev';
  let notes = '';
  return {
    name: 'panafide-build-version',
    config(_, { command }) {
      if (command === 'build') build = `${commit()}-${Date.now().toString(36)}`;
      notes = newestNotesWeek();
      return {
        define: {
          __PANAFIDE_BUILD__: JSON.stringify(build),
          __PANAFIDE_NOTES__: JSON.stringify(notes),
        },
      };
    },
    // The dev server answers too, as build "dev", which never asks to update
    configureServer(server) {
      server.middlewares.use('/version.json', (_, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({ build, notes: newestNotesWeek() }));
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build, notes }) });
    },
  };
}
