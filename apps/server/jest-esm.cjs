// The backend still emits CommonJS. Transform Effect's ESM distribution only
// in Jest (Node 22.12+ can require it directly in the server process).
exports.process = (source, sourcefile) =>
  require('esbuild').transformSync(source, { sourcefile, format: 'cjs', target: 'node22', sourcemap: 'inline' });
