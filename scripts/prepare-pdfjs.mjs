// Copies the pdf.js worker that react-pdf needs into /public.
// Runs on postinstall, dev and build. Never fails the build if pdfjs is absent.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = join(root, 'public');
// react-pdf pins its own pdfjs-dist version. The worker MUST match the API
// version, otherwise pdf.js throws "API version does not match Worker version"
// and the page renders as an error. Prefer react-pdf's copy over the hoisted one.
const candidates = [
  'react-pdf/node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
  'react-pdf/node_modules/pdfjs-dist/build/pdf.worker.min.js',
  'pdfjs-dist/build/pdf.worker.min.mjs',
  'pdfjs-dist/build/pdf.worker.min.js',
];

try {
  mkdirSync(publicDir, { recursive: true });
  for (const relative of candidates) {
    const source = join(root, 'node_modules', relative);
    if (existsSync(source)) {
      const target = join(publicDir, relative.split('/').pop() ?? 'pdf.worker.min.mjs');
      copyFileSync(source, target);
      console.log(`[prepare-pdfjs] copied ${relative} → public/${relative.split('/').pop()}`);
      process.exit(0);
    }
  }
  console.warn('[prepare-pdfjs] pdfjs-dist worker not found — run npm install first.');
} catch (error) {
  console.warn('[prepare-pdfjs] skipped:', error instanceof Error ? error.message : error);
}
