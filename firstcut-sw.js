const idPattern = /^[A-Za-z0-9_-]{1,100}$/;
const appURL = (path = "./") => new URL(path, self.registration.scope);

self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    let data;
    try { data = event.data?.json(); } catch { return; }
    const test = data?.test === true;
    if (!test && (typeof data?.mission !== "string" || !idPattern.test(data.mission) ||
        !Number.isSafeInteger(data.due) || Date.now() - data.due > 360000)) return;
    await self.registration.showNotification("첫컷", {
      body: test ? "화면 밖 알림이 연결됐어요." : "한 컷 찍고 시작할 시간이에요.",
      icon: appURL("icons/firstcut-192.png").href,
      tag: test ? "firstcut-push-test" : `firstcut-${data.mission}-${data.due}`,
      timestamp: test ? Date.now() : data.due,
      data: test ? { test: true } : { mission: data.mission },
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data;
  const test = data?.test === true;
  if (!test && (typeof data?.mission !== "string" || !idPattern.test(data.mission))) return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window" });
    const existing = windows.find(({ url }) => url.startsWith(self.registration.scope));
    if (existing) {
      try {
        await existing.focus();
        existing.postMessage({ type: "firstcut-reminder", ...data });
        return;
      } catch {
        // The page may have been closed while Android was focusing it.
      }
    }
    const target = appURL();
    target.searchParams.set(test ? "notification-test" : "notification-mission", test ? "1" : data.mission);
    await self.clients.openWindow(target.href);
  })());
});
