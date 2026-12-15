self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", event => {
  const scope = new URL(self.registration.scope);
  const url = new URL(event.request.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const requested = url.pathname.slice(scope.pathname.length).toLowerCase();
  const path = requested.replace(/^__game\//, "");
  if (requested !== "__game/game_start.swf" && !/^data\/[a-z0-9_/-]+\.swf$/.test(path)) return;
  event.respondWith((async () => {
    const client = event.clientId && await self.clients.get(event.clientId);
    if (!client || client.frameType !== "top-level") return new Response(null, { status: 404 });
    const channel = new MessageChannel();
    const file = await new Promise(resolve => {
      const timeout = setTimeout(() => {
        channel.port1.close();
        resolve(null);
      }, 30000);
      channel.port1.onmessage = message => {
        clearTimeout(timeout);
        channel.port1.close();
        resolve(message.data);
      };
      client.postMessage({ type: "local-game-read", path }, [channel.port2]);
    });
    if (!(file instanceof Blob)) {
      return new Response(file?.error ?? null, { status: file?.error ? 422 : 404 });
    }
    return new Response(file, {
      headers: {
        "Content-Type": "application/x-shockwave-flash",
        "Cache-Control": "no-store"
      }
    });
  })());
});
