// The extension modules reach the browser through src/common/api.js, which
// resolves to `chrome` at import time. Node has no such global, so anything
// importing it would blow up on the first getURL call.
//
// Importing this file first installs just enough of that surface for the pure
// functions under test. It deliberately does *not* fake storage behaviour —
// tests here cover logic, not the browser.
globalThis.chrome = {
  runtime: {
    getURL: (path) => `chrome-extension://pomodomon/${path}`,
  },
  storage: { local: { get: async () => ({}), set: async () => {} } },
};
