const endpoint = "https://oliqosufwcubqaqugodf.supabase.co/functions/v1/firstcut-push";
const storageKey = "firstcut-web-reminders";
const site = "https://ehddusheo.github.io";
const noticeId = /^[A-Za-z0-9_-]{1,100}$/;

const messages = {
  denied: "Chrome에서 첫발 사이트의 알림을 허용해 주세요.",
  unsupported: "갤럭시 Chrome에서 첫발을 다시 열어 주세요.",
  subscription_in_use: "알림을 끈 뒤 다시 켜 주세요.",
  too_soon: "테스트 알림은 30초 후 다시 보낼 수 있어요.",
  inactive: "알림을 다시 켜 주세요.",
  expired: "알림 연결이 만료됐어요. 다시 켜 주세요.",
};

function readState() {
  try { return JSON.parse(localStorage.getItem(storageKey)) || {}; }
  catch { return {}; }
}

function makeToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) => n.toString(16).padStart(2, "0")).join("");
}

function keyBytes(key) {
  return Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
}

async function request(action, data) {
  const body = data && JSON.stringify(data);
  const result = await fetch(`${endpoint}/${action}`, body ? {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: new TextEncoder().encode(body).byteLength < 60000,
    signal: AbortSignal.timeout(12000),
  } : { signal: AbortSignal.timeout(12000) });
  const response = await result.json();
  if (!result.ok || response.error) throw Error(response.error || "network");
  return response;
}

export function createWebReminders(readEvents, onState, openMission) {
  const supported = location.origin === site && "serviceWorker" in navigator &&
    "PushManager" in window && "Notification" in window;
  let ready;
  let running;
  let pending = false;
  let retry;
  let sendingTest = false;

  function saveState(state) {
    try { localStorage.setItem(storageKey, JSON.stringify(state)); }
    catch { throw Error("storage"); }
  }

  function registration() {
    ready ||= navigator.serviceWorker.register(new URL("./firstcut-sw.js", import.meta.url))
      .then(() => navigator.serviceWorker.ready)
      .catch((error) => {
        ready = undefined;
        throw error;
      });
    return ready;
  }

  function status() {
    const state = readState();
    return {
      supported,
      allowed: supported && Notification.permission === "granted",
      blocked: supported && Notification.permission === "denied",
      enabled: Boolean(state.enabled),
      synced: Boolean(state.synced),
      pending: Boolean(running),
      testing: sendingTest,
    };
  }

  function eligibleJobs() {
    const now = Date.now();
    return readEvents()
      .filter(({ id, done, dueAt, startsAt }) => {
        const due = dueAt || startsAt;
        return !done && noticeId.test(id) && Number.isSafeInteger(due) &&
          due >= now - 180000 && due <= now + 31536000000;
      })
      .map(({ id, dueAt, startsAt }) => ({ mission: id, due: dueAt || startsAt }))
      .sort((a, b) => a.due - b.due)
      .slice(0, 1000);
  }

  async function syncOnce() {
    const state = readState();
    if (!state.enabled || Notification.permission !== "granted") return;
    const worker = await registration();
    let subscription = await worker.pushManager.getSubscription();
    if (!subscription) {
      const { publicKey } = await request("config");
      subscription = await worker.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(publicKey),
      });
    }
    await request("sync", { token: state.token, subscription: subscription.toJSON(), jobs: eligibleJobs() });
    if (readState().enabled) saveState({ ...state, synced: true });
  }

  function sync() {
    if (!status().allowed || !readState().enabled) return Promise.resolve(false);
    clearTimeout(retry);
    pending = true;
    if (running) return running;
    running = (async () => {
      try {
        while (pending && readState().enabled) {
          pending = false;
          if (navigator.locks) await navigator.locks.request("firstcut-web-reminders", syncOnce);
          else await syncOnce();
        }
        return true;
      } catch (error) {
        const state = readState();
        if (state.enabled) saveState({ ...state, synced: false });
        if (!document.hidden && navigator.onLine && !messages[error.message])
          retry = setTimeout(sync, 30000);
        return false;
      } finally {
        running = undefined;
        onState();
      }
    })();
    onState();
    return running;
  }

  async function enable() {
    if (!supported) throw Error("unsupported");
    if (await Notification.requestPermission() !== "granted") throw Error("denied");
    const existing = readState();
    saveState({ token: existing.token || makeToken(), enabled: true, synced: Boolean(existing.synced) });
    return await sync();
  }

  async function disable() {
    const state = readState();
    if (!state.token) return;
    saveState({ token: state.token, enabled: false, synced: false });
    clearTimeout(retry);
    if (running) await running;
    if (supported) {
      const worker = await navigator.serviceWorker.getRegistration(new URL("./", import.meta.url));
      await (await worker?.pushManager.getSubscription())?.unsubscribe();
    }
    await request("disable", { token: state.token });
  }

  async function test() {
    if (sendingTest) return;
    sendingTest = true;
    onState();
    try {
      if (!await sync()) throw Error("inactive");
      await request("test", { token: readState().token });
    } finally {
      sendingTest = false;
      onState();
    }
  }

  if (supported) {
    navigator.serviceWorker.addEventListener("message", ({ data }) => {
      if (data?.type !== "firstcut-reminder") return;
      if (data.test === true || (typeof data.mission === "string" && noticeId.test(data.mission)))
        openMission(data.mission, data.test === true);
    });
    window.addEventListener("online", sync);
    window.addEventListener("storage", ({ key }) => { if (key === storageKey) onState(); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) sync(); });
  }

  return { status, sync, enable, disable, test,
    message: (error) => messages[error?.message] || "예약 알림을 연결하지 못했어요. 다시 시도해 주세요." };
}
