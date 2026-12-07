const dayKey = () =>
  new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
const reply = (status, body) => Response.json(body, { status });

export class BetaUsage {
  constructor(state) {
    this.storage = state.storage;
  }

  async fetch(request) {
    const action = new URL(request.url).pathname;
    const body = await request.json();
    const day = dayKey();
    const month = day.slice(0, 7);
    const monthlyKey = `member:${body.member}:${month}`;
    const dailyKey = `member:${body.member}:${day}`;
    const globalKey = `all:${month}`;
    const metricsKey = `models:${month}`;
    const kv = this.storage.kv;

    if (action === "/summary") {
      return reply(200, {
        month,
        requests: kv.get(globalKey) || 0,
        models: kv.get(metricsKey) || {},
      });
    }
    if (action === "/record") {
      const { usage } = body;
      if (!usage || !/^[a-z0-9][a-z0-9._-]{0,99}$/i.test(usage.model))
        return reply(400, {});
      this.storage.transactionSync(() => {
        const models = kv.get(metricsKey) || {};
        const row = Object.hasOwn(models, usage.model)
          ? models[usage.model]
          : {};
        row.requests = (row.requests || 0) + 1;
        row.input = (row.input || 0) + (usage.input || 0);
        row.output = (row.output || 0) + (usage.output || 0);
        row.usdNanos = (row.usdNanos || 0) + (usage.usdNanos || 0);
        if (usage.usdNanos === null) row.unpriced = (row.unpriced || 0) + 1;
        models[usage.model] = row;
        kv.put(metricsKey, models);
      });
      return reply(200, { saved: true });
    }

    if (action !== "/reserve" && action !== "/status") return reply(404, {});
    return this.storage.transactionSync(() => {
      const perMonth = kv.get(monthlyKey) || 0;
      const perDay = kv.get(dailyKey) || 0;
      const global = kv.get(globalKey) || 0;
      const remaining = Math.max(
        0,
        Math.min(
          body.monthly - perMonth,
          body.daily - perDay,
          body.global - global,
        ),
      );
      if (action === "/status") return reply(200, { active: true, remaining });
      if (!remaining) return reply(429, { error: "beta_limit" });
      kv.put(monthlyKey, perMonth + 1);
      kv.put(dailyKey, perDay + 1);
      kv.put(globalKey, global + 1);
      return reply(200, { remaining: remaining - 1 });
    });
  }
}

export function betaLedger(env, path, body) {
  return env.BETA_USAGE.getByName("hankan-beta").fetch(
    `https://usage.internal${path}`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export async function tokenFingerprint(token) {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
  );
  return Array.from(digest, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export async function betaMember(token, env) {
  if (!/^hc1\.[A-Za-z0-9_-]{24,64}$/.test(token)) return null;
  const hash = await tokenFingerprint(token);
  if (hash === env.HANKAN_OWNER_TOKEN_HASH) return { unlimited: true };
  let invites;
  try {
    invites = JSON.parse(env.HANKAN_BETA_INVITES || "{}");
  } catch {
    return null;
  }
  if (!Object.hasOwn(invites, hash)) return null;
  const member = invites[hash];
  if (
    !member ||
    !/^[A-Za-z0-9_-]{1,50}$/.test(member.id) ||
    !Number.isFinite(Date.parse(member.expires)) ||
    Date.parse(member.expires) <= Date.now() ||
    !Number.isSafeInteger(member.monthly) ||
    member.monthly < 1 ||
    !Number.isSafeInteger(member.daily) ||
    member.daily < 1
  )
    return null;
  const configured = Number(env.HANKAN_MONTHLY_CAP || 500);
  if (!Number.isSafeInteger(configured) || configured < 1) return null;
  return {
    member: member.id,
    monthly: member.monthly,
    daily: member.daily,
    global: configured,
  };
}
