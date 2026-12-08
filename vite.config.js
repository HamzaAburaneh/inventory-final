import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vite';

export default defineConfig(({ command, mode, isPreview }) => ({
	plugins: [
		tailwindcss(),
		sveltekit(),
		// `npm run dev:phone`: the dev server over HTTPS on the home network, port 5174
		// so it runs beside plain `npm run dev` on 5173. A phone
		// reaching http://192.168.x.x is not a secure context, so the browser hides
		// Web Locks and the stock queue refuses to run. Self-signed certificate:
		// accept the warning once on the phone. Plain `npm run dev`, preview and the
		// Playwright runs stay on HTTP.
		command === 'serve' && !isPreview && mode === 'phone' && basicSsl()
	],
	test: {
		include: ['src/**/*.{test,spec}.js']
	}
}));
