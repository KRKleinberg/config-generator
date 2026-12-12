import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const tokens = path.join('src', 'styles', 'tokens.css');

const COLOR_RE =
	/(?<![&\w]|url\(\s*['"]?)#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark|contrast-color|device-cmyk)\(/gi;

// Named colors and system colors, deprecated ones included. transparent and currentColor stay allowed.
const COLOR_NAMES = new Set(
	`aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet
	brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue
	darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange
	darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise
	darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia
	gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo
	ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan
	lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue
	lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon
	mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue
	mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin
	navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen
	paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red
	rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue
	slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white
	whitesmoke yellow yellowgreen
	AccentColor AccentColorText ActiveText ButtonBorder ButtonFace ButtonText Canvas CanvasText Field
	FieldText GrayText Highlight HighlightText LinkText Mark MarkText SelectedItem SelectedItemText
	VisitedText ActiveBorder ActiveCaption AppWorkspace Background ButtonHighlight ButtonShadow
	CaptionText InactiveBorder InactiveCaption InactiveCaptionText InfoBackground InfoText Menu MenuText
	Scrollbar ThreeDDarkShadow ThreeDFace ThreeDHighlight ThreeDLightShadow ThreeDShadow Window
	WindowFrame WindowText`
		.toLowerCase()
		.split(/\s+/)
);

// Properties that can take a color, so a plain word in their value can be a color name.
const COLOR_PROPERTY_RE =
	/^--|color|background|border|outline|shadow|^fill$|stroke$|column-rule|text-decoration|text-emphasis|filter|image|^mask|^list-style$/i;

// Read left to right, as a parser does, so a comment marker inside a script hides nothing.
const BLOCK_RE = /<!--[\s\S]*?-->|<(script|style)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi;
// Comments and strings, read left to right, so a /* inside a string starts no comment.
const CSS_TOKEN_RE = /\/\*[\s\S]*?\*\/|'(?:[^'\\\n]|\\[\s\S])*'|"(?:[^"\\\n]|\\[\s\S])*"/g;
const DECLARATION_RE =
	/([\w-]+)\s*:\s*((?:[^;{}'"]|'(?:[^'\\\n]|\\[\s\S])*'|"(?:[^"\\\n]|\\[\s\S])*")+)(?=[;}])/g;
const ATTRIBUTE_RE =
	/\s(fill|stroke|stop-color|flood-color|lighting-color|color|style(?::[\w-]+(?:\|important)?)?)\s*=\s*(?:"([^"]*)"|'([^']*)'|(\{[^}]*\}|[^\s"'=<>`]+))/gi;
// Comments, strings and regex literals: a script sets a color only in a string. A / after a value
// divides; anywhere else it starts a regex, whose quotes and slashes are not strings or comments.
const SCRIPT_TOKEN_RE =
	/\/\/.*|\/\*[\s\S]*?\*\/|'(?:[^'\\\n\r]|\\.)*'|"(?:[^"\\\n\r]|\\.)*"|`(?:[^`\\]|\\[\s\S])*`|(?<=(?:^|[^\w$\s)\]]|(?<![\w$])(?:return|typeof|instanceof|in|of|new|delete|void|throw|case|do|else|yield|await))\s*)\/(?![*/])(?:[^/\\\n\r[]|\\.|\[(?:[^\]\\\n\r]|\\.)*\])+\/[a-z]*/g;
// Quoted strings and url() hold no color names.
const NOT_NAMES_RE = /'[^']*'|"[^"]*"|\burl\([^)]*\)/gi;
const EXPRESSION_RE = /\{[^}]*\}/g;
const STRING_RE = /'([^']*)'|"([^"]*)"|`([^`]*)`/g;
const WORD_RE = /(?<![\w-])[a-z]+(?![\w-])/gi;

const matches = (text: string, re: RegExp) => [...text.matchAll(re)].map(([match]) => match);

const declarationsIn = (css: string) =>
	[
		...css
			.replace(CSS_TOKEN_RE, (token) => (token.startsWith('/') ? ' ' : token))
			.matchAll(DECLARATION_RE)
	].map(([, property = '', value = '']) => [property, value] as const);

function namesIn(property: string, value: string): string[] {
	if (!COLOR_PROPERTY_RE.test(property)) return [];
	return matches(value.replace(NOT_NAMES_RE, ' '), WORD_RE).filter((word) =>
		COLOR_NAMES.has(word.toLowerCase())
	);
}

const cssColors = (css: string) =>
	declarationsIn(css).flatMap(([property, value]) => [
		...matches(value, COLOR_RE),
		...namesIn(property, value)
	]);

const scriptColors = (script: string) =>
	matches(script, SCRIPT_TOKEN_RE)
		.filter((token) => !token.startsWith('/'))
		.flatMap((string) => matches(string, COLOR_RE));

// A {...} expression can set a color only through its strings, so it reads as their text.
const expressionText = (value: string) =>
	value.replace(EXPRESSION_RE, (expression) =>
		[...expression.matchAll(STRING_RE)]
			.map(([, single, double, template]) => single ?? double ?? template)
			.join(' ')
	);

function markupColors(markup: string): string[] {
	const colors = matches(markup, COLOR_RE);
	for (const [, name = '', double, single, bare] of markup.matchAll(ATTRIBUTE_RE)) {
		const value = expressionText(double ?? single ?? bare ?? '');
		const attribute = name.toLowerCase().replace(/^style:|\|important$/g, '');
		const declarations =
			attribute === 'style' ? declarationsIn(`${value};`) : [[attribute, value] as const];
		colors.push(...declarations.flatMap(([property = '', text = '']) => namesIn(property, text)));
	}
	return colors;
}

/** Lists the colors a file sets itself, which should come from the theme tokens. */
function colorsIn(file: string, text: string): string[] {
	if (file.endsWith('.css')) return cssColors(text);
	if (file.endsWith('.ts')) return scriptColors(text);
	const blocks = [...text.matchAll(BLOCK_RE)].flatMap(([, tag, body = '']) => {
		if (tag?.toLowerCase() === 'style') return cssColors(body);
		return tag ? scriptColors(body) : [];
	});
	return [...markupColors(text.replace(BLOCK_RE, ' ')), ...blocks];
}

describe('colors', () => {
	it('are set only in the theme tokens', () => {
		const files = [
			'index.html',
			...readdirSync(path.join(root, 'src'), { encoding: 'utf8', recursive: true }).map((file) =>
				path.join('src', file)
			)
		].filter(
			(file) =>
				/\.(?:css|html|svelte|ts)$/.test(file) &&
				!/\.(?:test|spec)\.ts$/.test(file) &&
				file !== tokens
		);
		const colors = files.flatMap((file) =>
			colorsIn(file, readFileSync(path.join(root, file), 'utf8')).map(
				(color) => `${file}: ${color}`
			)
		);

		expect(colors).toEqual([]);
	});

	it('are found in styles, markup and scripts', () => {
		const component = `<script>
	const icons = import.meta.glob('./icons/*.svg');
	const accent = '#123456';
	const note = '<!-- not a comment -->';
	class Mark {
		#added = false;
	}
</script>

<svg><path fill="Red" stroke="currentColor" /><rect fill=olive /><circle fill={on ? 'Teal' : 'none'} /></svg>
<svg><line stroke={\`Purple\`} /><path fill="url(#fade)" /></svg>
<div style="background: var(--x); color: tomato" style:border-color="CanvasText" class="gray"></div>
<p style:color|important="Navy" style:animation="highlight 1s" style="font: menu"></p>
<p style:background-color={'maroon'} style="font-family: {serif ? 'Silver Serif' : 'x'}">&#123;on&#125;</p>
<!-- <p style="color: black"></p> -->

<style>
	/* color: black */
	.a {
		color: navy;
		transition: background 0.1s;
		border: 1px solid transparent;
		animation: highlight 1s;
	}
	.b {
		--shade: hsl(0 0% 50%);
		font-family: 'Coral Sans';
		background: url(teal.svg);
	}
	#added {
		color: inherit;
	}
</style>`;

		expect(colorsIn('Part.svelte', component)).toEqual([
			'Red',
			'olive',
			'Teal',
			'Purple',
			'tomato',
			'CanvasText',
			'Navy',
			'maroon',
			'#123456',
			'navy',
			'hsl('
		]);
		const css = `:root {
	--muted: Gray;
}
.a::before {
	content: "/*";
}
.a:hover {
	color: inherit;
	font: menu;
	-webkit-text-stroke: 1px Red;
	fill: url(#fade);
}`;
		expect(colorsIn('base.css', css)).toEqual(['Gray', 'Red']);

		const script = `class A {
	#bad = 'white';
}
// '#fff'
const value = 'oklch(0.5 0 0)';
const slash = /a\\//; const quote = /'/; const shade = '#fff';
const ratio = width / height; const ink = '#000'; const half = ratio / 2;
const mark = (text: string) => { return /'/.test(text) ? '#111' : ''; };`;
		expect(colorsIn('colors.ts', script)).toEqual(['oklch(', '#fff', '#000', '#111']);
	});
});
