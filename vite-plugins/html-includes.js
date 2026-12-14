// Build-time HTML partials: a line holding only `<!-- @include path/to/file.html -->`
// is replaced by that file's contents (paths from the project root; partials may
// include others). Runs before Vite's own HTML handling, so the result is
// processed exactly as if it had been written inline.
import fs from 'fs';
import path from 'path';

const INCLUDE_LINE = /^[ \t]*<!-- @include (\S+) -->[ \t]*(?:\r?\n|$)/gm;

export function expandIncludes(html, root, stack = [], seen = new Set()) {
  return html.replace(INCLUDE_LINE, (line, rel) => {
    const file = path.resolve(root, rel);
    seen.add(file);
    if (stack.includes(file)) throw new Error(`@include cycle: ${[...stack, file].join(' → ')}`);
    if (!fs.existsSync(file)) throw new Error(`@include not found: ${rel}`);
    const body = fs.readFileSync(file, 'utf8');
    // Partials end with a newline; keep the line break the include line had
    const expanded = expandIncludes(body, root, [...stack, file], seen);
    return line.endsWith('\n') ? expanded : expanded.replace(/\r?\n$/, '');
  });
}

export default function htmlIncludes() {
  let root = process.cwd();
  const included = new Set(); // partials live beside their feature's code, anywhere in the project
  return {
    name: 'html-includes',
    configResolved(config) { root = config.root; },
    transformIndexHtml: {
      order: 'pre',
      handler: html => expandIncludes(html, root, [], included),
    },
    // Editing a partial reloads the page, as editing index.html does
    configureServer(server) {
      server.watcher.on('change', (file) => {
        if (included.has(path.resolve(file))) server.ws.send({ type: 'full-reload' });
      });
    },
  };
}
