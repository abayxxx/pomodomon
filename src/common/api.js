// Firefox exposes the promise-based `browser` namespace; Chrome/Edge/Brave/Opera
// expose `chrome`, which is also promise-based under MV3. Going through this
// shim keeps every call site `await`-able on all targets.
export const api = globalThis.browser ?? globalThis.chrome;
