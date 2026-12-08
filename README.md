# create-svelte

Everything you need to build a Svelte project, powered by [`create-svelte`](https://github.com/sveltejs/kit/tree/main/packages/create-svelte).

## Creating a project

If you're seeing this, you've probably already done this step. Congrats!

```bash
# create a new project in the current directory
npm create svelte@latest

# create a new project in my-app
npm create svelte@latest my-app
```

## Developing

Once you've created a project and installed dependencies with `npm install` (or `pnpm install` or `yarn`), start a development server:

```bash
npm run dev

# or start the server and open the app in a new browser tab
npm run dev -- --open
```

To skip the login page on localhost, put an existing group member's account in
`.env.local` (gitignored) and restart the dev server:

```bash
VITE_DEV_LOGIN_EMAIL=you@example.com
VITE_DEV_LOGIN_PASSWORD=...
```

The dev server then signs that account in on `localhost` or a home-network address (a
phone on the same Wi-Fi; anyone on that network gets signed in) when nobody is signed in.
Signing out skips it on the page you land on; the next reload signs in again. Production
builds (`npm run build`, `preview`, the Playwright runs) don't include it.

### Testing on a phone

```bash
npm run dev:phone
```

This serves the dev server over HTTPS on your network, on port 5174, so it can run beside
`npm run dev` (plain HTTP on 5173 for the desktop). Open the `https://192.168.x.x:5174`
address it prints and accept the certificate warning once (the certificate is
self-signed). Plain `http://` on a network address isn't a secure context, so the browser
hides Web Locks and stock changes refuse to run there.

## Building

To create a production version of your app:

```bash
npm run build
```

You can preview the production build with `npm run preview`.

> To deploy your app, you may need to install an [adapter](https://kit.svelte.dev/docs/adapters) for your target environment.
