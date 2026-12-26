import { home, WINDOWS } from "./paths.ts";
import { startServer, type App } from "./server.ts";
import { openPage } from "./system.ts";

const port = Number(process.env.AGINE_PORT ?? 5275), url = `http://127.0.0.1:${port}`;
const show = async () => { if (!process.argv.includes("--no-open")) await openPage(url); };

let app: App;
try { app = await startServer({ home: home(), port }); }
catch (e) {
  if ((e as NodeJS.ErrnoException).code !== "EADDRINUSE") throw e;
  const ours = await fetch(`${url}/`).then((r) => r.text()).then((t) => t.includes("<title>Agine</title>"), () => false);
  if (!ours) { console.error(`Port ${port} is used by another program. Choose another one, for example: ${WINDOWS ? "$env:AGINE_PORT=5276; npm start" : "AGINE_PORT=5276 npm start"}`); process.exit(1); }
  console.log(`Agine is already running at ${url}`);
  await show();
  process.exit(0);
}
let stopping = false;
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(s, async () => {
  if (stopping) return;
  stopping = true;
  await app.close();
  process.exit(0);
});
for (const s of [process.stdout, process.stderr]) s.on("error", () => { /* the terminal was closed */ });
console.log(`Agine is running at ${app.url}\nYour models are in ${home()}\nPress Ctrl-C to stop. A running job can be continued later.`);
await show();
