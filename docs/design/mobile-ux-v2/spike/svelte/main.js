import '../shared/style.css';
import { mount } from 'svelte';
import { startMark, endMark } from '../shared/harness.js';
import App from './App.svelte';
startMark();
mount(App, { target: document.getElementById('app') });
endMark();
