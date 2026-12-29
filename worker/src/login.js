import { ReceiptError } from "./nfce.js";

const KEYS = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };

const toBytes = (part) => Uint8Array.from(atob(part.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));
const toJson = (part) => JSON.parse(new TextDecoder().decode(toBytes(part)));

function readToken(token) {
  try {
    const [header, claims, signature] = token.split(".");
    return { header: toJson(header), claims: toJson(claims), signature: toBytes(signature), signed: new TextEncoder().encode(`${header}.${claims}`) };
  } catch {
    return null;
  }
}

function isCurrent(claims, project) {
  const now = Date.now() / 1000;
  return claims?.aud === project && claims.iss === `https://securetoken.google.com/${project}`
    && claims.exp > now && claims.iat <= now && claims.auth_time <= now && Boolean(claims.sub);
}

async function findKey(id) {
  try {
    // Cloudflare keeps the answer for as long as Google's Cache-Control says.
    const response = await fetch(KEYS, { cf: { cacheEverything: true } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()).keys.find(({ kid }) => kid === id);
  } catch (error) {
    throw new ReceiptError("login-unavailable", error.message);
  }
}

// The rules are Firebase's: https://firebase.google.com/docs/auth/admin/verify-id-tokens
export async function requireLogin(request, project) {
  const token = readToken(request.headers.get("Authorization")?.replace(/^Bearer /, ""));
  if (!project || token?.header?.alg !== "RS256" || !isCurrent(token.claims, project)) throw new ReceiptError("login-required");

  const jwk = await findKey(token.header.kid);
  if (!jwk) throw new ReceiptError("login-required");
  const key = await crypto.subtle.importKey("jwk", jwk, RSA, false, ["verify"]);
  if (!await crypto.subtle.verify(RSA, key, token.signature, token.signed)) throw new ReceiptError("login-required");
}
