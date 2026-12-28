import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';

if (import.meta.env.DEV) (await import('./sim/sim')).install();
mount(App, { target: document.getElementById('app')! });
