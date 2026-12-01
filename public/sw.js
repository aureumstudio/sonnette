// Service worker — reçoit les notifications push même onglet fermé
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { body: event.data && event.data.text() }; }

  const title = data.title || "Ça sonne !";
  const options = {
    body: data.body || "Quelqu'un a appuyé sur la sonnette",
    icon: "/icon-192.png",
    badge: "/badge-96.png",
    tag: "sonnette",          // regroupe les notifs
    renotify: true,           // mais re-sonne à chaque fois
    vibrate: [120, 60, 120, 60, 320],
    requireInteraction: true, // reste affichée sur ordinateur jusqu'au clic
    silent: false,
    timestamp: data.at || Date.now(),
    data: { url: "/admin" },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/admin";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) if (c.url.includes("/admin") && "focus" in c) return c.focus();
      return self.clients.openWindow(url);
    })
  );
});
