import { requireLogin } from "./login.js";
import { fetchReceipt, readKey, ReceiptError } from "./nfce.js";

const ALLOWED_ORIGINS = new Set(["https://v-amorim.github.io", "http://127.0.0.1:8766", "http://localhost:8766"]);
const STATUS = { "login-required": 401, "login-unavailable": 502, "invalid-key": 400, "needs-file": 400, rejected: 422, unreadable: 502, "sefaz-unreachable": 502 };

function corsHeaders(request) {
  const origin = request.headers.get("Origin");
  if (!ALLOWED_ORIGINS.has(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    Vary: "Origin"
  };
}

export default {
  async fetch(request, env) {
    const headers = corsHeaders(request);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST" || new URL(request.url).pathname !== "/receipt") {
      return Response.json({ error: "not-found" }, { status: 404, headers });
    }

    try {
      await requireLogin(request, env.FIREBASE_PROJECT);
      const body = await request.json().catch(() => null);
      return Response.json(await fetchReceipt(readKey(body?.code)), { headers });
    } catch (error) {
      if (!(error instanceof ReceiptError)) throw error;
      return Response.json({ error: error.code, detail: error.detail }, { status: STATUS[error.code], headers });
    }
  }
};
