// Draws the Galaga contribution-graph animation in the profile card's lime-on-black look.
//
// It calls the pacman-contribution-graph library directly instead of that project's
// ready-made GitHub Action, because the Action also reports the username and game
// score to its author's server. This script only talks to GitHub's own API.

import { mkdirSync, writeFileSync } from 'node:fs';
import { ArcadeRenderer } from 'pacman-contribution-graph';

const username = process.env.PROFILE_USER;
const token = process.env.GITHUB_TOKEN;
if (!username || !token) {
	throw new Error('PROFILE_USER and GITHUB_TOKEN must be set');
}

const RENDER_TIMEOUT_MS = 15 * 60 * 1000;

// GitHub's dark-theme contribution greens (darkest to brightest) and Galaga's
// fixed colours, mapped onto the profile card's palette.
const RECOLOR = new Map([
	['#0e4429', '#2f4a10'],
	['#006d32', '#4f7a16'],
	['#26a641', '#86bf2a'],
	['#39d353', '#c5ff4a'],
	['#000000', '#060606'], // space background -> the card's black
	['#aaaaaa', '#7a7a7a'] // month labels -> the card's muted grey
]);
const CARD_BORDER = '#252525';

const renderGalaga = () =>
	new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error('Galaga rendering timed out')), RENDER_TIMEOUT_MS);
		let svg = '';
		new ArcadeRenderer({
			game: 'galaga',
			platform: 'github',
			username,
			gameTheme: 'github-dark',
			showMonthLabels: true,
			githubSettings: { accessToken: token },
			svgCallback: (output) => {
				svg = output;
			},
			gameOverCallback: () => {
				clearTimeout(timer);
				resolve(svg);
			},
			pointsIncreasedCallback: () => {}
		})
			.start()
			.catch((error) => {
				clearTimeout(timer);
				reject(error);
			});
	});

const recolor = (svg) => [...RECOLOR].reduce((out, [from, to]) => out.replace(new RegExp(from, 'gi'), to), svg);

// A thin border like the profile card's panels, so the animation reads as one of them.
// (No corner marks: the month labels and first row of cells fill the top corners.)
// The image is drawn at about 0.7x on the page, so the stroke is scaled up to match.
function frame(svg) {
	const size = svg.match(/<svg\b[^>]*?\swidth="(\d+(?:\.\d+)?)"[^>]*?\sheight="(\d+(?:\.\d+)?)"/);
	if (!size) {
		return svg;
	}
	const width = Number(size[1]);
	const height = Number(size[2]);
	const border = `<rect x="0.7" y="0.7" width="${width - 1.4}" height="${height - 1.4}" fill="none" stroke="${CARD_BORDER}" stroke-width="1.4"/>`;
	const end = svg.lastIndexOf('</svg>');
	return `${svg.slice(0, end)}${border}${svg.slice(end)}`;
}

const rendered = await renderGalaga();
if (!rendered.trimStart().startsWith('<svg')) {
	throw new Error('The renderer did not return an SVG');
}
const svg = frame(recolor(rendered));

mkdirSync('dist', { recursive: true });
writeFileSync('dist/galaga.svg', svg);
console.log(`dist/galaga.svg written (${Math.round(svg.length / 1024)} KB)`);
