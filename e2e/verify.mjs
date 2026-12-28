import { execFileSync, spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

process.env.TEMP = 'd:\\temp';
process.env.TMP = 'd:\\temp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CHROME_PATH = 'D:\\playwright-browsers\\chromium-1255\\chrome-win64\\chrome.exe';

const MOCK_URL = 'http://127.0.0.1:3002';
const APP_URL = 'http://127.0.0.1:7860';

async function waitForHttp(url, timeoutMs = 20_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function startProc(cmd, args, cwd, env = {}) {
  return spawn(cmd, args, {
    cwd,
    env: { ...process.env, TEMP: 'd:\\temp', TMP: 'd:\\temp', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

async function run() {
  const tsxCli = path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const mockProc = startProc(
    process.execPath,
    [tsxCli, 'mock-xtream.ts'],
    path.join(ROOT, 'server'),
    { MOCK_PORT: '3002' },
  );

  const serverProc = startProc(
    process.execPath,
    [path.join(ROOT, 'server', 'dist', 'src', 'index.js')],
    ROOT,
    { NODE_ENV: 'production' },
  );

  let mockLogs = '';
  let serverLogs = '';
  mockProc.stdout.on('data', (d) => (mockLogs += d.toString()));
  mockProc.stderr.on('data', (d) => (mockLogs += d.toString()));
  serverProc.stdout.on('data', (d) => (serverLogs += d.toString()));
  serverProc.stderr.on('data', (d) => (serverLogs += d.toString()));

  let browser;
  try {
    await waitForHttp(`${MOCK_URL}/player_api.php?username=demo&password=demo123`);
    await waitForHttp(`${APP_URL}/api/health`);

    // Verify /api/health payload on default Hugging Face Spaces port 7860
    const healthRes = await fetch(`${APP_URL}/api/health`);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.status, 'ok', '/api/health must return status="ok"');
    assert.equal(typeof healthJson.uptime, 'number', '/api/health must return numeric uptime');
    assert.equal(healthJson.mode, 'production', '/api/health must return mode="production"');

    browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-gpu',
        '--autoplay-policy=no-user-gesture-required',
      ],
    });

    const context = await browser.newContext({
      viewport: { width: 1366, height: 820 },
    });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(String(err));
    });

    // 1. Load Onboarding & verify RTL + pure BYOP (empty inputs)
    await page.goto(APP_URL, { waitUntil: 'networkidle' });
    const dir = await page.evaluate(() => document.documentElement.dir);
    assert.equal(dir, 'rtl', 'Default document direction must be RTL');
    const prefilledServer = await page.getByTestId('input-server-url').inputValue();
    assert.equal(prefilledServer, '', 'BYOP form must not bundle prefilled credentials');

    // Verify QR pairing session code rendered on screen
    const pairingCode = await page.getByTestId('pairing-code').textContent();
    assert.match(pairingCode?.trim() || '', /^\d{6}$/, 'QR pairing 6-digit code must render');

    // 1b. Legal pages (Privacy Policy & Terms of Service) via /#/privacy and /#/terms
    await page.getByTestId('link-privacy').click();
    await page.getByTestId('legal-page-privacy').waitFor({ state: 'visible' });
    const privacyText = await page.getByTestId('legal-page-privacy').textContent();
    assert.ok(privacyText?.includes('BYOP'), 'Privacy Policy must state BYOP notice');
    await page.getByTestId('btn-legal-lang').click();
    assert.equal(await page.evaluate(() => document.documentElement.dir), 'ltr');
    await page.getByTestId('btn-legal-lang').click();
    assert.equal(await page.evaluate(() => document.documentElement.dir), 'rtl');
    await page.getByTestId('btn-legal-back').click();
    await page.getByTestId('input-server-url').waitFor({ state: 'visible' });

    await page.getByTestId('link-terms').click();
    await page.getByTestId('legal-page-terms').waitFor({ state: 'visible' });
    await page.getByTestId('btn-legal-back').click();
    await page.getByTestId('input-server-url').waitFor({ state: 'visible' });

    // 2. Test invalid login -> friendly Arabic error
    await page.getByTestId('input-server-url').fill(MOCK_URL);
    await page.getByTestId('input-username').fill('invalid_user');
    await page.getByTestId('input-password').fill('wrong_pass');
    await page.getByTestId('btn-xtream-submit').click();
    const errText = await page.getByTestId('login-error').textContent();
    assert.ok(errText && errText.includes('غير صحيحة'), `Expected Arabic error, got: ${errText}`);

    // 3. Valid login -> Dashboard with active status & Arabic expiry date
    await page.getByTestId('input-username').fill('demo');
    await page.getByTestId('input-password').fill('demo123');
    await page.getByTestId('btn-xtream-submit').click();
    await page.getByTestId('subscription-footer').waitFor({ state: 'visible', timeout: 15_000 });
    const statusBadge = await page.getByTestId('subscription-status-badge').textContent();
    assert.equal(statusBadge?.trim(), 'نشط', 'Subscription badge should show active in Arabic');
    const expiryText = await page.getByTestId('subscription-expiry').textContent();
    assert.ok(expiryText && expiryText.length > 4, 'Expiry date should be formatted');

    // Check no horizontal overflow on Dashboard
    const dashOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2,
    );
    assert.equal(dashOverflow, false, 'Dashboard must not overflow horizontally');

    // 4. Live TV -> render channels -> open player -> verify stream initializes & plays
    await page.getByTestId('card-live-tv').click();
    const firstChannel = page.getByTestId('channel-item-1001');
    await firstChannel.waitFor({ state: 'visible' });
    await firstChannel.click();

    await page.getByTestId('video-player-overlay').waitFor({ state: 'visible' });
    const liveRouteBadge = await page.getByTestId('player-route-badge').textContent();
    assert.ok(liveRouteBadge?.includes('Direct'), `Smart mode should start Direct, got: ${liveRouteBadge}`);
    const liveVideoStats = await page.evaluate(async () => {
      const video = document.querySelector('[data-testid="video-player-overlay"] video');
      if (!video) return { found: false };
      const deadline = Date.now() + 7000;
      while (Date.now() < deadline) {
        if (video.readyState >= 2 || video.currentTime > 0) break;
        await new Promise((r) => setTimeout(r, 150));
      }
      return {
        found: true,
        readyState: video.readyState,
        currentTime: video.currentTime,
        paused: video.paused,
        error: video.error ? video.error.code : null,
        canPlayMp4: video.canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"'),
      };
    });
    assert.equal(liveVideoStats.found, true, 'Live player <video> element must mount');
    assert.equal(liveVideoStats.error, null, `Live video error code: ${liveVideoStats.error}`);
    assert.ok(
      liveVideoStats.readyState >= 2 || liveVideoStats.currentTime > 0,
      `Live stream did not reach playable readyState: ${JSON.stringify(liveVideoStats)}`,
    );

    await page.getByTestId('btn-player-close').click();
    await page.getByTestId('btn-nav-back').click();

    // 5. Movies -> Movie Details -> Play MP4 via /api/stream
    await page.getByTestId('card-movies').click();
    await page.getByTestId('movie-card-2003').waitFor({ state: 'visible' });
    await page.getByTestId('movie-card-2003').click();
    await page.getByTestId('movie-detail-modal').waitFor({ state: 'visible' });
    await page.getByTestId('btn-movie-play').click();
    await page.getByTestId('video-player-overlay').waitFor({ state: 'visible' });

    const vodStats = await page.evaluate(async () => {
      const video = document.querySelector('[data-testid="video-player-overlay"] video');
      if (!video) return { found: false };
      const deadline = Date.now() + 7000;
      while (Date.now() < deadline) {
        if (video.readyState >= 2 && video.currentTime > 0.1) break;
        await new Promise((r) => setTimeout(r, 150));
      }
      return {
        found: true,
        readyState: video.readyState,
        currentTime: video.currentTime,
        duration: video.duration,
        error: video.error ? video.error.code : null,
      };
    });
    assert.equal(vodStats.found, true, 'VOD player <video> element must mount');
    assert.equal(vodStats.error, null, `VOD video error: ${vodStats.error}`);
    assert.ok(vodStats.readyState >= 2, `VOD video readyState expected >=2, got ${vodStats.readyState}`);

    await page.getByTestId('btn-player-close').click();
    await page.getByTestId('movie-detail-modal').waitFor({ state: 'visible' });
    await page.getByTestId('btn-modal-close').click();
    await page.getByTestId('movie-detail-modal').waitFor({ state: 'hidden' });
    await page.getByTestId('btn-nav-back').click();

    // 6. Series -> Details -> Season tabs -> Play Episode
    await page.getByTestId('card-series').click();
    await page.getByTestId('series-card-3002').waitFor({ state: 'visible' });
    await page.getByTestId('series-card-3002').click();
    await page.getByTestId('series-detail-modal').waitFor({ state: 'visible' });
    await page.getByTestId('season-tab-2').waitFor({ state: 'visible' });
    await page.getByTestId('season-tab-2').click();
    await page.getByTestId('episode-btn-1').waitFor({ state: 'visible' });
    await page.getByTestId('episode-btn-1').click();
    await page.getByTestId('video-player-overlay').waitFor({ state: 'visible' });

    const seriesStats = await page.evaluate(async () => {
      const video = document.querySelector('[data-testid="video-player-overlay"] video');
      if (!video) return { found: false };
      const deadline = Date.now() + 7000;
      while (Date.now() < deadline) {
        if (video.readyState >= 2) break;
        await new Promise((r) => setTimeout(r, 150));
      }
      return {
        found: true,
        readyState: video.readyState,
        error: video.error ? video.error.code : null,
      };
    });
    assert.equal(seriesStats.found, true, 'Series player <video> element must mount');
    assert.equal(seriesStats.error, null, `Series video error: ${seriesStats.error}`);
    assert.ok(
      seriesStats.readyState >= 2,
      `Series video readyState expected >=2, got ${seriesStats.readyState}`,
    );

    await page.getByTestId('btn-player-close').click();
    await page.getByTestId('series-detail-modal').waitFor({ state: 'visible' });
    await page.getByTestId('btn-modal-close').click();
    await page.getByTestId('btn-nav-back').click();

    // 7. Recently Added -> strictly sorted descending by timestamp (`العاصفة الرقمية 2026` first!)
    await page.getByTestId('quick-recent').click();
    await page.getByTestId('recently-added-grid').waitFor({ state: 'visible' });
    const firstRecentTitle = await page.getByTestId('recent-item-card').first().textContent();
    assert.ok(
      firstRecentTitle?.includes('العاصفة الرقمية 2026'),
      `Newest item should appear first, got: ${firstRecentTitle}`,
    );
    await page.getByTestId('btn-nav-back').click();

    // 8. Global Search -> Arabic normalization (`احمد` matches `أحمد`)
    await page.getByTestId('btn-global-search').click();
    await page.getByTestId('global-search-input').fill('احمد');
    await page.waitForTimeout(300);
    const searchText = await page.getByTestId('global-search-modal').textContent();
    assert.ok(searchText?.includes('قناة أحمد الرياضية 1'), 'Search must match Arabic Alef variants');
    assert.ok(searchText?.includes('مغامرة أحمد الكبرى'), 'Search must match Movies as well');
    assert.ok(searchText?.includes('يوميات أحمد'), 'Search must match Series as well');
    await page.getByTestId('btn-search-close').click();

    // 9. Multi-Screen -> 2 players -> 4 players -> audio focus switch
    await page.getByTestId('quick-multiscreen').click();
    await page.getByTestId('multiscreen-slot-0').waitFor({ state: 'visible' });
    let videoCount = await page.locator('video').count();
    assert.equal(videoCount, 2, 'Multi-Screen 2x1 must mount 2 video players');

    await page.getByTestId('btn-layout-4').click();
    videoCount = await page.locator('video').count();
    assert.equal(videoCount, 4, 'Multi-Screen 2x2 must mount 4 video players');

    await page.getByTestId('multiscreen-audio-2').click();
    const mutedStates = await page.evaluate(() =>
      Array.from(document.querySelectorAll('video')).map((v) => v.muted),
    );
    assert.deepEqual(
      mutedStates,
      [true, true, false, true],
      `Audio focus should unmute only slot 2, got ${JSON.stringify(mutedStates)}`,
    );
    await page.getByTestId('btn-nav-back').click();

    // 10. Keyboard / D-Pad spatial navigation (ArrowLeft, ArrowRight, ArrowDown, Enter, Escape)
    await page.getByTestId('card-movies').focus();
    const focusedBefore = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
    await page.keyboard.press('ArrowLeft');
    const focusedAfterLeft = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
    await page.keyboard.press('ArrowRight');
    const focusedAfterRight = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
    await page.keyboard.press('ArrowDown');
    const focusedAfterDown = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
    assert.notEqual(focusedBefore, focusedAfterLeft, 'D-Pad ArrowLeft must move focus');
    assert.notEqual(focusedAfterLeft, focusedAfterRight, 'D-Pad ArrowRight must move focus');
    assert.notEqual(focusedAfterRight, focusedAfterDown, 'D-Pad ArrowDown must move focus');

    // Test Enter & Escape on D-Pad
    await page.getByTestId('card-movies').focus();
    await page.keyboard.press('Enter');
    await page.getByTestId('movie-card-2003').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.getByTestId('card-movies').waitFor({ state: 'visible' });

    // 10b. Structured TV Remote Category & Content D-Pad Navigation + Legacy WebOS keyCode
    await page.getByTestId('card-live-tv').click();
    await page.getByTestId('live-cat-0').waitFor({ state: 'visible' });
    await page.getByTestId('channel-item-1001').waitFor({ state: 'visible' });
    await page.waitForTimeout(100);

    const getNavState = () =>
      page.evaluate(() => ({
        group: document.activeElement?.getAttribute('data-nav-group'),
        index: document.activeElement?.getAttribute('data-nav-index'),
        active: document.activeElement?.getAttribute('data-nav-active'),
        testId: document.activeElement?.getAttribute('data-testid'),
      }));

    // Auto-focus lands in categories on screen open, and recovers if focus is lost
    let navState = await getNavState();
    assert.equal(navState.group, 'categories', `Expected initial focus in categories, got ${JSON.stringify(navState)}`);

    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await page.keyboard.press('ArrowDown');
    navState = await getNavState();
    assert.equal(navState.group, 'categories', 'First Arrow press from lost focus must restore category focus');

    // Linear category stepping 0 -> 1 -> 2 -> 3 -> 2
    await page.getByTestId('live-cat-0').focus();
    await page.keyboard.press('ArrowDown');
    navState = await getNavState();
    assert.deepEqual([navState.group, navState.index], ['categories', '1'], 'ArrowDown from cat 0 must focus cat 1');

    await page.keyboard.press('ArrowDown');
    navState = await getNavState();
    assert.deepEqual([navState.group, navState.index], ['categories', '2'], 'ArrowDown from cat 1 must focus cat 2');

    await page.keyboard.press('ArrowDown');
    navState = await getNavState();
    assert.deepEqual([navState.group, navState.index], ['categories', '3'], 'ArrowDown from cat 2 must focus cat 3');

    await page.keyboard.press('ArrowUp');
    navState = await getNavState();
    assert.deepEqual([navState.group, navState.index], ['categories', '2'], 'ArrowUp from cat 3 must focus cat 2');

    // Legacy LG WebOS keyCode=40 dispatch must preventDefault and move 2 -> 3
    const legacyPrevented = await page.evaluate(() => {
      const evt = new KeyboardEvent('keydown', {
        key: '',
        keyCode: 40,
        which: 40,
        bubbles: true,
        cancelable: true,
      });
      window.dispatchEvent(evt);
      return evt.defaultPrevented;
    });
    assert.equal(legacyPrevented, true, 'Legacy TV keyCode 40 must call preventDefault()');
    navState = await getNavState();
    assert.deepEqual([navState.group, navState.index], ['categories', '3'], 'Legacy keyCode 40 must move cat 2 -> 3');

    // Enter selects category 0, ArrowLeft (RTL) jumps to first channel, ArrowDown steps channel, ArrowRight returns to active category
    await page.getByTestId('live-cat-0').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowLeft');
    navState = await getNavState();
    assert.deepEqual([navState.group, navState.index], ['content', '0'], 'RTL ArrowLeft from categories must jump to content[0]');

    await page.keyboard.press('ArrowDown');
    navState = await getNavState();
    assert.deepEqual([navState.group, navState.index], ['content', '1'], 'ArrowDown in Live channels must move to content[1]');

    await page.keyboard.press('ArrowRight');
    navState = await getNavState();
    assert.equal(navState.group, 'categories', 'RTL ArrowRight from channels must return to categories');
    assert.equal(navState.active, 'true', 'Returning from channels must focus the active category');

    await page.keyboard.press('Escape');
    await page.getByTestId('card-movies').waitFor({ state: 'visible' });

    // Movies Grid RTL navigation: categories <-> grid columns
    await page.getByTestId('card-movies').click();
    await page.getByTestId('movies-cat-0').waitFor({ state: 'visible' });
    await page.getByTestId('movie-card-2003').waitFor({ state: 'visible' });
    await page.getByTestId('movies-cat-0').focus();

    await page.keyboard.press('ArrowLeft');
    navState = await getNavState();
    assert.deepEqual([navState.group, navState.index], ['content', '0'], 'RTL ArrowLeft from Movies category must jump to movie[0]');

    await page.keyboard.press('ArrowLeft');
    navState = await getNavState();
    assert.deepEqual([navState.group, navState.index], ['content', '1'], 'RTL ArrowLeft in Movies grid must move to movie[1]');

    await page.keyboard.press('ArrowRight');
    navState = await getNavState();
    assert.deepEqual([navState.group, navState.index], ['content', '0'], 'RTL ArrowRight in Movies grid must move back to movie[0]');

    await page.keyboard.press('ArrowRight');
    navState = await getNavState();
    assert.equal(navState.group, 'categories', 'RTL ArrowRight from rightmost Movies column must jump back to active category');
    assert.equal(navState.active, 'true', 'Must jump back to active Movies category');

    await page.keyboard.press('Escape');
    await page.getByTestId('card-movies').waitFor({ state: 'visible' });

    // 10c. LG Remote Back (keyCode=461 / Escape) on top-level Dashboard -> Exit Confirm Modal
    await page.evaluate(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: '',
          keyCode: 461,
          which: 461,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await page.getByTestId('exit-confirm-modal').waitFor({ state: 'visible' });
    await page.waitForTimeout(80);
    const exitCancelFocused = await page.evaluate(() =>
      document.activeElement?.getAttribute('data-testid'),
    );
    assert.equal(
      exitCancelFocused,
      'btn-exit-cancel',
      'Exit modal must auto-focus Cancel button to prevent accidental exits',
    );
    await page.keyboard.press('Escape');
    await page.getByTestId('exit-confirm-modal').waitFor({ state: 'hidden' });

    // 11. Settings -> Playback Mode switch (Smart -> Proxy) & Language toggle AR <-> EN
    await page.getByTestId('btn-settings').click();
    await page.getByTestId('btn-mode-proxy').click();
    await page.getByTestId('btn-lang-en').click();
    const dirEn = await page.evaluate(() => document.documentElement.dir);
    assert.equal(dirEn, 'ltr', 'Switching to English must set dir="ltr"');
    await page.getByTestId('btn-lang-ar').click();
    const dirAr = await page.evaluate(() => document.documentElement.dir);
    assert.equal(dirAr, 'rtl', 'Switching back to Arabic must set dir="rtl"');
    await page.getByTestId('btn-nav-back').click();

    // Verify Proxy route badge when user explicitly chooses Proxy mode
    await page.getByTestId('card-live-tv').click();
    await page.getByTestId('channel-item-1001').waitFor({ state: 'visible' });
    await page.getByTestId('channel-item-1001').click();
    await page.getByTestId('video-player-overlay').waitFor({ state: 'visible' });
    const proxyBadgeText = await page.getByTestId('player-route-badge').textContent();
    assert.ok(proxyBadgeText?.includes('Proxy'), `Proxy mode should show Proxy badge, got: ${proxyBadgeText}`);
    await page.getByTestId('btn-player-close').click();
    await page.getByTestId('btn-nav-back').click();

    // 12. Full End-to-End QR Pairing Phone Submit -> Auto-Fill Form + Focus Submit -> TV Login
    const tvContext = await browser.newContext({ viewport: { width: 1366, height: 820 } });
    const tvPage = await tvContext.newPage();
    tvPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[tvPage] ${msg.text()}`);
    });
    tvPage.on('pageerror', (err) => pageErrors.push(`[tvPage] ${String(err)}`));

    await tvPage.goto(APP_URL, { waitUntil: 'networkidle' });
    const tvPairCode = (await tvPage.getByTestId('pairing-code').textContent())?.trim() || '';
    assert.match(tvPairCode, /^\d{6}$/, 'TV onboarding must show 6-digit QR pairing code');

    const phonePage = await tvContext.newPage();
    phonePage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[phonePage] ${msg.text()}`);
    });
    phonePage.on('pageerror', (err) => pageErrors.push(`[phonePage] ${String(err)}`));

    await phonePage.goto(`${APP_URL}/#/pair/${tvPairCode}`, { waitUntil: 'networkidle' });
    await phonePage.getByTestId('pair-input-name').fill('  تلفاز الصالة  ');
    // Simulate WhatsApp/Telegram mobile copy-paste with invisible RLM + trailing slash
    await phonePage.getByTestId('pair-input-server-url').fill(`\u200F  ${MOCK_URL}/  `);
    await phonePage.getByTestId('pair-input-username').fill(' demo ');
    await phonePage.getByTestId('pair-input-password').fill(' demo123 ');
    await phonePage.getByTestId('pair-btn-submit').click();

    await phonePage.getByTestId('pair-success').waitFor({ state: 'visible', timeout: 10_000 });
    await tvPage.getByTestId('qr-received-badge').waitFor({ state: 'visible', timeout: 10_000 });

    // Assert TV form fields were auto-filled cleanly and submit button received focus
    assert.equal(await tvPage.getByTestId('input-profile-name').inputValue(), 'تلفاز الصالة');
    assert.equal(await tvPage.getByTestId('input-server-url').inputValue(), MOCK_URL);
    assert.equal(await tvPage.getByTestId('input-username').inputValue(), 'demo');
    assert.equal(await tvPage.getByTestId('input-password').inputValue(), 'demo123');
    const focusedTestId = await tvPage.evaluate(() =>
      document.activeElement?.getAttribute('data-testid'),
    );
    assert.equal(
      focusedTestId,
      'btn-xtream-submit',
      'Focus must move automatically to the Connect submit button after QR receive',
    );

    // One-press OK/Enter logs straight into Dashboard
    await tvPage.keyboard.press('Enter');
    await tvPage.getByTestId('subscription-footer').waitFor({ state: 'visible', timeout: 15_000 });
    const tvPairStatus = await tvPage.getByTestId('subscription-status-badge').textContent();
    assert.equal(tvPairStatus?.trim(), 'نشط', 'TV must login to active Dashboard on submit');
    await tvContext.close();

    // 13. Mobile Viewport (390x844) UX -> collapsed QR toggle, bottom nav, mobile categories drawer, zero overflow
    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobilePage = await mobileContext.newPage();
    mobilePage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[mobilePage] ${msg.text()}`);
    });
    mobilePage.on('pageerror', (err) => pageErrors.push(`[mobilePage] ${String(err)}`));

    await mobilePage.goto(APP_URL, { waitUntil: 'networkidle' });
    await mobilePage.getByTestId('btn-toggle-mobile-qr').waitFor({ state: 'visible' });
    const qrHiddenByDefault = await mobilePage.getByTestId('pairing-code').isVisible();
    assert.equal(qrHiddenByDefault, false, 'QR panel must be collapsed by default on mobile');

    const mobileOnboardOverflow = await mobilePage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2,
    );
    assert.equal(mobileOnboardOverflow, false, 'Mobile onboarding must not overflow horizontally');

    await mobilePage.getByTestId('input-server-url').fill(MOCK_URL);
    await mobilePage.getByTestId('input-username').fill('demo');
    await mobilePage.getByTestId('input-password').fill('demo123');
    await mobilePage.getByTestId('btn-xtream-submit').click();

    await mobilePage.getByTestId('mobile-bottom-nav').waitFor({ state: 'visible', timeout: 15_000 });
    const mobileDashOverflow = await mobilePage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2,
    );
    assert.equal(mobileDashOverflow, false, 'Mobile dashboard must not overflow horizontally');

    await mobilePage.getByTestId('mobile-nav-movies').click();
    await mobilePage.getByTestId('btn-mobile-categories').waitFor({ state: 'visible' });
    await mobilePage.getByTestId('btn-mobile-categories').click();
    await mobilePage.getByTestId('mobile-categories-drawer').waitFor({ state: 'visible' });
    await mobilePage.getByTestId('btn-close-mobile-categories').click();
    await mobileContext.close();

    // 14. Device ID visibility (Onboarding + Settings), Privacy Policy notice, /#/admin route, & AccessBlockedModal
    const deviceContext = await browser.newContext({ viewport: { width: 1366, height: 820 } });
    const devicePage = await deviceContext.newPage();
    devicePage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[devicePage] ${msg.text()}`);
    });
    devicePage.on('pageerror', (err) => pageErrors.push(`[devicePage] ${String(err)}`));

    await devicePage.goto(APP_URL, { waitUntil: 'networkidle' });
    const onboardingDeviceBadge = await devicePage.getByTestId('onboarding-device-id').textContent();
    const idMatch = onboardingDeviceBadge?.match(/CNV-[A-Z0-9]{4}-[A-Z0-9]{4}/);
    assert.ok(idMatch, `Onboarding must display CNV-XXXX-XXXX Device ID, got: ${onboardingDeviceBadge}`);
    const generatedDeviceId = idMatch[0];

    // Check Privacy Policy mentions anonymous Device ID
    await devicePage.getByTestId('link-privacy').click();
    await devicePage.getByTestId('legal-page-privacy').waitFor({ state: 'visible' });
    const privacyContent = await devicePage.getByTestId('legal-page-privacy').textContent();
    assert.ok(
      privacyContent?.includes('Device ID') || privacyContent?.includes('معرّف جهاز'),
      'Privacy Policy must mention anonymous Device ID notice',
    );
    await devicePage.getByTestId('btn-legal-back').click();

    // Log in and verify Dashboard footer & Settings show the exact same persistent Device ID
    await devicePage.getByTestId('input-server-url').fill(MOCK_URL);
    await devicePage.getByTestId('input-username').fill('demo');
    await devicePage.getByTestId('input-password').fill('demo123');
    await devicePage.getByTestId('btn-xtream-submit').click();
    await devicePage.getByTestId('subscription-footer').waitFor({ state: 'visible', timeout: 15_000 });
    const dashboardDeviceId = (await devicePage.getByTestId('dashboard-device-id').textContent())?.trim();
    const dashboardDeviceDir = await devicePage.getByTestId('dashboard-device-id').getAttribute('dir');
    assert.equal(dashboardDeviceId, generatedDeviceId, 'Dashboard footer must display the same persistent Device ID');
    assert.equal(dashboardDeviceDir, 'ltr', 'Dashboard Device ID code must use dir="ltr"');
    await devicePage.getByTestId('btn-settings').click();
    const settingsDeviceId = (await devicePage.getByTestId('settings-device-id').textContent())?.trim();
    assert.equal(settingsDeviceId, generatedDeviceId, 'Settings must display the same persistent Device ID');

    // Mock heartbeat returning allowed: false -> AccessBlockedModal appears, then recovers when re-allowed
    let blockHeartbeat = true;
    await devicePage.route('**/api/device*/heartbeat', async (route) => {
      if (blockHeartbeat) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            allowed: false,
            status: 'blocked',
            expires_at: null,
            support_contact: 'Support: @cineva',
          }),
        });
      } else {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            allowed: true,
            status: 'active',
            expires_at: null,
            support_contact: 'Support: @cineva',
          }),
        });
      }
    });

    await devicePage.reload({ waitUntil: 'networkidle' });
    await devicePage.getByTestId('access-blocked-modal').waitFor({ state: 'visible' });
    assert.equal(
      (await devicePage.getByTestId('blocked-device-id').textContent())?.trim(),
      generatedDeviceId,
      'AccessBlockedModal must display the Device ID',
    );
    const supportText = await devicePage.getByTestId('blocked-support-contact').textContent();
    assert.ok(supportText?.includes('@cineva'), 'AccessBlockedModal must display support_contact');

    blockHeartbeat = false;
    await devicePage.getByTestId('btn-check-activation').click();
    await devicePage.getByTestId('access-blocked-modal').waitFor({ state: 'hidden' });

    // Verify /#/admin renders Admin Login cleanly
    await devicePage.goto(`${APP_URL}/#/admin`, { waitUntil: 'networkidle' });
    await devicePage.getByTestId('admin-login-screen').waitFor({ state: 'visible' });
    await deviceContext.close();

    // 15. UX Improvements: EPG removed from Dashboard & Live TV, Continue Watching (×) removal, and Up/Down Scroll Controls
    assert.equal(
      await page.getByTestId('quick-epg').count(),
      0,
      'EPG shortcut card must be removed from Dashboard',
    );
    const dashBodyText = await page.locator('main').textContent();
    assert.ok(
      !dashBodyText?.includes('دليل البرامج'),
      'Dashboard must not display دليل البرامج',
    );

    // Seed Continue Watching entry in persisted store, reload, and test × removal without launching player
    await page.evaluate(() => {
      const raw = localStorage.getItem('nova-stream-store-v1');
      const parsed = raw ? JSON.parse(raw) : { state: {}, version: 0 };
      const pid = parsed.state?.activeProfileId;
      if (!pid) throw new Error('Missing activeProfileId in store');
      parsed.state.watchProgressByProfile = {
        ...(parsed.state.watchProgressByProfile || {}),
        [pid]: {
          'vod:2003': {
            key: 'vod:2003',
            mediaType: 'vod',
            itemId: '2003',
            title: 'العاصفة الرقمية 2026',
            streamUrl: 'http://127.0.0.1:3002/movie/demo/demo123/2003.mp4',
            position: 120,
            duration: 600,
            updatedAt: Date.now(),
          },
        },
      };
      localStorage.setItem('nova-stream-store-v1', JSON.stringify(parsed));
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('continue-card-vod:2003').waitFor({ state: 'visible' });
    await page.getByTestId('btn-remove-continue-vod:2003').click();
    await page.getByTestId('continue-card-vod:2003').waitFor({ state: 'hidden' });
    assert.equal(
      await page.getByTestId('video-player-overlay').count(),
      0,
      'Clicking × on Continue Watching card must not launch video player',
    );
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('subscription-footer').waitFor({ state: 'visible' });
    assert.equal(
      await page.getByTestId('continue-card-vod:2003').count(),
      0,
      'Continue Watching removal must persist across reload',
    );

    // Live TV: verify EPG tabs & "no program info" removed, and test ▲ / ▼ Scroll Controls
    await page.getByTestId('card-live-tv').click();
    await page.getByTestId('channel-item-1001').waitFor({ state: 'visible' });
    const liveSectionText = await page.locator('main').textContent();
    assert.ok(!liveSectionText?.includes('دليل البرامج'), 'Live TV must not display دليل البرامج tab');
    assert.ok(
      !liveSectionText?.includes('لا تتوفر بيانات برنامج حالياً'),
      'Live TV rows must not display no-program placeholder text',
    );

    const scrollUpBtn = page.getByTestId('live-channels-scroll-up');
    const scrollDownBtn = page.getByTestId('live-channels-scroll-down');
    await scrollDownBtn.waitFor({ state: 'visible' });
    assert.equal(await scrollUpBtn.isDisabled(), true, 'Scroll Up button must be disabled at top');
    assert.equal(await scrollDownBtn.isDisabled(), false, 'Scroll Down button must be enabled when overflowing');

    await scrollDownBtn.click();
    await page.waitForTimeout(350);
    const scrolledTop = await page.evaluate(() => {
      const btn = document.querySelector('[data-testid="live-channels-scroll-down"]');
      const scrollEl = btn?.parentElement?.previousElementSibling;
      return scrollEl ? scrollEl.scrollTop : 0;
    });
    assert.ok(scrolledTop > 50, `Expected channel list scrollTop > 50 after clicking Down, got ${scrolledTop}`);
    assert.equal(await scrollUpBtn.isDisabled(), false, 'Scroll Up button must become enabled after scrolling down');

    await scrollUpBtn.click();
    await page.waitForTimeout(450);
    const scrolledBackTop = await page.evaluate(() => {
      const btn = document.querySelector('[data-testid="live-channels-scroll-down"]');
      const scrollEl = btn?.parentElement?.previousElementSibling;
      return scrollEl ? scrollEl.scrollTop : -1;
    });
    assert.ok(scrolledBackTop < scrolledTop, `Expected scrollTop to decrease after clicking Up (was ${scrolledTop}, now ${scrolledBackTop})`);

    // 16. LG webOS Smart TV 1920x1080 D-Pad, IPTV Smarters Pro Dashboard, Back (461) Hierarchy & Player Remote
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('card-live-tv').waitFor({ state: 'visible', timeout: 15_000 });
    await page.waitForTimeout(120);
    const initialDashFocus = await page.evaluate(() =>
      document.activeElement?.getAttribute('data-testid'),
    );
    assert.equal(
      initialDashFocus,
      'card-live-tv',
      `Dashboard reload with saved profile must auto-focus card-live-tv, got ${initialDashFocus}`,
    );

    // ArrowDown from Live TV Hero card lands on Bottom Quick Strip; Quick Favorites opens & Back (461) returns
    await page.getByTestId('quick-continue').waitFor({ state: 'visible' });
    await page.getByTestId('quick-favorites').waitFor({ state: 'visible' });
    await page.getByTestId('quick-account-reload').waitFor({ state: 'visible' });
    await page.keyboard.press('ArrowDown');
    const quickFocus = await page.evaluate(() =>
      document.activeElement?.getAttribute('data-testid'),
    );
    assert.ok(
      quickFocus && quickFocus.startsWith('quick-'),
      `ArrowDown from Hero card must focus Bottom Quick Strip, got ${quickFocus}`,
    );

    await page.getByTestId('quick-favorites').click();
    await page.getByTestId('favorites-screen').waitFor({ state: 'visible' });
    await page.evaluate(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: '',
          keyCode: 461,
          which: 461,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await page.getByTestId('card-live-tv').waitFor({ state: 'visible' });

    // Live TV Player: OK/Enter toggles OSD, ArrowDown switches channel, Back (461) closes
    await page.getByTestId('card-live-tv').click();
    await page.getByTestId('channel-item-1001').waitFor({ state: 'visible' });
    await page.getByTestId('channel-item-1001').click();
    await page.getByTestId('video-player-overlay').waitFor({ state: 'visible' });
    const osdBeforeToggle = await page.getByTestId('player-osd').getAttribute('data-osd-visible');
    assert.equal(osdBeforeToggle, 'true', 'Player OSD should start visible');
    await page.keyboard.press('Enter');
    const osdAfterHide = await page.getByTestId('player-osd').getAttribute('data-osd-visible');
    assert.equal(osdAfterHide, 'false', 'Enter in player must toggle OSD hidden');
    await page.keyboard.press('Enter');
    const osdAfterShow = await page.getByTestId('player-osd').getAttribute('data-osd-visible');
    assert.equal(osdAfterShow, 'true', 'Enter again in player must toggle OSD visible');

    const titleBeforeZap = await page.locator('[data-testid="video-player-overlay"] h2').textContent();
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(100);
    const titleAfterZap = await page.locator('[data-testid="video-player-overlay"] h2').textContent();
    assert.notEqual(titleBeforeZap, titleAfterZap, 'ArrowDown in Live TV player must switch channels');

    await page.evaluate(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: '', keyCode: 461, which: 461, bubbles: true, cancelable: true }),
      );
    });
    await page.getByTestId('video-player-overlay').waitFor({ state: 'hidden' });
    await page.evaluate(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: '', keyCode: 461, which: 461, bubbles: true, cancelable: true }),
      );
    });
    await page.getByTestId('card-movies').waitFor({ state: 'visible' });

    // 4-Level Back (461) Hierarchy + VOD Seek: Player -> MovieDetailModal -> MoviesScreen -> Dashboard -> ExitConfirm
    await page.getByTestId('card-movies').click();
    await page.getByTestId('movie-card-2003').waitFor({ state: 'visible' });
    await page.getByTestId('movie-card-2003').click();
    await page.getByTestId('movie-detail-modal').waitFor({ state: 'visible' });
    await page.getByTestId('btn-movie-play').click();
    await page.getByTestId('video-player-overlay').waitFor({ state: 'visible' });

    await page.keyboard.press('ArrowRight');
    await page.getByTestId('player-seek-badge').waitFor({ state: 'visible' });
    const seekFwdText = await page.getByTestId('player-seek-badge').textContent();
    assert.equal(seekFwdText?.trim(), '+10s', 'ArrowRight in VOD player must seek +10s');

    await page.keyboard.press('ArrowLeft');
    const seekBackText = await page.getByTestId('player-seek-badge').textContent();
    assert.equal(seekBackText?.trim(), '-10s', 'ArrowLeft in VOD player must seek -10s');

    // Back 1: Player -> Details
    await page.evaluate(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: '', keyCode: 461, which: 461, bubbles: true, cancelable: true }),
      );
    });
    await page.getByTestId('video-player-overlay').waitFor({ state: 'hidden' });
    await page.getByTestId('movie-detail-modal').waitFor({ state: 'visible' });

    // Back 2: Details -> Movies Catalog
    await page.evaluate(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: '', keyCode: 461, which: 461, bubbles: true, cancelable: true }),
      );
    });
    await page.getByTestId('movie-detail-modal').waitFor({ state: 'hidden' });
    await page.getByTestId('movie-card-2003').waitFor({ state: 'visible' });

    // Back 3: Movies Catalog -> Dashboard
    await page.evaluate(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: '', keyCode: 461, which: 461, bubbles: true, cancelable: true }),
      );
    });
    await page.getByTestId('card-live-tv').waitFor({ state: 'visible' });

    // Back 4: Dashboard -> Exit Confirm Modal
    await page.evaluate(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: '', keyCode: 461, which: 461, bubbles: true, cancelable: true }),
      );
    });
    await page.getByTestId('exit-confirm-modal').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.getByTestId('exit-confirm-modal').waitFor({ state: 'hidden' });

    assert.equal(consoleErrors.length, 0, `Console errors detected: ${JSON.stringify(consoleErrors)}`);
    assert.equal(pageErrors.length, 0, `Uncaught page errors detected: ${JSON.stringify(pageErrors)}`);

    console.log('E2E VERIFICATION PASSED: All 16 checks succeeded with 0 console/page errors.');
  } catch (err) {
    console.error('E2E VERIFICATION FAILED:', err);
    console.error('--- Mock Xtream Logs ---\n', mockLogs);
    console.error('--- Proxy Server Logs ---\n', serverLogs);
    process.exitCode = 1;
  } finally {
    await browser?.close().catch(() => {});
    for (const proc of [mockProc, serverProc]) {
      if (!proc?.pid) continue;
      try {
        if (process.platform === 'win32') {
          execFileSync('taskkill', ['/F', '/T', '/PID', String(proc.pid)], { stdio: 'ignore' });
        } else {
          process.kill(proc.pid, 'SIGTERM');
        }
      } catch {
        // ignore
      }
    }
  }
}

await run();
