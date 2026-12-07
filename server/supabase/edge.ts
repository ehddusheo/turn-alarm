import { handle } from "./photo-worker.mjs";

const functionPrefix = /^\/(?:functions\/v1\/)?hankan-photo(?=\/|$)/;
const database = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const ledger = database && serviceKey
  ? {
    getByName() {
      return {
        async fetch(url: string, init: RequestInit) {
          const response = await fetch(`${database}/rest/v1/rpc/hankan_photo_ledger`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${serviceKey}`,
              apikey: serviceKey,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              action: new URL(url).pathname,
              payload: JSON.parse(String(init.body)),
            }),
          });
          if (!response.ok) throw new Error("Photo usage ledger unavailable");
          const { status, body } = await response.json();
          return Response.json(body, { status });
        },
      };
    },
  }
  : undefined;

const env = {
  OPENAI_API_KEY: Deno.env.get("OPENAI_API_KEY"),
  HANKAN_BETA_INVITES: Deno.env.get("HANKAN_BETA_INVITES"),
  HANKAN_CONNECT_HASH: Deno.env.get("HANKAN_CONNECT_HASH"),
  HANKAN_CONNECT_EXPIRES: Deno.env.get("HANKAN_CONNECT_EXPIRES"),
  HANKAN_CONNECT_ACCESS: Deno.env.get("HANKAN_CONNECT_ACCESS"),
  HANKAN_ADMIN_TOKEN: Deno.env.get("HANKAN_ADMIN_TOKEN"),
  HANKAN_OWNER_TOKEN_HASH: Deno.env.get("HANKAN_OWNER_TOKEN_HASH"),
  HANKAN_MONTHLY_CAP: Deno.env.get("HANKAN_MONTHLY_CAP"),
  HANKAN_REGISTRATION_KEY: Deno.env.get("HANKAN_REGISTRATION_KEY"),
  BETA_USAGE: ledger,
};

Deno.serve((request) => {
  const url = new URL(request.url);
  url.pathname = url.pathname.replace(functionPrefix, "") || "/";
  return handle(new Request(url, request), env);
});
