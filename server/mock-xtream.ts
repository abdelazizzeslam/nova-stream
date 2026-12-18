import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MEDIA_DIR = path.resolve(__dirname, 'mock-media');

const toBase64Utf8 = (value: string): string => Buffer.from(value, 'utf8').toString('base64');

function serveFileWithRange(req: Request, res: Response, filePath: string, contentType: string) {
  if (!fs.existsSync(filePath)) {
    res.status(404).send('Media file not found');
    return;
  }
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const rangeHeader = req.headers.range;

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', contentType);
  res.setHeader('Access-Control-Allow-Origin', '*');

  if (rangeHeader) {
    const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= fileSize) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', String(end - start + 1));
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.status(200);
  res.setHeader('Content-Length', String(fileSize));
  fs.createReadStream(filePath).pipe(res);
}

export function createMockXtreamApp(baseOriginOverride?: string): express.Express {
  const app = express();
  const getBaseOrigin = (req: Request) =>
    baseOriginOverride || `${req.protocol}://${req.get('host') || '127.0.0.1:3002'}`;

  const nowSec = Math.floor(Date.now() / 1000);
  const activeExp = String(nowSec + 365 * 86400);
  const expiredExp = String(nowSec - 30 * 86400);

  const liveCategories = [
    { category_id: '101', category_name: 'قنوات الرياضة', parent_id: 0 },
    { category_id: '102', category_name: 'أخبار وعامة', parent_id: 0 },
    { category_id: '103', category_name: 'أفلام ومسلسلات', parent_id: 0 },
    { category_id: '104', category_name: 'وثائقيات وأطفال', parent_id: 0 },
    { category_id: '105', category_name: 'Sports 4K VIP', parent_id: 0 },
  ];

  const liveStreamsData = [
    { id: 1001, name: 'قناة أحمد الرياضية 1', cat: '101', epg: 'ch_ahmad_1' },
    { id: 1002, name: 'NOVA Sport 1 4K', cat: '101', epg: 'ch_nova_s1' },
    { id: 1003, name: 'NOVA Sport 2 HD', cat: '101', epg: 'ch_nova_s2' },
    { id: 1004, name: 'الجزيرة الإخبارية HD', cat: '102', epg: 'ch_jazeera' },
    { id: 1005, name: 'العربية الإخبارية', cat: '102', epg: 'ch_arabia' },
    { id: 1006, name: 'تلفزيون المستقبل', cat: '102', epg: 'ch_future' },
    { id: 1007, name: 'NOVA Cinema 4K', cat: '103', epg: 'ch_cinema' },
    { id: 1008, name: 'سينما الشرق', cat: '103', epg: 'ch_sharq' },
    { id: 1009, name: 'دراما بلس', cat: '103', epg: 'ch_drama' },
    { id: 1010, name: 'ناشيونال جيوغرافيك', cat: '104', epg: 'ch_natgeo' },
    { id: 1011, name: 'عالم الطبيعة HD', cat: '104', epg: 'ch_nature' },
    { id: 1012, name: 'براعم الأطفال', cat: '104', epg: 'ch_kids' },
    { id: 1013, name: 'Premier League UHD', cat: '105', epg: 'ch_epl' },
    { id: 1014, name: 'Champions Arena 4K', cat: '105', epg: 'ch_ucl' },
    { id: 1015, name: 'Motorsport Live', cat: '105', epg: 'ch_motor' },
    { id: 1016, name: 'قناة أحمد الوثائقية', cat: '104', epg: 'ch_ahmad_doc' },
    { id: 1017, name: 'أخبار العالم 24', cat: '102', epg: 'ch_world24' },
    { id: 1018, name: 'كلاسيك أفلام', cat: '103', epg: 'ch_classic' },
  ];

  const vodCategories = [
    { category_id: '201', category_name: 'أفلام عربية', parent_id: 0 },
    { category_id: '202', category_name: 'أفلام أجنبية 4K', parent_id: 0 },
    { category_id: '203', category_name: 'أكشن وإثارة', parent_id: 0 },
    { category_id: '204', category_name: 'أنمي وعائلي', parent_id: 0 },
  ];

  // Intentionally NOT sorted by `added` descending so frontend sorting is genuinely exercised
  const vodStreamsData = [
    { id: 2001, name: 'ليلة في القاهرة', cat: '201', added: nowSec - 86400 * 12, rating: '7.8' },
    { id: 2002, name: 'السديم الأخير 4K', cat: '202', added: nowSec - 86400 * 3, rating: '8.4' },
    { id: 2003, name: 'العاصفة الرقمية 2026', cat: '203', added: nowSec - 60, rating: '9.1' },
    { id: 2004, name: 'مغامرة أحمد الكبرى', cat: '204', added: nowSec - 86400 * 25, rating: '8.0' },
    { id: 2005, name: 'Shadow Protocol', cat: '203', added: nowSec - 86400 * 6, rating: '7.6' },
    { id: 2006, name: 'الأفق البعيد', cat: '202', added: nowSec - 86400 * 1, rating: '8.7' },
    { id: 2007, name: 'صوت الصحراء', cat: '201', added: nowSec - 86400 * 18, rating: '7.2' },
    { id: 2008, name: 'Cyber Horizon', cat: '202', added: nowSec - 3600 * 5, rating: '8.9' },
    { id: 2009, name: 'بطل المجرة', cat: '204', added: nowSec - 86400 * 8, rating: '8.1' },
    { id: 2010, name: 'الشفرة المفقودة', cat: '203', added: nowSec - 86400 * 4, rating: '7.9' },
    { id: 2011, name: 'مهمة القطب', cat: '203', added: nowSec - 86400 * 14, rating: '7.5' },
    { id: 2012, name: 'أضواء المدينة', cat: '201', added: nowSec - 86400 * 2, rating: '8.3' },
  ];

  const seriesCategories = [
    { category_id: '301', category_name: 'مسلسلات عربية', parent_id: 0 },
    { category_id: '302', category_name: 'مسلسلات عالمية', parent_id: 0 },
    { category_id: '303', category_name: 'دراما وتشويق', parent_id: 0 },
  ];

  // Intentionally unsorted by `last_modified`
  const seriesData = [
    { id: 3001, name: 'حراس الزمن', cat: '301', last_modified: nowSec - 86400 * 9, rating: '8.2' },
    { id: 3002, name: 'أفق المستقبل', cat: '302', last_modified: nowSec - 120, rating: '9.3' },
    { id: 3003, name: 'أسرار القلعة', cat: '303', last_modified: nowSec - 86400 * 4, rating: '8.5' },
    { id: 3004, name: 'يوميات أحمد', cat: '301', last_modified: nowSec - 86400 * 15, rating: '7.7' },
    { id: 3005, name: 'Quantum Echo', cat: '302', last_modified: nowSec - 3600 * 2, rating: '8.8' },
    { id: 3006, name: 'الطريق الطويل', cat: '303', last_modified: nowSec - 86400 * 6, rating: '8.0' },
  ];

  app.get('/player_api.php', (req, res) => {
    const username = String(req.query.username ?? '');
    const password = String(req.query.password ?? '');
    const action = String(req.query.action ?? '');
    const origin = getBaseOrigin(req);

    if (username === 'broken' && password === 'broken') {
      res.setHeader('Content-Type', 'application/json');
      res.status(200).send('{broken-json-payload');
      return;
    }

    if (username === 'expired' && password === 'expired123') {
      res.json({
        user_info: {
          username: 'expired',
          password: 'expired123',
          message: 'Subscription expired',
          auth: 1,
          status: 'Expired',
          exp_date: expiredExp,
          is_trial: '0',
          active_cons: '0',
          created_at: String(nowSec - 365 * 86400),
          max_connections: '1',
          allowed_output_formats: ['m3u8', 'ts'],
        },
        server_info: {
          url: req.hostname,
          port: '3002',
          https_port: '3002',
          server_protocol: 'http',
          timestamp_now: nowSec,
          time_now: new Date().toISOString(),
        },
      });
      return;
    }

    if (username !== 'demo' || password !== 'demo123') {
      res.json({
        user_info: {
          auth: 0,
          status: 'Disabled',
          message: 'Invalid username or password',
        },
      });
      return;
    }

    if (!action) {
      res.json({
        user_info: {
          username: 'demo',
          password: 'demo123',
          message: 'Welcome to NOVA Mock Xtream',
          auth: 1,
          status: 'Active',
          exp_date: activeExp,
          is_trial: '0',
          active_cons: '0',
          created_at: String(nowSec - 30 * 86400),
          max_connections: '4',
          allowed_output_formats: ['m3u8', 'ts'],
        },
        server_info: {
          url: req.hostname,
          port: '3002',
          https_port: '3002',
          server_protocol: 'http',
          rtmp_port: '0',
          timezone: 'Africa/Cairo',
          timestamp_now: nowSec,
          time_now: new Date().toISOString(),
        },
      });
      return;
    }

    switch (action) {
      case 'get_live_categories':
        res.json(liveCategories);
        return;

      case 'get_live_streams': {
        const catFilter = req.query.category_id ? String(req.query.category_id) : '';
        const list = catFilter
          ? liveStreamsData.filter((ch) => ch.cat === catFilter)
          : liveStreamsData;
        res.json(
          list.map((ch, idx) => ({
            num: idx + 1,
            name: ch.name,
            stream_type: 'live',
            stream_id: ch.id,
            stream_icon: `${origin}/mock-posters/live-${ch.id}.svg`,
            epg_channel_id: ch.epg,
            added: String(nowSec - idx * 3600),
            category_id: ch.cat,
            custom_sid: '',
            tv_archive: 0,
            direct_source: '',
            tv_archive_duration: 0,
          })),
        );
        return;
      }

      case 'get_vod_categories':
        res.json(vodCategories);
        return;

      case 'get_vod_streams': {
        const catFilter = req.query.category_id ? String(req.query.category_id) : '';
        const list = catFilter
          ? vodStreamsData.filter((m) => m.cat === catFilter)
          : vodStreamsData;
        res.json(
          list.map((m, idx) => ({
            num: idx + 1,
            name: m.name,
            stream_type: 'movie',
            stream_id: m.id,
            stream_icon: `${origin}/mock-posters/vod-${m.id}.svg`,
            rating: m.rating,
            rating_5based: Number((Number(m.rating) / 2).toFixed(1)),
            added: String(m.added),
            category_id: m.cat,
            container_extension: 'mp4',
            custom_sid: '',
            direct_source: '',
          })),
        );
        return;
      }

      case 'get_vod_info': {
        const vodId = Number(req.query.vod_id || 2003);
        const found = vodStreamsData.find((v) => v.id === vodId) || vodStreamsData[0];
        res.json({
          info: {
            movie_image: `${origin}/mock-posters/vod-${found.id}.svg`,
            backdrop_path: [`${origin}/mock-posters/backdrop-${found.id}.svg`],
            tmdb_id: String(found.id),
            name: found.name,
            o_name: found.name,
            plot: `قصة سينمائية مشوقة حول "${found.name}" بجودة فائقة الوضوح وتجربة صوتية غامرة.`,
            cast: 'أحمد منصور، سارة خالد، كريم فؤاد',
            director: 'طارق العلي',
            genre: 'خيال علمي / تشويق',
            releasedate: '2026-01-15',
            duration_secs: 7200,
            duration: '02:00:00',
            rating: found.rating,
          },
          movie_data: {
            stream_id: found.id,
            name: found.name,
            added: String(found.added),
            category_id: found.cat,
            container_extension: 'mp4',
          },
        });
        return;
      }

      case 'get_series_categories':
        res.json(seriesCategories);
        return;

      case 'get_series': {
        const catFilter = req.query.category_id ? String(req.query.category_id) : '';
        const list = catFilter
          ? seriesData.filter((s) => s.cat === catFilter)
          : seriesData;
        res.json(
          list.map((s, idx) => ({
            num: idx + 1,
            name: s.name,
            series_id: s.id,
            cover: `${origin}/mock-posters/series-${s.id}.svg`,
            plot: `مسلسل ${s.name} — دراما وتشويق عالي الجودة.`,
            cast: 'عمر الشريف، ليلى مراد',
            director: 'مروان حامد',
            genre: 'دراما / خيال علمي',
            releaseDate: '2026-02-01',
            last_modified: String(s.last_modified),
            rating: s.rating,
            rating_5based: Number((Number(s.rating) / 2).toFixed(1)),
            backdrop_path: [`${origin}/mock-posters/backdrop-${s.id}.svg`],
            category_id: s.cat,
          })),
        );
        return;
      }

      case 'get_series_info': {
        const seriesId = Number(req.query.series_id || 3002);
        const found = seriesData.find((s) => s.id === seriesId) || seriesData[0];
        const buildEp = (season: number, ep: number) => ({
          id: String(seriesId * 100 + season * 10 + ep),
          episode_num: ep,
          title: `${found.name} — الموسم ${season} الحلقة ${ep}`,
          container_extension: 'mp4',
          info: {
            movie_image: `${origin}/mock-posters/series-${found.id}.svg`,
            plot: `أحداث مشوقة في الحلقة ${ep} من الموسم ${season}.`,
            duration_secs: 2700,
            duration: '00:45:00',
            rating: found.rating,
          },
          added: String(found.last_modified),
          season,
        });
        res.json({
          seasons: [
            { season_number: 1, name: 'الموسم 1', episode_count: 3 },
            { season_number: 2, name: 'الموسم 2', episode_count: 3 },
          ],
          info: {
            name: found.name,
            cover: `${origin}/mock-posters/series-${found.id}.svg`,
            plot: `قصة مسلسل ${found.name} الكاملة عبر موسمين مليئين بالمفاجآت.`,
            cast: 'طارق لطفي، نيللي كريم',
            director: 'سامي العدل',
            genre: 'دراما / تشويق',
            releaseDate: '2026-02-01',
            last_modified: String(found.last_modified),
            rating: found.rating,
            backdrop_path: [`${origin}/mock-posters/backdrop-${found.id}.svg`],
            category_id: found.cat,
          },
          episodes: {
            '1': [buildEp(1, 1), buildEp(1, 2), buildEp(1, 3)],
            '2': [buildEp(2, 1), buildEp(2, 2), buildEp(2, 3)],
          },
        });
        return;
      }

      case 'get_short_epg': {
        const streamId = Number(req.query.stream_id || 1001);
        const ch = liveStreamsData.find((c) => c.id === streamId) || liveStreamsData[0];
        const currentStart = nowSec - 900;
        const currentStop = nowSec + 2700;
        const nextStop = currentStop + 3600;
        res.json({
          epg_listings: [
            {
              id: `${streamId}-now`,
              epg_id: ch.epg,
              title: toBase64Utf8(`البث المباشر: برنامج ${ch.name}`),
              lang: 'ar',
              start: new Date(currentStart * 1000).toISOString(),
              end: new Date(currentStop * 1000).toISOString(),
              description: toBase64Utf8('تغطية مباشرة حصرية بأعلى جودة 4K'),
              channel_id: ch.epg,
              start_timestamp: String(currentStart),
              stop_timestamp: String(currentStop),
            },
            {
              id: `${streamId}-next`,
              epg_id: ch.epg,
              title: toBase64Utf8(`التالي: الاستوديو التحليلي المسائي`),
              lang: 'ar',
              start: new Date(currentStop * 1000).toISOString(),
              end: new Date(nextStop * 1000).toISOString(),
              description: toBase64Utf8('فقرة تحليلية شاملة مع نخبة الضيوف'),
              channel_id: ch.epg,
              start_timestamp: String(currentStop),
              stop_timestamp: String(nextStop),
            },
          ],
        });
        return;
      }

      default:
        res.json([]);
    }
  });

  app.get('/xmltv.php', (_req, res) => {
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.send(`<?xml version="1.0" encoding="UTF-8"?>
<tv generator-info-name="NOVA-MOCK">
  <channel id="ch_ahmad_1"><display-name>قناة أحمد الرياضية 1</display-name></channel>
  <channel id="ch_nova_s1"><display-name>NOVA Sport 1 4K</display-name></channel>
</tv>`);
  });

  app.get('/playlist.m3u', (req, res) => {
    const origin = getBaseOrigin(req);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(`#EXTM3U
#EXTINF:-1 tvg-id="ch_ahmad_1" tvg-logo="${origin}/mock-posters/live-1001.svg" group-title="قنوات الرياضة",قناة أحمد الرياضية 1
${origin}/live/demo/demo123/1001.m3u8
#EXTINF:-1 tvg-id="ch_nova_s1" tvg-logo="${origin}/mock-posters/live-1002.svg" group-title="قنوات الرياضة",NOVA Sport 1 4K
${origin}/live/demo/demo123/1002.m3u8
`);
  });

  // Live HLS & MPEG-TS streams
  app.get('/live/:user/:pass/:file', (req, res) => {
    const { user, pass, file } = req.params;
    if (user !== 'demo' || pass !== 'demo123') {
      res.status(401).send('Unauthorized');
      return;
    }
    if (file.endsWith('.m3u8')) {
      const m3u8Path = path.join(MEDIA_DIR, 'live', 'index.m3u8');
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.send(fs.readFileSync(m3u8Path, 'utf8'));
      return;
    }
    if (/^seg\d+\.ts$/.test(file)) {
      serveFileWithRange(req, res, path.join(MEDIA_DIR, 'live', file), 'video/mp2t');
      return;
    }
    if (file.endsWith('.ts')) {
      serveFileWithRange(req, res, path.join(MEDIA_DIR, 'live', 'stream.ts'), 'video/mp2t');
      return;
    }
    res.status(404).send('Not found');
  });

  // VOD & Series MP4 streams with Range support
  app.get(['/movie/:user/:pass/:file', '/series/:user/:pass/:file'], (req, res) => {
    const { user, pass } = req.params;
    if (user !== 'demo' || pass !== 'demo123') {
      res.status(401).send('Unauthorized');
      return;
    }
    serveFileWithRange(req, res, path.join(MEDIA_DIR, 'sample.mp4'), 'video/mp4');
  });

  // Dynamic crisp SVG posters & logos (zero external network errors)
  app.get('/mock-posters/:slug.svg', (req, res) => {
    const slug = req.params.slug.replace(/[^a-zA-Z0-9_-]/g, '');
    const isBackdrop = slug.startsWith('backdrop-');
    const width = isBackdrop ? 1280 : 400;
    const height = isBackdrop ? 720 : 600;
    const hue = (slug.split('').reduce((a, c) => a + c.charCodeAt(0), 0) % 60) + 185;
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#070B14"/>
      <stop offset="55%" stop-color="hsl(${hue}, 65%, 16%)"/>
      <stop offset="100%" stop-color="#0F172A"/>
    </linearGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#g)"/>
  <circle cx="${width * 0.78}" cy="${height * 0.24}" r="${Math.min(width, height) * 0.22}" fill="#06B6D4" opacity="0.14"/>
  <circle cx="${width * 0.25}" cy="${height * 0.78}" r="${Math.min(width, height) * 0.28}" fill="#6366F1" opacity="0.16"/>
  <text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#E2E8F0" font-family="sans-serif" font-size="${isBackdrop ? 42 : 26}" font-weight="700" opacity="0.85">NOVA STREAM</text>
  <text x="50%" y="${isBackdrop ? '58%' : '57%'}" dominant-baseline="middle" text-anchor="middle" fill="#06B6D4" font-family="sans-serif" font-size="${isBackdrop ? 22 : 15}" opacity="0.75">${slug}</text>
</svg>`);
  });

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.MOCK_PORT || 3002);
  const app = createMockXtreamApp();
  app.listen(port, '0.0.0.0', () => {
    console.log(`[NOVA Mock Xtream] Listening on http://127.0.0.1:${port}`);
  });
}
