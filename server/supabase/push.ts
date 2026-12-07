import webPush from "npm:web-push@3.6.7";

const site = "https://ehddusheo.github.io";
const database = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const publicKey = Deno.env.get("FIRSTCUT_PUSH_PUBLIC") ?? "";
const privateKey = Deno.env.get("FIRSTCUT_PUSH_PRIVATE") ?? "";
const dispatchSecret = Deno.env.get("FIRSTCUT_PUSH_DISPATCH") ?? "";
const cors = {
  "Access-Control-Allow-Origin": site,
  "Access-Control-Allow-Headers": "content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Cache-Control": "no-store",
};
const missionPattern = /^[A-Za-z0-9_-]{1,100}$/;
const tokenPattern = /^[a-f0-9]{64}$/;

type Subscription = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};
type Job = { mission: string; due: number };
type Delivery = Job & { device: string; subscription: Subscription };

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: cors });
}

async function rpc(command: string, data: object = {}) {
  const response = await fetch(`${database}/rest/v1/rpc/firstcut_push_command`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${serviceKey}`,
      apikey: serviceKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ command, data }),
    signal: AbortSignal.timeout(4500),
  });
  if (!response.ok) throw Error(`database_${response.status}`);
  return await response.json();
}

function validSubscription(value: Subscription | undefined): value is Subscription {
  if (typeof value?.endpoint !== "string" || value.endpoint.length > 1024) return false;
  // Chrome on Android uses FCM. Restrict outbound requests to its push endpoint.
  if (!/^https:\/\/fcm\.googleapis\.com\/(?:fcm\/send|wp)\/[A-Za-z0-9_:\-.~]+$/.test(value.endpoint))
    return false;
  return typeof value.keys?.p256dh === "string" && /^B[A-Za-z0-9_-]{86}$/.test(value.keys.p256dh) &&
    typeof value.keys?.auth === "string" && /^[A-Za-z0-9_-]{22}$/.test(value.keys.auth);
}

async function deviceHash(token: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");
}

async function send(subscription: Subscription, job?: Job): Promise<"sent" | "expired" | "failed" | "retry"> {
  if (!validSubscription(subscription)) return "expired";
  const payload = job ? { mission: job.mission, due: job.due } : { test: true };
  const topic = job
    ? (await deviceHash(`${job.mission}:${job.due}`)).slice(0, 32)
    : "firstcut-notification-test";
  let details: ReturnType<typeof webPush.generateRequestDetails>;
  try {
    details = webPush.generateRequestDetails(subscription, JSON.stringify(payload), {
      TTL: 180,
      urgency: "high",
      topic,
      vapidDetails: { subject: `${site}/turn-alarm/`, publicKey, privateKey },
    });
  } catch {
    return "failed";
  }
  try {
    const response = await fetch(details.endpoint, {
      method: "POST",
      headers: details.headers as HeadersInit,
      body: Uint8Array.from(details.body),
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) return "sent";
    if (response.status === 404 || response.status === 410) return "expired";
    return response.status === 429 || response.status >= 500 ? "retry" : "failed";
  } catch {
    return "retry";
  }
}

async function dispatch() {
  const jobs: Delivery[] = await rpc("claim");
  await Promise.all(jobs.map(async ({ device, subscription, mission, due }) => {
    try {
      const result = await send(subscription, { mission, due });
      if (result === "expired") await rpc("expired", { device, endpoint: subscription.endpoint });
      else if (result !== "retry") await rpc("finish", { device, mission, due });
    } catch {
      console.error("push_delivery_state");
    }
  }));
  return reply({ claimed: jobs.length });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const action = new URL(request.url).pathname.split("/").at(-1);
  if (!publicKey || !privateKey || !dispatchSecret || !database || !serviceKey)
    return reply({ error: "unavailable" }, 503);
  try {
    if (action === "dispatch" && request.method === "POST") {
      if (request.headers.get("Authorization") !== `Bearer ${dispatchSecret}`)
        return reply({ error: "denied" }, 401);
      return await dispatch();
    }
    if (request.headers.get("Origin") !== site) return reply({ error: "origin" }, 403);
    if (action === "config" && request.method === "GET") return reply({ publicKey });
    if (request.method !== "POST") return reply({ error: "method" }, 405);
    if (Number(request.headers.get("Content-Length")) > 150000)
      return reply({ error: "size" }, 413);
    const raw = await request.text();
    if (raw.length > 150000) return reply({ error: "size" }, 413);
    let data;
    try { data = JSON.parse(raw); } catch { return reply({ error: "body" }, 400); }
    if (typeof data?.token !== "string" || !tokenPattern.test(data.token))
      return reply({ error: "token" }, 400);
    const device = await deviceHash(data.token);
    if (action === "sync") {
      if (!validSubscription(data.subscription)) return reply({ error: "subscription" }, 400);
      if (!Array.isArray(data.jobs) || data.jobs.length > 1000 ||
          data.jobs.some((job: Job) => typeof job?.mission !== "string" ||
            !missionPattern.test(job.mission) || !Number.isSafeInteger(job.due)))
        return reply({ error: "schedule" }, 400);
      const synced = await rpc("sync", { device, subscription: data.subscription, jobs: data.jobs });
      return reply(synced, synced.error ? 409 : 200);
    }
    if (action === "disable") return reply(await rpc("disable", { device }));
    if (action === "test") {
      const result = await rpc("test", { device });
      if (!result.subscription) return reply(result, result.error === "too_soon" ? 429 : 404);
      const delivery = await send(result.subscription);
      if (delivery === "expired") await rpc("expired", { device, endpoint: result.subscription.endpoint });
      return delivery === "sent" ? reply({ sent: true }) : reply({ error: delivery }, 503);
    }
    return reply({ error: "not_found" }, 404);
  } catch {
    console.error("push_request_failed", action);
    return reply({ error: "unavailable" }, 503);
  }
});
