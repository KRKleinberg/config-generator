import { mount } from 'svelte';
import App from './App.svelte';
import './styles/base.css';
import './styles/tokens.css';

const target = document.getElementById('app');
if (!target) throw new Error('Missing #app element');

const app = mount(App, { target });

export default app;
