// The page that an old instance shows after a handover (see handover.sh), until Render stops it.
// Render sends visitors to the old instance until the new instance is ready.
import http from "node:http";

const port = Number(process.env.PORT ?? 10000);

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="5">
<title>Edos is restarting</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#f7f5f0;color:#14161a}
main{padding:24px;text-align:center}
</style>
</head>
<body>
<main>
<h1>Edos is restarting</h1>
<p>This takes about a minute. The page loads again by itself.</p>
</main>
</body>
</html>
`;

const server = http.createServer((req, res) => {
  // Render checks the health of the instance with GET /. A 200 stops Render from restarting it.
  if (req.method === "GET" && !req.url?.startsWith("/api/")) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(page);
    return;
  }
  res.writeHead(503, { "content-type": "application/json", "retry-after": "30" });
  res.end(JSON.stringify({ error: "Edos is restarting. Try again in a minute." }));
});
server.listen(port);

// Node ignores SIGTERM when it is the main process of the instance and has no handler.
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => process.exit(0));
