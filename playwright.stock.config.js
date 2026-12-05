import config from './playwright.config.js';

// Stock and vendor fixtures create their own isolated servers; the queue fixture is a
// production bundle. The firestore-* suites run app modules in Node against the
// emulators (no browser) and skip every project except chromium.
export default {
	...config,
	webServer: undefined,
	workers: 1,
	testMatch:
		/(stock-(locations-ui|queue-emulator)|vendor-dialogs-ui|firestore-(rules|flows)-emulator)\.test\.js/
};
