// Run when the site is published: node tools/share-pages.mjs https://you.github.io/pwhl-site
// Makes the small pages that give shared links a title and a picture, and puts
// the site's address into index.html. Nothing here is saved to the repository.
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';

const site = (process.argv[2] || '').replace(/\/*$/, '/');
if (!/^https?:\/\/[^/]+\//.test(site)) { console.error('Give the address of the site, such as https://you.github.io/pwhl-site'); process.exit(1); }
const root = process.argv[3] || 'site';
const read = (path) => JSON.parse(readFileSync(`${root}/data/${path}.json`, 'utf8'));
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][n % 100 >> 3 ^ 1 && n % 10] || 'th');
const day = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

const meta = read('meta'), season = meta.season, label = meta.seasons.find((s) => s.id === season).label;
const teams = new Map(read('teams').map((t) => [t.id, t]));
const roster = existsSync(`${root}/data/${season}/roster.json`) ? read(`${season}/roster`) : [];
const photos = new Map(roster.map((p) => [p.id, p.photo]));
for (const f of JSON.parse(readFileSync(`${root}/photos/list.json`, 'utf8'))) {
  photos.set(parseInt(f, 10), `${site}photos/${f}`);
}

const tags = (title, text, url, image) => `<meta property="og:site_name" content="PWHL Explorer">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(text)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(image || site + 'preview.png')}">
<meta name="twitter:card" content="${image ? 'summary' : 'summary_large_image'}">`;

rmSync(`${root}/share`, { recursive: true, force: true });
mkdirSync(`${root}/share`);
let count = 0;
function page(key, title, text, photo) {
  const to = `../index.html#${key}`;
  writeFileSync(`${root}/share/${key}.html`, `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | PWHL Explorer</title>
<meta name="description" content="${esc(text)}">
${tags(title, text, `${site}share/${key}.html`, photo)}
<meta http-equiv="refresh" content="0; url=${to}">
<link rel="icon" href="../favicon.svg" type="image/svg+xml">
</head>
<body>
<p><a href="${to}">${esc(title)} on PWHL Explorer</a></p>
<p>${esc(text)}</p>
</body>
</html>
`);
  count++;
}

const players = read(`${season}/players`), goalies = read(`${season}/goalies`);
const played = new Set([...players, ...goalies].map((p) => p.id));
for (const p of roster.filter((p) => !played.has(p.id))) {
  page(`${p.pos === 'G' ? 'goalie' : 'player'}-${p.id}`, `${p.name}, ${teams.get(p.team).name}`,
    `No regular-season games in ${label}.`, photos.get(p.id));
}
for (const p of players) {
  page(`player-${p.id}`, `${p.name}, ${teams.get(p.team).name}`,
    `${plural(p.goals, 'goal')}, ${plural(p.assists, 'assist')} and ${plural(p.points, 'point')} in ${plural(p.gp, 'game')} in ${label}.`, photos.get(p.id));
}
for (const g of goalies) {
  const sv = g.save_pct == null ? '' : `, with a ${g.save_pct.toFixed(3).replace(/^0/, '')} save percentage`;
  page(`goalie-${g.id}`, `${g.name}, ${teams.get(g.team).name}`, `Goalie. ${plural(g.gp, 'game')} in ${label}${sv}.`, photos.get(g.id));
}
for (const t of read(`${season}/teams`)) {
  const odds = t.playoff_odds == null ? '' : ` Playoff odds: ${t.playoff_odds > 0.99 ? 'over 99' : t.playoff_odds < 0.01 ? 'under 1' : Math.round(t.playoff_odds * 100)}%.`;
  page(`team-${t.id}`, teams.get(t.id).name, t.gp ? `${plural(t.points, 'point')} from ${plural(t.gp, 'game')} in ${label}, ${ordinal(t.rank)} in the ${t.conference === 'League' ? 'league' : t.conference}.${odds}` : `The ${label} season has not started for this team.`);
}
for (const g of read(`${season}/games`)) {
  const [away, home] = [teams.get(g.away).city, teams.get(g.home).city];
  if (g.final) page(`game-${g.id}`, `${away} ${g.away_score}, ${home} ${g.home_score}`, `Play-by-play replay with every shot, ${day(g.date)}.`);
  else page(`game-${g.id}`, `${away} at ${home}`, `Win odds, likely scores and what is at stake, ${day(g.date)}.`);
}

const index = `${root}/index.html`, html = readFileSync(index, 'utf8');
const block = `<!-- share -->
<meta name="site-url" content="${esc(site)}">
<link rel="canonical" href="${esc(site)}">
${tags('PWHL Explorer', 'Player statistics, shot maps, game replays and projections for the Professional Women\u2019s Hockey League, updated daily.', site)}
<!-- /share -->`;
if (!/<!-- share -->[^]*<!-- \/share -->/.test(html)) throw new Error('index.html has lost its share comments.');
writeFileSync(index, html.replace(/<!-- share -->[^]*<!-- \/share -->/, () => block));
console.log(`Made ${count} share pages for ${site}`);
