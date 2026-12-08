import { defineConfig } from 'vite';

// relative base so the static build works on GitHub Pages / Cloudflare Pages sub-paths
export default defineConfig({ base: './' });
