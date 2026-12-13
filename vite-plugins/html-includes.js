// Build-time HTML partials: a line holding only `<!-- @include path/to/file.html -->`
// is replaced by that file's contents (paths from the project root; partials may
// include others). Runs before Vite's own HTML handling, so the result is
// processed exactly as if it had been written inline.
import fs from 'fs';
import path from 'path';

const INCLUDE_LINE = /^[ \t]*<!-- @include (\S+) -->[ \t]*(?:\r?\n|$)/gm;

export function expandIncludes(html, root, stack = []) {
  return html.replace(INCLUDE_LINE, (line, rel) => {
    const file = path.resolve(root, rel);
    if (stack.includes(file)) throw new Error(`@include cycle: ${[...stack, file].join(' → ')}`);
    if (!fs.existsSync(file)) throw new Error(`@include not found: ${rel}`);
    const body = fs.readFileSync(file, 'utf8');
    // Partials end with a newline; keep the line break the include line had
    const expanded = expandIncludes(body, root, [...stack, file]);
    return line.endsWith('\n') ? expanded : expanded.replace(/\r?\n$/, '');
  });
}

export default function htmlIncludes({ dir = 'partials' } = {}) {
  let root = process.cwd();
  return {
    name: 'html-includes',
    configResolved(config) { root = config.root; },
    transformIndexHtml: {
      order: 'pre',
      handler: html => expandIncludes(html, root),
    },
    // Editing a partial reloads the page, as editing index.html does
    configureServer(server) {
      const partials = path.resolve(root, dir);
      server.watcher.add(partials);
      server.watcher.on('change', (file) => {
        if (file.startsWith(partials + path.sep) && file.endsWith('.html')) {
          server.ws.send({ type: 'full-reload' });
        }
      });
    },
  };
}
