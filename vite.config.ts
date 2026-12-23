import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
    root: 'client',
    publicDir: 'public',
    plugins: [react(), tailwindcss()],
    resolve: {
        alias: {
            '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
        },
    },
    build: {
        outDir: '../dist/client',
        emptyOutDir: true,
    },
    server: {
        port: 5173,
        proxy: {
            '/api': 'http://localhost:8787',
            '/ws': {
                target: 'ws://localhost:8787',
                ws: true,
            },
        },
    },
});