import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// Admin-only proxy to the Anthropic API for Eclipse Force Prime OS.
// The API key lives ONLY in the ANTHROPIC_API_KEY function secret. It is never sent to the browser.
// Deployed to Supabase project pqcqrqjnfyrtmebtcnvb with verify_jwt = true.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const MODEL = "claude-sonnet-5-5";
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const auth = req.headers.get("Authorization") ?? "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: isAdmin, error: aerr } = await sb.rpc("is_admin");
  if (aerr || isAdmin !== true) return json({ error: "not_admin" }, 403);
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return json({ error: "not_configured" }, 503);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "bad_request" }, 400); }
  const prompt = typeof body?.prompt === "string" ? body.prompt : "";
  if (!prompt || prompt.length > 60000) return json({ error: "bad_request" }, 400);
  const content: any[] = [];
  const img = body?.image;
  if (img) {
    const okType = ["image/jpeg", "image/png", "image/webp"].includes(img.media_type);
    if (!okType || typeof img.data !== "string" || img.data.length > 7_000_000) return json({ error: "bad_image" }, 400);
    content.push({ type: "image", source: { type: "base64", media_type: img.media_type, data: img.data } });
  }
  content.push({ type: "text", text: prompt });
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: img ? 2500 : 1800, messages: [{ role: "user", content }] }),
      signal: AbortSignal.timeout(110_000),
    });
    if (!r.ok) {
      const code = r.status === 401 ? "bad_key" : r.status === 429 ? "rate_limited" : r.status === 402 || r.status === 400 ? "billing_or_request" : "upstream_error";
      let detail = "";
      try { detail = (await r.json())?.error?.message ?? ""; } catch { /* ignore */ }
      return json({ error: code, status: r.status, detail: String(detail).slice(0, 200) }, 502);
    }
    const out = await r.json();
    const text = (out?.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n");
    return json({ text });
  } catch (_e) {
    return json({ error: "upstream_timeout" }, 504);
  }
});
