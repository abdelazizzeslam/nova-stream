import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

process.env.TEMP = 'd:\\temp';
process.env.TMP = 'd:\\temp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'client', 'public');
const SVG_PATH = path.join(PUBLIC_DIR, 'cineva-logo.svg');
const CHROME_PATH = 'D:\\playwright-browsers\\chromium-1255\\chrome-win64\\chrome.exe';

/**
 * Packages multiple PNG buffers into a valid multi-size Windows/Browser .ico file.
 * Modern browsers, LG WebOS, Samsung Tizen, and Windows all natively support PNG-in-ICO.
 */
function buildMultiSizeIco(entries) {
  const count = entries.length;
  const headerSize = 6;
  const dirEntrySize = 16;
  let offset = headerSize + count * dirEntrySize;

  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // Type: 1 = ICO
  header.writeUInt16LE(count, 4); // Image count

  const dirBuffers = [];
  const dataBuffers = [];

  for (const { size, png } of entries) {
    const dir = Buffer.alloc(dirEntrySize);
    dir.writeUInt8(size >= 256 ? 0 : size, 0); // Width
    dir.writeUInt8(size >= 256 ? 0 : size, 1); // Height
    dir.writeUInt8(0, 2); // Color palette
    dir.writeUInt8(0, 3); // Reserved
    dir.writeUInt16LE(1, 4); // Color planes
    dir.writeUInt16LE(32, 6); // Bits per pixel
    dir.writeUInt32LE(png.length, 8); // Size in bytes
    dir.writeUInt32LE(offset, 12); // Offset
    dirBuffers.push(dir);
    dataBuffers.push(png);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirBuffers, ...dataBuffers]);
}

async function renderPng(page, svgMarkup, size, opaqueBg = false) {
  await page.setViewportSize({ width: size, height: size });
  const bgStyle = opaqueBg ? 'background:#0A0F1E;' : 'background:transparent;';
  await page.setContent(`<!doctype html>
<html>
  <head>
    <style>
      html, body { margin: 0; padding: 0; width: ${size}px; height: ${size}px; overflow: hidden; ${bgStyle} }
      svg { display: block; width: ${size}px; height: ${size}px; }
    </style>
  </head>
  <body>${svgMarkup}</body>
</html>`);
  return page.screenshot({
    type: 'png',
    omitBackground: !opaqueBg,
  });
}

async function main() {
  const svgMarkup = fs.readFileSync(SVG_PATH, 'utf8');
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  });

  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });

    const png16 = await renderPng(page, svgMarkup, 16, false);
    const png32 = await renderPng(page, svgMarkup, 32, false);
    const png48 = await renderPng(page, svgMarkup, 48, false);
    const png180 = await renderPng(page, svgMarkup, 180, true); // Opaque for LG WebOS / Apple Touch
    const png192 = await renderPng(page, svgMarkup, 192, true);
    const png512 = await renderPng(page, svgMarkup, 512, true);

    fs.writeFileSync(path.join(PUBLIC_DIR, 'favicon-32x32.png'), png32);
    fs.writeFileSync(path.join(PUBLIC_DIR, 'apple-touch-icon.png'), png180);
    fs.writeFileSync(path.join(PUBLIC_DIR, 'icon-192.png'), png192);
    fs.writeFileSync(path.join(PUBLIC_DIR, 'icon-512.png'), png512);

    const ico = buildMultiSizeIco([
      { size: 16, png: png16 },
      { size: 32, png: png32 },
      { size: 48, png: png48 },
    ]);
    fs.writeFileSync(path.join(PUBLIC_DIR, 'favicon.ico'), ico);

    const targets = [
      'favicon.ico',
      'favicon-32x32.png',
      'apple-touch-icon.png',
      'icon-192.png',
      'icon-512.png',
    ];
    for (const file of targets) {
      const full = path.join(PUBLIC_DIR, file);
      const stat = fs.statSync(full);
      if (stat.size === 0) throw new Error(`Empty icon generated: ${file}`);
      console.log(`Generated ${file}: ${stat.size} bytes`);
    }
  } finally {
    await browser.close();
  }
}

await main();
