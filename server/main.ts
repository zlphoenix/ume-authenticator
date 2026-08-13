import { startLocalServer } from "./http/start.js";

export { startLocalServer };

if (import.meta.url === `file://${process.argv[1]}`) {
  void startLocalServer().then(({ port }) => console.log(`ume-authenticator listening on http://127.0.0.1:${port}`));
}
