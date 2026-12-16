import { standardKeymap } from '@codemirror/commands';
import {
	countColumn,
	EditorSelection,
	EditorState,
	RangeSet,
	type Extension,
	type Range,
	type SelectionRange
} from '@codemirror/state';
import {
	Decoration,
	EditorView,
	GutterMarker,
	gutterLineClass,
	keymap,
	layer,
	lineNumbers,
	RectangleMarker,
	scrollPastEnd,
	ViewPlugin
} from '@codemirror/view';

const currentLineBand = Decoration.line({ class: 'current-line' });

// While the view has focus, the line the keyboard is on gets a band behind its text, as the
// caret's line does in VS Code, except while text is selected.
const currentLine = EditorView.decorations.compute(['selection'], (state) => {
	const { main } = state.selection;
	if (!main.empty) return Decoration.none;
	return Decoration.set(currentLineBand.range(state.doc.lineAt(main.head).from));
});

class CurrentLineNumber extends GutterMarker {
	override elementClass = 'current-line-number';
}

const currentLineNumber = new CurrentLineNumber();

/**
 * Where the keyboard is: the selection's moving end, or the line break before it when a selection
 * ends at the start of a line, so that the line it ends on stays current.
 */
export function keyboardPosition(state: EditorState): number {
	const { anchor, head } = state.selection.main;
	return head > anchor && head === state.doc.lineAt(head).from ? head - 1 : head;
}

// The same line's number is brighter.
const currentNumber = gutterLineClass.compute(['selection'], (state) => {
	const line = state.doc.lineAt(keyboardPosition(state));
	return RangeSet.of(currentLineNumber.range(line.from));
});

/**
 * With no caret to start from, Shift+Up and Shift+Down select whole lines with their line breaks.
 * The first press takes in every line the selection touches; each further press adds or drops a
 * line at its moving end.
 */
export function selectLines(state: EditorState, direction: 1 | -1): SelectionRange {
	const { doc } = state;
	const { anchor, head, from, to } = state.selection.main;
	const lineStart = (number: number) => doc.line(number).from;
	const lineEnd = (number: number) => (number < doc.lines ? doc.line(number + 1).from : doc.length);
	const wholeLines = (anchorLine: number, headLine: number) =>
		headLine > anchorLine || (headLine === anchorLine && direction === 1)
			? EditorSelection.range(lineStart(anchorLine), lineEnd(headLine))
			: EditorSelection.range(lineEnd(anchorLine), lineStart(headLine));
	const first = doc.lineAt(from).number;
	const lastLine = doc.lineAt(to);
	const last = to > from && to === lastLine.from ? lastLine.number - 1 : lastLine.number;
	const anchorLine = head < anchor ? last : first;
	const headLine = head < anchor ? first : last;
	const widened = wholeLines(anchorLine, headLine);
	if (widened.from !== from || widened.to !== to) return widened;
	return wholeLines(anchorLine, Math.min(Math.max(headLine + direction, 1), doc.lines));
}

function clearSelection(view: EditorView) {
	if (view.state.selection.main.empty) return false;
	const anchor = keyboardPosition(view.state);
	view.dispatch({ selection: { anchor }, userEvent: 'select' });
	return true;
}

function extendByLines(direction: 1 | -1) {
	return (view: EditorView) => {
		const selection = selectLines(view.state, direction);
		view.dispatch({ selection, scrollIntoView: true, userEvent: 'select' });
		return true;
	};
}

const selectionKeys = keymap.of([
	{ key: 'Shift-ArrowDown', run: extendByLines(1) },
	{ key: 'Shift-ArrowUp', run: extendByLines(-1) },
	{ key: 'Escape', run: clearSelection }
]);

/** The columns a line's wrapped rows are indented by: its own indent, or 0 for a blank line. */
export function hangingIndentColumns(text: string, tabSize: number): number {
	const indent = /^[ \t]*/.exec(text)?.[0] ?? '';
	return indent.length === text.length ? 0 : countColumn(indent, tabSize);
}

// Wrapped rows continue under the line's own indent, as with VS Code's "same" wrapping indent.
const hangingIndent = EditorView.decorations.compute(['doc'], (state) => {
	const marks: Range<Decoration>[] = [];
	for (let number = 1; number <= state.doc.lines; number++) {
		const line = state.doc.line(number);
		const columns = hangingIndentColumns(line.text, state.tabSize);
		if (columns === 0) continue;
		const style = `--indent: ${String(columns)}`;
		marks.push(Decoration.line({ attributes: { style } }).range(line.from));
	}
	return Decoration.set(marks);
});

// Selection covers only the text, so it never looks as if more than the text is copied. A selected
// line break shows as a sliver past its line's end.
const selection = layer({
	above: false,
	class: 'selection-layer',
	update: (update) => update.docChanged || update.selectionSet || update.viewportChanged,
	markers(view) {
		const { from, to } = view.state.selection.main;
		const start = Math.max(from, view.viewport.from);
		const end = Math.min(to, view.viewport.to);
		if (start >= end) return [];
		const scroller = view.scrollDOM.getBoundingClientRect();
		const left = scroller.left - view.scrollDOM.scrollLeft * view.scaleX;
		const top = scroller.top - view.scrollDOM.scrollTop * view.scaleY;
		const markers: RectangleMarker[] = [];
		for (let pos = start; pos <= end;) {
			const line = view.state.doc.lineAt(pos);
			for (const row of selectedRows(view, Math.max(start, line.from), Math.min(end, line.to))) {
				markers.push(
					new RectangleMarker('selection', row.left - left, row.top - top, row.width, row.height)
				);
			}
			pos = line.to + 1;
		}
		return markers;
	}
});

interface Row {
	left: number;
	top: number;
	width: number;
	height: number;
}

// The screen rows of one line that hold selected text or its line break, each as tall as a line.
function selectedRows(view: EditorView, from: number, to: number): Row[] {
	const line = view.state.doc.lineAt(from);
	const height = view.defaultLineHeight;
	const lineTop = view.documentTop + view.lineBlockAt(line.from).top;
	const rows = new Map<number, { left: number; right: number }>();
	const add = (top: number, bottom: number, left: number, right: number) => {
		const index = Math.floor(((top + bottom) / 2 - lineTop) / height);
		const row = rows.get(index);
		rows.set(index, {
			left: Math.min(row?.left ?? left, left),
			right: Math.max(row?.right ?? right, right)
		});
	};
	if (from < to) {
		const startAt = view.domAtPos(from, 1);
		const endAt = view.domAtPos(to, -1);
		const range = document.createRange();
		range.setStart(startAt.node, startAt.offset);
		range.setEnd(endAt.node, endAt.offset);
		for (const rect of range.getClientRects()) {
			if (rect.width > 0) add(rect.top, rect.bottom, rect.left, rect.right);
		}
	}
	const end = to === line.to && view.state.selection.main.to > line.to && view.coordsAtPos(to, -1);
	if (end) add(end.top, end.bottom, end.left, end.left + view.defaultCharacterWidth / 2);
	return [...rows].map(([index, { left, right }]) => ({
		left,
		top: lineTop + index * height,
		width: right - left,
		height
	}));
}

// The click that brings the window back keeps the selection made before leaving it, so that text
// can still be copied.
const keepSelectionOnReturn = ViewPlugin.fromClass(
	class {
		readonly view: EditorView;
		kept: EditorSelection | null = null;
		returnedAt = -Infinity;
		readonly leave = () => {
			const { selection } = this.view.state;
			this.kept = selection.main.empty ? null : selection;
		};
		readonly back = () => {
			this.returnedAt = performance.now();
		};

		constructor(view: EditorView) {
			this.view = view;
			window.addEventListener('blur', this.leave);
			window.addEventListener('focus', this.back);
		}

		destroy() {
			window.removeEventListener('blur', this.leave);
			window.removeEventListener('focus', this.back);
		}
	},
	{
		eventObservers: {
			mousedown(_event, view) {
				const selection = this.kept;
				this.kept = null;
				const returning = !document.hasFocus() || performance.now() - this.returnedAt < 300;
				if (!selection || !returning) return;
				const restore = () => {
					if (view.state.selection.main.empty) view.dispatch({ selection });
				};
				window.addEventListener('mouseup', restore, { once: true });
			}
		}
	}
);

// While the pointer is elsewhere, the scrollbar shows only during a scroll, as in VS Code.
const scrollbarOnScroll = ViewPlugin.fromClass(
	class {
		timer: ReturnType<typeof setTimeout> | undefined;

		destroy() {
			clearTimeout(this.timer);
		}
	},
	{
		eventObservers: {
			scroll(_event, view) {
				view.scrollDOM.classList.add('scrolling');
				clearTimeout(this.timer);
				this.timer = setTimeout(() => {
					view.scrollDOM.classList.remove('scrolling');
				}, 1000);
			}
		}
	}
);

// One mark per wrapped row, in the number's place.
const wrapMark = `url("data:image/svg+xml,${encodeURIComponent(
	"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 19' fill='none' stroke='black'>" +
		"<path d='M2.5 5v4.5a2 2 0 0 0 2 2H9M6.5 9 9 11.5 6.5 14'/></svg>"
)}")`;

const theme = EditorView.theme(
	{
		'&': {
			height: '100%',
			color: 'var(--color-text)',
			backgroundColor: 'var(--color-surface)'
		},
		// The current line's band shows where focus is.
		'&.cm-focused': { outline: 'none' },
		// Read-only text shows no caret, as in a document. Arrow keys still move and select.
		'.cm-content': { caretColor: 'transparent' },
		'.cm-scroller': {
			fontFamily: 'var(--font-code)',
			fontSize: 'var(--font-size-code)',
			lineHeight: 'var(--line-height-code)'
		},
		'.cm-line': {
			padding: '0 16px 0 0',
			textIndent: 'calc(var(--indent, 0) * 1ch) hanging'
		},
		'&.cm-focused .current-line': { backgroundColor: 'var(--color-current-line)' },
		'.cm-gutters': {
			color: 'var(--color-line-number)',
			backgroundColor: 'var(--color-surface)',
			border: 'none'
		},
		'.cm-lineNumbers .cm-gutterElement': {
			position: 'relative',
			minWidth: '56px',
			padding: '0 16px 0 12px'
		},
		'.cm-lineNumbers .cm-gutterElement::after': {
			position: 'absolute',
			top: 'var(--line-height-code)',
			right: '16px',
			bottom: '0',
			width: '10px',
			content: '""',
			backgroundColor: 'currentColor',
			mask: `${wrapMark} top / 10px var(--line-height-code) repeat-y`
		},
		'&.cm-focused .current-line-number': { color: 'var(--color-text)' },
		// The selection layer below draws the selection instead.
		'.cm-line::selection, .cm-line ::selection': { backgroundColor: 'transparent' },
		'.selection': { background: 'var(--color-selection-inactive)' },
		'&.cm-focused .selection': { background: 'var(--color-selection)' },
		// A slim pill with no arrows, shown while the pointer is on the view or it scrolls. The
		// scroller's own style has to change for Chromium to repaint its scrollbar.
		'.cm-scroller:hover, .cm-scroller.scrolling': {
			'--scrollbar-thumb': 'var(--color-scrollbar)'
		},
		'.cm-scroller::-webkit-scrollbar': { width: '12px' },
		'.cm-scroller::-webkit-scrollbar-thumb': {
			backgroundColor: 'var(--scrollbar-thumb, transparent)',
			backgroundClip: 'padding-box',
			border: '3px solid transparent',
			borderRadius: '6px'
		},
		'.cm-scroller::-webkit-scrollbar-thumb:hover': {
			backgroundColor: 'var(--color-scrollbar-hover)'
		},
		'.cm-scroller::-webkit-scrollbar-thumb:active': {
			backgroundColor: 'var(--color-scrollbar-active)'
		}
	},
	{ dark: true }
);

/** The read-only config view: line numbers, wrapping, selection and keys, in the workbench's look. */
export const viewer: Extension = [
	EditorState.readOnly.of(true),
	EditorView.lineWrapping,
	scrollPastEnd(),
	EditorView.contentAttributes.of({ 'aria-label': 'Config' }),
	lineNumbers(),
	currentLine,
	currentNumber,
	hangingIndent,
	selection,
	selectionKeys,
	keymap.of(standardKeymap),
	keepSelectionOnReturn,
	scrollbarOnScroll,
	theme
];
