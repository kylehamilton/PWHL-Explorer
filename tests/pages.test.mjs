// Opens every kind of page in Chrome, in fan view on a phone with a team followed,
// and in analyst mode on a desktop. Fails on a script error, a page that did not load, a
// missing number shown as text, or a page wider than the screen.
// Needs Chrome or Edge. Set CHROME to its path if it is not found.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

const read = (path) => JSON.parse(readFileSync(`site/data/${path}.json`, 'utf8'));
const meta = read('meta'), now = meta.season, past = meta.seasons.find((s) => s.id !== now)?.id;
const last = (list) => list.filter((g) => g.final).at(-1)?.id;
const PAGES = ['league', 'players', `player-${read(now + '/players')[0].id}`, 'compare', 'goalies', `goalie-${read(now + '/goalies')[0].id}`,
  'teams', `team-${read(now + '/teams')[0].id}`, 'games', `game-${last(read(now + '/games'))}`, 'goals', 'predictions', 'methods',
  ...(past ? [`league-s${past}`, `player-${read(past + '/players')[0].id}-s${past}`, `team-${read(past + '/teams')[0].id}-s${past}`,
    `game-${last(read(past + '/games'))}-s${past}`, `predictions-s${past}`] : [])];

const env = process.env;
const chrome = [env.CHROME, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ...[env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean)
    .flatMap((d) => [join(d, 'Google/Chrome/Application/chrome.exe'), join(d, 'Microsoft/Edge/Application/msedge.exe')])
].find((p) => p && existsSync(p));
// On GitHub a missing browser is a failure. On your own computer it is a skip.
const skip = chrome || env.CI ? false : 'Chrome was not found';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^[\\/]+/, '') || 'index.html';
  const file = join('site', path);
  if (path.startsWith('..') || !existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }).end(readFileSync(file));
});

let browser, socket, profile, base, count = 0;
const waiting = new Map(), problems = [];
const send = (method, params = {}, sessionId) => new Promise((done, fail) => {
  const id = ++count;
  waiting.set(id, { done, fail, method });
  socket.send(JSON.stringify({ id, method, params, sessionId }));
});

before(async () => {
  if (skip) return;
  assert.ok(chrome, 'Chrome was not found');
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${server.address().port}/index.html`;
  profile = mkdtempSync(join(tmpdir(), 'pwhl-'));
  browser = spawn(chrome, ['--headless=new', ...(env.CI || process.getuid?.() === 0 ? ['--no-sandbox'] : []), '--disable-gpu', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank']);
  const address = await new Promise((done, fail) => {
    let text = '';
    browser.stderr.on('data', (d) => { text += d; const m = text.match(/ws:\/\/\S+/); if (m) done(m[0]); });
    browser.on('exit', () => fail(new Error('Chrome closed: ' + text.slice(-400))));
  });
  socket = new WebSocket(address);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) w.fail(new Error(`${w.method}: ${m.error.message}`)); else w.done(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      problems.push(d.exception?.description || d.text);
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      problems.push(m.params.args.map((a) => a.description || a.value).join(' '));
    }
  };
});

after(() => {
  socket?.close();
  server.close();
  if (!browser) return;
  browser.on('exit', () => { try { rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); } catch { /* still in use */ } });
  browser.kill();
});

// Runs in the page once it has settled.
const LOOK = `(async () => {
  for (let i = 0; i < 100; i++) {
    const h = document.querySelector('main h1');
    if (h && !document.querySelector('main .loading')) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  await new Promise((r) => setTimeout(r, 120));
  const main = document.querySelector('main');
  return { title: main.querySelector('h1')?.textContent ?? '', wide: document.documentElement.scrollWidth - innerWidth,
    odd: (main.textContent.match(/\\b(NaN|undefined|null|Infinity)\\b|\\[object/) || [''])[0], length: main.textContent.length };
})()`;

for (const [name, width, height, analyst] of [['fan view on a phone', 390, 844, false], ['analyst mode on a desktop', 1280, 900, true]]) {
  test(name, { skip, timeout: 180000 }, async (t) => {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const go = (method, params) => send(method, params, sessionId);
    await go('Runtime.enable');
    await go('Page.enable');
    await go('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
    await go('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('analyst', '${analyst ? 'yes' : 'no'}'); ${analyst ? '' : `localStorage.setItem('follow', '${read(now + '/teams')[0].id}');`} } catch {}` });
    for (const page of PAGES.filter((p) => analyst || p !== 'methods')) {
      await t.test(page, async () => {
        problems.length = 0;
        // A new query makes each one a full load, not a jump within the page.
        await go('Page.navigate', { url: `${base}?${++count}#${page}` });
        await new Promise((r) => setTimeout(r, 150));
        const { result, exceptionDetails } = await go('Runtime.evaluate', { expression: LOOK, awaitPromise: true, returnByValue: true });
        assert.ok(!exceptionDetails, exceptionDetails?.exception?.description);
        const seen = result.value;
        assert.deepEqual(problems, []);
        assert.ok(seen.title && !/did not load|is missing/.test(seen.title), `title: ${seen.title || 'none'}`);
        assert.equal(seen.odd, '', `the page shows "${seen.odd}"`);
        assert.ok(seen.length > 60, 'the page is almost empty');
        assert.ok(seen.wide <= 1, `${seen.wide} pixels wider than the screen`);
      });
    }
    await send('Target.closeTarget', { targetId });
  });
}
