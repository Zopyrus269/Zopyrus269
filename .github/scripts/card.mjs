// Draws the profile card at the top of the README: a name bar, a character-art
// portrait and a terminal-style info panel, in a lime-on-black look. The numbers
// come from GitHub's own API on every nightly run; nothing else is contacted.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const login = process.env.PROFILE_USER;
const token = process.env.GITHUB_TOKEN;
if (!login || !token) {
	throw new Error('PROFILE_USER and GITHUB_TOKEN must be set');
}

const PROFILE = {
	name: 'Shreyas R Angadi',
	tag: '[ @ClyroVaultSync ]',
	org: '@ClyroVaultSync',
	languages: 'TypeScript, JavaScript, Python, Kotlin',
	website: 'https://clyrovault.pages.dev',
	project: { name: 'Clyro', repo: 'ClyroVaultSync/clyro' }
};
const TIME_ZONE = 'Asia/Kolkata';
const PORTRAIT_FILE = '.github/assets/portrait.txt';
const PORTRAIT_COLUMNS = 140; // the grid width portrait.txt was drawn on
const OUTPUT_FILE = 'profile/card.svg';

const COLOR = {
	canvas: '#060606',
	border: '#252525',
	accent: '#c5ff4a',
	name: '#e5e5e5',
	muted: '#7a7a7a',
	rule: '#3d444d',
	section: '#58a6ff',
	key: '#ffb800',
	dots: '#484f58',
	value: '#c9d1d9',
	number: '#79c0ff'
};
const MONO = "'JetBrains Mono', 'SF Mono', Menlo, Consolas, 'DejaVu Sans Mono', 'Liberation Mono', monospace";
const SANS = "'Inter Tight', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";

// Layout, in SVG pixels.
const WIDTH = 800;
const HEADER_HEIGHT = 90;
const GAP = 16;
const BODY_HEIGHT = 280;
const PORTRAIT_WIDTH = 280;
const INFO_X = PORTRAIT_WIDTH + GAP;
const INFO_WIDTH = WIDTH - INFO_X;
const HEIGHT = HEADER_HEIGHT + GAP + BODY_HEIGHT;
const LINE_CHARS = 54; // every info line is exactly this many characters

// The handle under the name types itself out, holds, erases and types again, with a
// block cursor riding the edge of the typed text: solid while typing or erasing,
// blinking while idle. textLength fixes every character's width, so each step lands on
// a character boundary whatever monospace font the viewer has.
// Unlike the card's fade-ins it keeps running under prefers-reduced-motion: it is one
// small line, and Windows reports "reduce" whenever its Animation effects switch is
// off, so honouring it would hide the effect from anyone with that switch off.
const HANDLE = {
	x: 24,
	baseline: 72,
	fontSize: 14,
	charWidth: 8.4,
	startMs: 400,
	typeMs: 110, // per character
	holdMs: 6000,
	eraseMs: 55, // per character
	pauseMs: 700,
	blinkMs: 530
};

// ---------------------------------------------------------------- GitHub API

const HEADERS = {
	Authorization: `Bearer ${token}`,
	Accept: 'application/vnd.github+json',
	'User-Agent': 'profile-card'
};

async function rest(path) {
	const response = await fetch(`https://api.github.com${path}`, { headers: HEADERS });
	if (!response.ok) {
		throw new Error(`GET ${path} failed with ${response.status}`);
	}
	return response.json();
}

async function graphql(query, variables) {
	const response = await fetch('https://api.github.com/graphql', {
		method: 'POST',
		headers: HEADERS,
		body: JSON.stringify({ query, variables })
	});
	const body = await response.json();
	if (!response.ok || body.errors) {
		throw new Error(`GraphQL query failed: ${JSON.stringify(body.errors ?? response.status)}`);
	}
	return body.data;
}

const searchCount = async (kind, query) =>
	(await rest(`/search/${kind}?per_page=1&q=${encodeURIComponent(query)}`)).total_count;

async function latestRelease(repo) {
	try {
		return (await rest(`/repos/${repo}/releases/latest`)).tag_name;
	} catch {
		return ''; // no published release yet
	}
}

const CALENDAR_QUERY = `query ($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    contributionsCollection(from: $from, to: $to) {
      contributionCalendar { weeks { contributionDays { date contributionCount } } }
    }
  }
}`;

// Daily contribution counts since the account was created, oldest first. GitHub
// answers at most one year per query, so this walks one calendar year at a time.
async function dailyContributions(createdAt, now) {
	const days = new Map();
	for (let year = createdAt.getUTCFullYear(); year <= now.getUTCFullYear(); year++) {
		const from = new Date(Math.max(createdAt.getTime(), Date.UTC(year, 0, 1)));
		const to = new Date(Math.min(now.getTime(), Date.UTC(year, 11, 31, 23, 59, 59)));
		const data = await graphql(CALENDAR_QUERY, { login, from: from.toISOString(), to: to.toISOString() });
		for (const week of data.user.contributionsCollection.contributionCalendar.weeks) {
			for (const day of week.contributionDays) {
				days.set(day.date, day.contributionCount);
			}
		}
	}
	return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([, count]) => count);
}

function longestStreak(counts) {
	let best = 0;
	let run = 0;
	for (const count of counts) {
		run = count > 0 ? run + 1 : 0;
		best = Math.max(best, run);
	}
	return best;
}

// ---------------------------------------------------------------- dates

function calendarDate(instant) {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: TIME_ZONE,
		year: 'numeric',
		month: 'numeric',
		day: 'numeric'
	}).formatToParts(instant);
	const part = (type) => Number(parts.find((p) => p.type === type).value);
	return { year: part('year'), month: part('month'), day: part('day') };
}

// Time since `since`, e.g. "2 years, 4 months, 25 days", counted in calendar days.
function uptime(since, now) {
	const start = calendarDate(since);
	const end = calendarDate(now);
	let years = end.year - start.year;
	let months = end.month - start.month;
	let days = end.day - start.day;
	if (days < 0) {
		months -= 1;
		days += new Date(Date.UTC(end.year, end.month - 1, 0)).getUTCDate(); // length of the previous month
	}
	if (months < 0) {
		years -= 1;
		months += 12;
	}
	const unit = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
	return `${unit(years, 'year')}, ${unit(months, 'month')}, ${unit(days, 'day')}`;
}

// ---------------------------------------------------------------- drawing

const escape = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const count = (n) => n.toLocaleString('en-US');
const plural = (n, word) => `${count(n)} ${word}${n === 1 ? '' : 's'}`;

// A "key: ........ value" entry as coloured segments, exactly `width` characters long.
function entry(key, value, width, valueColor = COLOR.value) {
	const label = `. ${key}: `;
	let text = String(value);
	const room = width - label.length - 3; // keep at least two dots and a space
	if (text.length > room) {
		text = `${text.slice(0, room - 1)}…`;
	}
	return [
		[label, COLOR.key],
		['.'.repeat(width - label.length - text.length - 1), COLOR.dots],
		[` ${text}`, valueColor]
	];
}

function pair(left, right) {
	const leftWidth = Math.floor((LINE_CHARS - 3) / 2);
	return [
		...entry(left[0], left[1], leftWidth, COLOR.number),
		[' | ', COLOR.rule],
		...entry(right[0], right[1], LINE_CHARS - 3 - leftWidth, COLOR.number)
	];
}

function section(title) {
	const label = ` ${title} `;
	return [
		['─', COLOR.rule],
		[label, COLOR.section],
		['─'.repeat(LINE_CHARS - label.length - 1), COLOR.rule]
	];
}

function infoLines(lines) {
	const out = [];
	let y = 28;
	let shown = 0;
	for (const line of lines) {
		if (line === null) {
			y += 12; // blank gap between sections
			continue;
		}
		const length = line.reduce((total, [text]) => total + [...text].length, 0);
		if (length !== LINE_CHARS) {
			throw new Error(`Info line is ${length} characters, expected ${LINE_CHARS}`);
		}
		const spans = line.map(([text, color]) => `<tspan fill="${color}">${escape(text)}</tspan>`).join('');
		const delay = (0.3 + shown * 0.07).toFixed(2);
		out.push(
			`<text class="line" style="animation-delay:${delay}s" x="24" y="${y}" textLength="${INFO_WIDTH - 48}" lengthAdjust="spacing" xml:space="preserve">${spans}</text>`
		);
		y += 18;
		shown += 1;
	}
	return out.join('\n      ');
}

function portraitRows(rows) {
	const cellWidth = 6;
	const cellHeight = 10.8;
	const text = rows
		.map((row, i) => {
			if (!row.trim()) {
				return '';
			}
			const y = ((i + 0.8) * cellHeight).toFixed(1);
			const delay = (i * 0.012).toFixed(3);
			return `<text class="row" style="animation-delay:${delay}s" x="0" y="${y}" textLength="${row.length * cellWidth}" lengthAdjust="spacingAndGlyphs" xml:space="preserve">${escape(row)}</text>`;
		})
		.filter(Boolean)
		.join('\n        ');
	return { text, width: PORTRAIT_COLUMNS * cellWidth, height: Math.ceil(rows.length * cellHeight) };
}

// The typing is a background-coloured "eraser" over the text that steps right one
// character at a time, with the cursor stepping alongside it. Their resting position
// (the transform attribute) is fully typed, so viewers without animation see the
// whole handle.
function typedHandle(text) {
	const px = (n) => Number(n.toFixed(2)); // keep float noise out of the SVG
	const chars = [...text].length;
	const width = px(chars * HANDLE.charWidth);
	const typed = chars * HANDLE.typeMs;
	const held = typed + HANDLE.holdMs;
	const erased = held + chars * HANDLE.eraseMs;
	const cycle = erased + HANDLE.pauseMs;
	const at = (ms) => `${((ms / cycle) * 100).toFixed(3)}%`;
	const shift = (x) => `transform: translateX(${x}px);`;
	const stepwise = `animation-timing-function: steps(${chars}, end);`;

	const blink = ['0% { opacity: 1; }'];
	const blinkWhileIdle = (from, to) => {
		for (let t = from, on = true; t < to; t += HANDLE.blinkMs, on = !on) {
			blink.push(`${at(t)} { opacity: ${on ? 1 : 0}; }`);
		}
	};
	blinkWhileIdle(typed, held);
	blink.push(`${at(held)} { opacity: 1; }`);
	blinkWhileIdle(erased, cycle);
	blink.push('100% { opacity: 1; }');

	const timing = `${cycle}ms ${HANDLE.startMs}ms infinite both`;
	const css = `@keyframes handle-type {
      0% { ${shift(0)} ${stepwise} }
      ${at(typed)} { ${shift(width)} }
      ${at(held)} { ${shift(width)} ${stepwise} }
      ${at(erased)} { ${shift(0)} }
      100% { ${shift(0)} }
    }
    @keyframes handle-blink { ${blink.join(' ')} }
    .handle-eraser { animation: handle-type ${timing}; }
    .handle-cursor { animation: handle-type ${timing}, handle-blink ${cycle}ms steps(1, end) ${HANDLE.startMs}ms infinite both; }`;

	const { x, baseline: y } = HANDLE;
	const svg = `<text x="${x}" y="${y}" font-family="${MONO}" font-size="${HANDLE.fontSize}" fill="${COLOR.accent}" textLength="${width}" lengthAdjust="spacingAndGlyphs">${escape(text)}</text>
    <rect class="handle-eraser" x="${x}" y="${y - 15}" width="${px(width + 4)}" height="21" fill="${COLOR.canvas}" transform="translate(${width} 0)"/>
    <rect class="handle-cursor" x="${x}" y="${y - 12.5}" width="${px(HANDLE.charWidth - 0.8)}" height="16" fill="${COLOR.accent}" transform="translate(${width} 0)"/>`;
	return { css, svg };
}

function panel(x, y, width, height, body) {
	return `<g transform="translate(${x}, ${y})">
    <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" fill="${COLOR.canvas}" stroke="${COLOR.border}"/>
    <text class="plus" x="6" y="14">+</text>
    <text class="plus" x="${width - 12}" y="14">+</text>
    ${body}
  </g>`;
}

// ---------------------------------------------------------------- main

const now = new Date();
const user = (await graphql('query ($login: String!) { user(login: $login) { createdAt } }', { login })).user;
const createdAt = new Date(user.createdAt);
const days = await dailyContributions(createdAt, now);
const stats = {
	contributions: days.reduce((total, n) => total + n, 0),
	streak: longestStreak(days),
	commits: await searchCount('commits', `author:${login} is:public`),
	merged: await searchCount('issues', `author:${login} type:pr is:merged is:public`)
};
const release = await latestRelease(PROFILE.project.repo);
const joined = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, month: 'short', year: 'numeric' }).format(createdAt);
const building = release ? `${PROFILE.project.name} ${release}` : PROFILE.project.name;

const info = infoLines([
	section(`${login}@github`),
	entry('Uptime', uptime(createdAt, now), LINE_CHARS),
	entry('Building', building, LINE_CHARS),
	entry('Org', PROFILE.org, LINE_CHARS),
	entry('Languages', PROFILE.languages, LINE_CHARS),
	entry('Joined', joined, LINE_CHARS),
	null,
	section('Contact'),
	entry('Website', PROFILE.website, LINE_CHARS),
	entry('GitHub', `github.com/${login}`, LINE_CHARS),
	null,
	section('GitHub Stats'),
	pair(['Contributions', count(stats.contributions)], ['Best streak', plural(stats.streak, 'day')]),
	pair(['Commits', count(stats.commits)], ['PRs merged', count(stats.merged)])
]);

const portrait = portraitRows(
	readFileSync(PORTRAIT_FILE, 'utf8')
		.split('\n')
		.map((row) => row.replace(/\s+$/, ''))
);

const handle = typedHandle(`@${login}`);

const summary =
	`Building ${building}. ${count(stats.contributions)} contributions since ${joined}, ` +
	`best streak ${plural(stats.streak, 'day')}, ${count(stats.commits)} public commits, ` +
	`${count(stats.merged)} merged pull requests.`;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-labelledby="card-title card-desc">
  <title id="card-title">${escape(PROFILE.name)} (@${escape(login)})</title>
  <desc id="card-desc">${escape(summary)}</desc>
  <style>
    .plus { font: 10px ${MONO}; fill: ${COLOR.accent}; }
    .row { animation: reveal 0.3s ease-out both; }
    .line { animation: reveal 0.4s ease-out both; }
    @keyframes reveal { from { opacity: 0; } }
    ${handle.css}
    @media (prefers-reduced-motion: reduce) {
      .row, .line { animation: none; }
    }
  </style>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="${COLOR.canvas}"/>
  <g>
    <rect x="0.5" y="0.5" width="${WIDTH - 1}" height="${HEADER_HEIGHT - 1}" fill="${COLOR.canvas}" stroke="${COLOR.border}"/>
    <text class="plus" x="6" y="14">+</text>
    <text class="plus" x="${WIDTH - 12}" y="14">+</text>
    <text x="24" y="44" font-family="${MONO}" font-size="28" font-weight="300" fill="${COLOR.name}">${escape(PROFILE.name)}</text>
    ${handle.svg}
    <text x="${WIDTH - 24}" y="44" text-anchor="end" font-family="${SANS}" font-size="12" fill="${COLOR.muted}">${escape(PROFILE.tag)}</text>
  </g>
  ${panel(
		0,
		HEADER_HEIGHT + GAP,
		PORTRAIT_WIDTH,
		BODY_HEIGHT,
		`<svg x="16" y="16" width="${PORTRAIT_WIDTH - 32}" height="${BODY_HEIGHT - 32}" viewBox="0 0 ${portrait.width} ${portrait.height}" preserveAspectRatio="xMidYMid meet">
      <g font-family="${MONO}" font-size="10" fill="${COLOR.accent}">
        ${portrait.text}
      </g>
    </svg>`
	)}
  ${panel(INFO_X, HEADER_HEIGHT + GAP, INFO_WIDTH, BODY_HEIGHT, `<g font-family="${MONO}" font-size="14">\n      ${info}\n    </g>`)}
</svg>
`;

mkdirSync('profile', { recursive: true });
writeFileSync(OUTPUT_FILE, svg);
console.log(`${OUTPUT_FILE} written (${Math.round(svg.length / 1024)} KB): ${summary}`);
