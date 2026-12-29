// Usage: node scripts/probe.mjs <worker url> <key or QR Code link> [times]
// ID_TOKEN holds the Firebase token of a signed-in person, since the Worker only answers to one.
// The pause keeps the probe under the request limit Sefaz applies per IP.
const PAUSE = 10000;
const [workerUrl, code, times = "5"] = process.argv.slice(2);
if (!workerUrl || !code) {
  console.error("usage: node scripts/probe.mjs <worker url> <key or QR Code link> [times]");
  process.exit(2);
}

let read = 0;
for (let i = 1; i <= Number(times); i++) {
  if (i > 1) await new Promise((resolve) => setTimeout(resolve, PAUSE));
  const startedAt = Date.now();
  const response = await fetch(new URL("/receipt", workerUrl), {
    method: "POST", headers: { Authorization: `Bearer ${process.env.ID_TOKEN}` }, body: JSON.stringify({ code })
  });
  const body = await response.json().catch(() => ({ error: "not-json" }));
  if (response.ok) read++;
  const result = response.ok ? `${body.items.length} items, ${body.totalCents} cents` : `${body.error} ${body.detail ?? ""}`;
  console.log(`${i}. HTTP ${response.status} in ${Date.now() - startedAt} ms: ${result}`);
}
console.log(`${read} of ${times} read`);
process.exitCode = read === Number(times) ? 0 : 1;
