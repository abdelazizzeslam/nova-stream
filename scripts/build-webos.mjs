import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { chromium } from 'playwright-core';

process.env.TEMP = 'd:\\temp';
process.env.TMP = 'd:\\temp';
fs.mkdirSync('d:\\temp', { recursive: true });

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WEBOS_DIR = path.join(ROOT, 'webos');
const STAGE_DIR = path.join(WEBOS_DIR, 'stage');
const SVG_PATH = path.join(ROOT, 'client', 'public', 'cineva-logo.svg');
const CHROME_PATH = 'D:\\playwright-browsers\\chromium-1255\\chrome-win64\\chrome.exe';

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `Invalid PNG: ${filePath}`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bytes: buf.length,
  };
}

async function generateWebOsAssets() {
  fs.mkdirSync(WEBOS_DIR, { recursive: true });
  const svgMarkup = fs.readFileSync(SVG_PATH, 'utf8');

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  });

  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });

    // 1. icon.png (80x80) and largeIcon.png (130x130)
    for (const spec of [
      { file: 'icon.png', size: 80 },
      { file: 'largeIcon.png', size: 130 },
    ]) {
      await page.setViewportSize({ width: spec.size, height: spec.size });
      await page.setContent(`<!doctype html>
<html>
  <head>
    <style>
      html, body { margin: 0; padding: 0; width: ${spec.size}px; height: ${spec.size}px; overflow: hidden; background: #0A0F1E; }
      svg { display: block; width: ${spec.size}px; height: ${spec.size}px; }
    </style>
  </head>
  <body>${svgMarkup}</body>
</html>`);
      const outPath = path.join(WEBOS_DIR, spec.file);
      await page.screenshot({ path: outPath, type: 'png', omitBackground: false });
      const dims = readPngDimensions(outPath);
      assert.equal(dims.width, spec.size, `${spec.file} width must be ${spec.size}`);
      assert.equal(dims.height, spec.size, `${spec.file} height must be ${spec.size}`);
      console.log(`Generated webos/${spec.file}: ${dims.width}x${dims.height} (${dims.bytes} bytes)`);
    }

    // 2. splash.png (1920x1080)
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.setContent(`<!doctype html>
<html>
  <head>
    <style>
      * { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        width: 1920px;
        height: 1080px;
        overflow: hidden;
        background:
          radial-gradient(circle at 50% 42%, rgba(6, 182, 212, 0.22) 0%, rgba(124, 58, 237, 0.12) 32%, rgba(10, 15, 30, 1) 68%),
          #0A0F1E;
        color: #ffffff;
        font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .wrap {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 34px;
        text-align: center;
      }
      .logo-box {
        width: 240px;
        height: 240px;
        border-radius: 56px;
        box-shadow: 0 28px 90px rgba(6, 182, 212, 0.35), 0 0 0 2px rgba(34, 211, 238, 0.28);
        overflow: hidden;
      }
      .logo-box svg {
        display: block;
        width: 100%;
        height: 100%;
      }
      .title {
        font-size: 76px;
        font-weight: 800;
        letter-spacing: 0.12em;
        color: #f8fafc;
        margin: 0;
      }
      .subtitle {
        font-size: 28px;
        font-weight: 500;
        letter-spacing: 0.06em;
        color: #67e8f9;
        margin: 0;
      }
    </style>
  </head>
  <body>
    <div class="wrap">
      <div class="logo-box">${svgMarkup}</div>
      <div class="title">CINEVA IPTV</div>
      <div class="subtitle">SMART CINEMA &amp; LIVE TV PLAYER</div>
    </div>
  </body>
</html>`);
    const splashPath = path.join(WEBOS_DIR, 'splash.png');
    await page.screenshot({ path: splashPath, type: 'png', omitBackground: false });
    const splashDims = readPngDimensions(splashPath);
    assert.equal(splashDims.width, 1920, 'splash.png width must be 1920');
    assert.equal(splashDims.height, 1080, 'splash.png height must be 1080');
    console.log(
      `Generated webos/splash.png: ${splashDims.width}x${splashDims.height} (${splashDims.bytes} bytes)`,
    );
  } finally {
    await browser.close();
  }
}

function splitTarPath(entryPath) {
  if (Buffer.byteLength(entryPath, 'utf8') <= 100) {
    return { name: entryPath, prefix: '' };
  }
  const idx = entryPath.indexOf('/', Math.max(0, entryPath.length - 100));
  if (idx > 0) {
    const prefix = entryPath.slice(0, idx);
    const name = entryPath.slice(idx + 1);
    if (Buffer.byteLength(prefix, 'utf8') <= 155 && Buffer.byteLength(name, 'utf8') <= 100) {
      return { name, prefix };
    }
  }
  throw new Error(`Path too long for POSIX USTAR tar header: ${entryPath}`);
}

function createTarHeader(entryPath, size, isDir, mtimeSec) {
  const { name, prefix } = splitTarPath(entryPath);
  const header = Buffer.alloc(512, 0);

  header.write(name, 0, Math.min(100, Buffer.byteLength(name, 'utf8')), 'utf8');
  header.write(isDir ? '0000755\0' : '0000644\0', 100, 8, 'ascii');
  header.write('0000000\0', 108, 8, 'ascii');
  header.write('0000000\0', 116, 8, 'ascii');
  header.write(`${(isDir ? 0 : size).toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
  header.write(`${mtimeSec.toString(8).padStart(11, '0')}\0`, 136, 12, 'ascii');
  header.write('        ', 148, 8, 'ascii');
  header.write(isDir ? '5' : '0', 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  header.write('root\0', 265, 5, 'ascii');
  header.write('root\0', 297, 5, 'ascii');
  if (prefix) {
    header.write(prefix, 345, Math.min(155, Buffer.byteLength(prefix, 'utf8')), 'utf8');
  }

  let checksum = 0;
  for (let i = 0; i < 512; i++) {
    checksum += header[i];
  }
  header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  return header;
}

function buildTarGz(entries) {
  const mtimeSec = Math.floor(Date.now() / 1000);
  const chunks = [];

  for (const entry of entries) {
    const header = createTarHeader(
      entry.path,
      entry.data ? entry.data.length : 0,
      Boolean(entry.isDir),
      mtimeSec,
    );
    chunks.push(header);
    if (!entry.isDir && entry.data && entry.data.length > 0) {
      chunks.push(entry.data);
      const rem = entry.data.length % 512;
      if (rem !== 0) {
        chunks.push(Buffer.alloc(512 - rem, 0));
      }
    }
  }

  chunks.push(Buffer.alloc(1024, 0));
  return zlib.gzipSync(Buffer.concat(chunks), { level: 9 });
}

function buildArEntry(name, dataBuf, mtimeSec) {
  const hdr = Buffer.alloc(60, 0x20);
  hdr.write(name.slice(0, 16), 0, 'ascii');
  hdr.write(String(mtimeSec).slice(0, 12), 16, 'ascii');
  hdr.write('0', 28, 'ascii');
  hdr.write('0', 34, 'ascii');
  hdr.write('100644', 40, 'ascii');
  hdr.write(String(dataBuf.length).slice(0, 10), 48, 'ascii');
  hdr.write('`\n', 58, 'ascii');

  const pad = dataBuf.length % 2 === 1 ? Buffer.from('\n', 'ascii') : Buffer.alloc(0);
  return Buffer.concat([hdr, dataBuf, pad]);
}

function collectStageFiles(baseDir, currentDir = baseDir) {
  const results = [];
  const items = fs.readdirSync(currentDir, { withFileTypes: true });
  items.sort((a, b) => a.name.localeCompare(b.name));
  for (const item of items) {
    const full = path.join(currentDir, item.name);
    const rel = path.relative(baseDir, full).split(path.sep).join('/');
    if (item.isDirectory()) {
      results.push({ rel, isDir: true, full });
      results.push(...collectStageFiles(baseDir, full));
    } else if (item.isFile()) {
      results.push({ rel, isDir: false, full });
    }
  }
  return results;
}

function packageIpkFallback(appInfo, stageDir, outputIpkPath) {
  const appPrefix = `./usr/palm/applications/${appInfo.id}`;
  const stageItems = collectStageFiles(stageDir);

  let totalBytes = 0;
  const dataEntries = [
    { path: './', isDir: true },
    { path: './usr/', isDir: true },
    { path: './usr/palm/', isDir: true },
    { path: './usr/palm/applications/', isDir: true },
    { path: `${appPrefix}/`, isDir: true },
  ];

  for (const item of stageItems) {
    if (item.isDir) {
      dataEntries.push({ path: `${appPrefix}/${item.rel}/`, isDir: true });
    } else {
      const data = fs.readFileSync(item.full);
      totalBytes += data.length;
      dataEntries.push({ path: `${appPrefix}/${item.rel}`, isDir: false, data });
    }
  }

  const installedSizeKb = Math.max(1, Math.ceil(totalBytes / 1024));
  const controlText = [
    `Package: ${appInfo.id}`,
    `Version: ${appInfo.version}`,
    'Section: misc',
    'Priority: optional',
    'Architecture: all',
    `Installed-Size: ${installedSizeKb}`,
    `Maintainer: ${appInfo.vendor || 'CINEVA'}`,
    `Description: ${appInfo.title || appInfo.id}`,
    'webOS-Package-Format-Version: 2',
    'webOS-Packager-Version: 1.0.0',
    '',
  ].join('\n');

  const controlTarGz = buildTarGz([
    { path: './control', isDir: false, data: Buffer.from(controlText, 'utf8') },
  ]);
  const dataTarGz = buildTarGz(dataEntries);
  const debianBinary = Buffer.from('2.0\n', 'ascii');
  const mtimeSec = Math.floor(Date.now() / 1000);

  const ipkBuf = Buffer.concat([
    Buffer.from('!<arch>\n', 'ascii'),
    buildArEntry('debian-binary', debianBinary, mtimeSec),
    buildArEntry('control.tar.gz', controlTarGz, mtimeSec),
    buildArEntry('data.tar.gz', dataTarGz, mtimeSec),
  ]);

  fs.writeFileSync(outputIpkPath, ipkBuf);
}

function parseTarEntries(tarBuf) {
  const entries = new Map();
  let offset = 0;
  while (offset + 512 <= tarBuf.length) {
    const header = tarBuf.subarray(offset, offset + 512);
    offset += 512;
    if (header.every((b) => b === 0)) break;

    const rawName = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const rawPrefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const fullName = rawPrefix ? `${rawPrefix}/${rawName}` : rawName;
    const sizeOct = header.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim();
    const size = sizeOct ? parseInt(sizeOct, 8) : 0;
    const typeFlag = String.fromCharCode(header[156] || 48);

    const data = typeFlag === '5' ? Buffer.alloc(0) : tarBuf.subarray(offset, offset + size);
    entries.set(fullName, { typeFlag, size, data });

    if (size > 0 && typeFlag !== '5') {
      const blocks = Math.ceil(size / 512) * 512;
      offset += blocks;
    }
  }
  return entries;
}

function verifyIpkArchive(ipkPath, appId) {
  const buf = fs.readFileSync(ipkPath);
  assert.equal(buf.subarray(0, 8).toString('ascii'), '!<arch>\n', 'IPK must have valid ar magic');

  const arFiles = new Map();
  let offset = 8;
  while (offset + 60 <= buf.length) {
    const hdr = buf.subarray(offset, offset + 60);
    offset += 60;
    const name = hdr.subarray(0, 16).toString('ascii').trim().replace(/\/$/, '');
    const size = parseInt(hdr.subarray(48, 58).toString('ascii').trim(), 10);
    assert.ok(Number.isFinite(size) && size >= 0, `Invalid ar entry size for ${name}`);
    const data = buf.subarray(offset, offset + size);
    arFiles.set(name, data);
    offset += size + (size % 2);
  }

  assert.equal(arFiles.get('debian-binary')?.toString('ascii'), '2.0\n', 'Invalid debian-binary');
  assert.ok(arFiles.has('control.tar.gz'), 'IPK missing control.tar.gz');
  assert.ok(arFiles.has('data.tar.gz'), 'IPK missing data.tar.gz');

  const controlEntries = parseTarEntries(zlib.gunzipSync(arFiles.get('control.tar.gz')));
  assert.ok(
    controlEntries.has('./control') || controlEntries.has('control'),
    'control.tar.gz missing control file',
  );

  const dataEntries = parseTarEntries(zlib.gunzipSync(arFiles.get('data.tar.gz')));
  const appPrefix = `./usr/palm/applications/${appId}`;
  for (const relFile of ['appinfo.json', 'index.html', 'icon.png', 'largeIcon.png', 'splash.png']) {
    const hit =
      dataEntries.get(`${appPrefix}/${relFile}`) ||
      dataEntries.get(`usr/palm/applications/${appId}/${relFile}`);
    assert.ok(hit && hit.size > 0, `IPK data.tar.gz missing or empty: ${relFile}`);
  }
  console.log(`Verified IPK archive entries cleanly (${buf.length} bytes): ${ipkPath}`);
}

function hasAresPackageCli() {
  try {
    execFileSync(process.platform === 'win32' ? 'where' : 'which', ['ares-package'], {
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const appInfoPath = path.join(WEBOS_DIR, 'appinfo.json');
  const appInfo = JSON.parse(fs.readFileSync(appInfoPath, 'utf8'));

  await generateWebOsAssets();

  console.log('Building CINEVA IPTV client with VITE_WEBOS_BUILD=true...');
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  execFileSync(npmCmd, ['--workspace=client', 'run', 'build'], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      VITE_WEBOS_BUILD: 'true',
      VITE_BACKEND_URL: process.env.VITE_BACKEND_URL || 'https://nova-stream-lxlf.onrender.com',
      VITE_DEVICE_API_BASE:
        process.env.VITE_DEVICE_API_BASE || 'https://nova-stream-lxlf.onrender.com',
      TEMP: 'd:\\temp',
      TMP: 'd:\\temp',
    },
  });

  // Copy appinfo.json and required webOS PNG assets into webos/stage/
  for (const asset of ['appinfo.json', 'icon.png', 'largeIcon.png', 'splash.png']) {
    fs.copyFileSync(path.join(WEBOS_DIR, asset), path.join(STAGE_DIR, asset));
  }

  // Ensure all asset references inside webos/stage/index.html are relative (./...)
  const stageIndexPath = path.join(STAGE_DIR, 'index.html');
  let stageHtml = fs.readFileSync(stageIndexPath, 'utf8');
  stageHtml = stageHtml.replace(
    /(href|src|content)="\/(favicon\.ico|favicon-32x32\.png|icon-192\.png|icon-512\.png|apple-touch-icon\.png)"/gi,
    '$1="./$2"',
  );
  fs.writeFileSync(stageIndexPath, stageHtml, 'utf8');

  assert.equal(
    /<(?:script|link)\b[^>]*\b(?:src|href)="\/[^/]/i.test(stageHtml),
    false,
    'webos/stage/index.html must use relative ./ paths for file:// packaging',
  );

  const ipkFilename = `${appInfo.id}_${appInfo.version}_all.ipk`;
  const outputIpkPath = path.join(WEBOS_DIR, ipkFilename);
  if (fs.existsSync(outputIpkPath)) {
    fs.unlinkSync(outputIpkPath);
  }

  if (hasAresPackageCli()) {
    console.log('Packaging .ipk via ares-package CLI...');
    execFileSync(process.platform === 'win32' ? 'ares-package.cmd' : 'ares-package', [
      '-o',
      WEBOS_DIR,
      STAGE_DIR,
    ], {
      cwd: ROOT,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
  } else {
    console.log('ares-package CLI not installed globally; using built-in POSIX .ipk packager...');
    packageIpkFallback(appInfo, STAGE_DIR, outputIpkPath);
  }

  verifyIpkArchive(outputIpkPath, appInfo.id);
  console.log(`\nFINAL_WEBOS_IPK=${outputIpkPath}`);
}

await main();
