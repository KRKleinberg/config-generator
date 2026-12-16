<script lang="ts">
	import { EditorView } from '@codemirror/view';
	import { viewer } from './viewer.ts';

	let { text }: { text: string } = $props();

	let view: EditorView | undefined;

	// CodeMirror styles itself with a constructed style sheet inside a shadow root, which the page's
	// CSP allows. Anywhere else it adds a style element, which the CSP blocks.
	function mount(host: HTMLElement) {
		const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
		const editor = new EditorView({ root, parent: root, doc: text, extensions: viewer });
		view = editor;
		return () => {
			editor.destroy();
			if (view === editor) view = undefined;
		};
	}

	export function focus() {
		view?.focus();
	}
</script>

<div class="config-view" {@attach mount}></div>

<style>
	.config-view {
		min-width: 0;
		min-height: 0;
	}
</style>
