// Folds a standalone build's script and styles into one HTML file.
import { readFileSync, writeFileSync } from 'node:fs';

const dir = new URL(`../dist-${process.argv[2]}/`, import.meta.url);
const read = (path) => readFileSync(new URL(path.replace(/^\//, ''), dir), 'utf8');
let html = read('index.html');
let script = '';
html = html
  .replace(/\s*<link rel="(icon|manifest)"[^>]*>/g, '')
  .replace(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (_, path) => `<style>${read(path)}</style>`)
  .replace(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g, (_, path) => {
    script = read(path).replace(/<\/script/gi, '<\\/script');
    return '';
  })
  .replace('</title>', '</title>\n    <meta name="description" content="A stock and ETF terminal. Type commands or tap to open charts, compare historical returns and edit a watchlist. Dark, dense layout like a trading terminal or market dashboard." />\n    <link rel="icon" href="icon.svg" />\n    <link rel="apple-touch-icon" href="icon-192.png" />\n    <meta name="mobile-web-app-capable" content="yes" />\n    <meta name="apple-mobile-web-app-capable" content="yes" />\n    <meta name="apple-mobile-web-app-title" content="Stock Terminal" />')
  .replace('</body>', () => `<script type="module">${script}</script>\n  </body>`);
writeFileSync(new URL('index.html', dir), html);
