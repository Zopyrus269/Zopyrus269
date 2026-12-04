// Draws the Galaga contribution-graph animation in the Midnight Violet palette.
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
// fixed colours, mapped onto the profile palette.
const RECOLOR = new Map([
	['#0e4429', '#4c1d95'],
	['#006d32', '#7c3aed'],
	['#26a641', '#a78bfa'],
	['#39d353', '#22d3ee'],
	['#000000', '#0d1117'], // space background -> GitHub's dark canvas
	['#aaaaaa', '#a78bfa'] // month labels
]);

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

const svg = recolor(await renderGalaga());
if (!svg.trimStart().startsWith('<svg')) {
	throw new Error('The renderer did not return an SVG');
}

mkdirSync('dist', { recursive: true });
writeFileSync('dist/galaga.svg', svg);
console.log(`dist/galaga.svg written (${Math.round(svg.length / 1024)} KB)`);
