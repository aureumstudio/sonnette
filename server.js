// Sonnette en ligne — serveur Node.js (Express + Socket.io + Web Push)
// Lancer : ADMIN_PASSWORD=monmotdepasse node server.js
const express = require("express");
const http = require("http");
const fs = require("fs");
const path = require("path");
const { Server } = require("socket.io");
const webpush = require("web-push");

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "admin123"; // À CHANGER
const COOLDOWN_MS = Number(process.env.COOLDOWN_MS || 3000); // anti-spam par visiteur
const CONTACT = process.env.VAPID_CONTACT || "mailto:contact@example.com";
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");

// ---------- Stockage simple (fichiers JSON) ----------
fs.mkdirSync(DATA_DIR, { recursive: true });
const VAPID_FILE = path.join(DATA_DIR, "vapid.json");
const SUBS_FILE = path.join(DATA_DIR, "subscriptions.json");

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}
function writeJSON(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

// ---------- Clés VAPID (push) ----------
let vapid;
if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
  vapid = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
} else {
  vapid = readJSON(VAPID_FILE, null);
  if (!vapid) {
    vapid = webpush.generateVAPIDKeys();
    writeJSON(VAPID_FILE, vapid);
    console.log("Clés VAPID générées dans", VAPID_FILE);
  }
}
webpush.setVapidDetails(CONTACT, vapid.publicKey, vapid.privateKey);

// Abonnements push : { endpoint: subscription }
let subscriptions = readJSON(SUBS_FILE, {});
const saveSubs = () => writeJSON(SUBS_FILE, subscriptions);

async function sendPushToAll(payload) {
  const body = JSON.stringify(payload);
  const entries = Object.entries(subscriptions);
  await Promise.all(
    entries.map(([endpoint, sub]) =>
      webpush.sendNotification(sub, body, { TTL: 60, urgency: "high" }).catch((err) => {
        if (err.statusCode === 404 || err.statusCode === 410) {
          delete subscriptions[endpoint]; // abonnement expiré
          saveSubs();
        } else {
          console.error("Push échoué :", err.statusCode || err.message);
        }
      })
    )
  );
}

// ---------- Sons aléatoires ----------
// Déposer un fichier audio dans public/sounds/ suffit : la liste est relue
// automatiquement (fs.watch + relecture de secours toutes les 5 s au plus).
const SOUNDS_DIR = path.join(__dirname, "public", "sounds");
const AUDIO_EXT = /\.(mp3|ogg|oga|m4a|aac|wav|webm|opus)$/i;
let soundList = [];
let soundListAt = 0;

function scanSounds() {
  try {
    soundList = fs.readdirSync(SOUNDS_DIR)
      .filter((f) => AUDIO_EXT.test(f) && !f.startsWith("."))
      .sort((a, b) => a.localeCompare(b, "fr"));
  } catch {
    soundList = [];
  }
  soundListAt = Date.now();
  return soundList;
}
function getSounds() {
  // relecture de secours si fs.watch n'est pas fiable (certains hébergeurs / disques réseau)
  if (Date.now() - soundListAt > 5000) scanSounds();
  return soundList;
}
scanSounds();
try {
  let t = null;
  fs.watch(SOUNDS_DIR, () => { clearTimeout(t); t = setTimeout(scanSounds, 200); });
} catch { /* dossier absent : la relecture périodique prend le relais */ }

// "klaxon-voiture.mp3" → "Klaxon voiture"
function prettySound(file) {
  const s = String(file || "").replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
}

// Tirage sans remise (« sac mélangé ») : tous les sons passent avant de se répéter,
// et jamais deux fois le même d'affilée (y compris à la jonction entre deux sacs).
let soundBag = [];
let lastSound = null;
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function pickSound() {
  const list = getSounds();
  if (!list.length) return (lastSound = null);
  if (list.length === 1) return (lastSound = list[0]);
  soundBag = soundBag.filter((f) => list.includes(f)); // fichiers supprimés entre-temps
  if (!soundBag.length) {
    soundBag = shuffle(list.slice());
    // le prochain tiré est le dernier du tableau : on évite qu'il soit égal au précédent
    const end = soundBag.length - 1;
    if (soundBag[end] === lastSound) [soundBag[0], soundBag[end]] = [soundBag[end], soundBag[0]];
  }
  return (lastSound = soundBag.pop());
}

// ---------- HTTP ----------
const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.get("/sounds.json", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(getSounds());
});
app.use(express.static(path.join(__dirname, "public")));
app.get("/admin", (_req, res) =>
  res.sendFile(path.join(__dirname, "public", "admin.html"))
);
app.get("/vapid-public-key", (_req, res) => res.json({ key: vapid.publicKey }));

// ---------- Temps réel ----------
let totalRings = 0;
const recentRings = [];
const TZ = process.env.TZ_DISPLAY || "Europe/Paris";
const lastRingByIp = new Map();

function adminCount() {
  const room = io.sockets.adapter.rooms.get("admins");
  return room ? room.size : 0;
}
function listenersCount() {
  // admins avec l'onglet ouvert + appareils abonnés au push
  return adminCount() + Object.keys(subscriptions).length;
}
function broadcastStatus() {
  io.emit("status", { adminsOnline: listenersCount() });
}

function isValidSub(s) {
  return s && typeof s.endpoint === "string" && /^https:\/\//.test(s.endpoint) &&
    s.keys && typeof s.keys.p256dh === "string" && typeof s.keys.auth === "string";
}

io.on("connection", (socket) => {
  const ip =
    (socket.handshake.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
    socket.handshake.address;

  socket.emit("status", { adminsOnline: listenersCount() });

  // Connexion admin
  socket.on("admin:login", (password, cb) => {
    if (typeof password === "string" && password === ADMIN_PASSWORD) {
      socket.join("admins");
      socket.data.isAdmin = true;
      cb && cb({ ok: true, total: totalRings });
      broadcastStatus();
    } else {
      cb && cb({ ok: false });
    }
  });

  // Abonnement / désabonnement push (admin uniquement)
  socket.on("push:subscribe", (sub, cb) => {
    if (!socket.data.isAdmin || !isValidSub(sub)) return cb && cb({ ok: false });
    subscriptions[sub.endpoint] = { endpoint: sub.endpoint, keys: sub.keys };
    saveSubs();
    broadcastStatus();
    cb && cb({ ok: true, devices: Object.keys(subscriptions).length });
  });
  socket.on("push:unsubscribe", (endpoint, cb) => {
    if (!socket.data.isAdmin) return cb && cb({ ok: false });
    delete subscriptions[endpoint];
    saveSubs();
    broadcastStatus();
    cb && cb({ ok: true });
  });
  socket.on("push:test", async (_x, cb) => {
    if (!socket.data.isAdmin) return cb && cb({ ok: false });
    await sendPushToAll({ title: "Test", body: "Les notifications fonctionnent", at: Date.now() });
    cb && cb({ ok: true });
  });

  // Un visiteur appuie sur le bouton
  socket.on("ring", (payload, cb) => {
    const now = Date.now();
    const last = lastRingByIp.get(ip) || 0;
    if (now - last < COOLDOWN_MS) {
      return cb && cb({ ok: false, wait: COOLDOWN_MS - (now - last) });
    }
    lastRingByIp.set(ip, now);
    totalRings++;

    let name = payload && typeof payload.name === "string" ? payload.name : "";
    name = name.trim().slice(0, 40);

    recentRings.push(now);
    while (recentRings.length && recentRings[0] < now - 120_000) recentRings.shift();
    const burst = recentRings.length;
    const heure = new Date(now).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: TZ });

    const sound = pickSound(); // null si le dossier est vide → l'admin joue le ding-dong
    const soundLabel = prettySound(sound);

    io.to("admins").emit("ring", { at: now, name, total: totalRings, burst, sound });
    sendPushToAll({
      title: burst > 1 ? `Ça sonne ! (×${burst})` : "Ça sonne !",
      body: burst > 1
        ? `${burst} sonneries ces 2 dernières minutes · ${heure}`
        : `${name || "Quelqu'un"} vient de sonner · ${heure}${soundLabel ? " · " + soundLabel : ""}`,
      at: now,
      burst,
    });
    cb && cb({ ok: true, adminsOnline: listenersCount() });
  });

  socket.on("disconnect", () => {
    if (socket.data.isAdmin) broadcastStatus();
  });
});

// Nettoyage mémoire de l'anti-spam
setInterval(() => {
  const limit = Date.now() - 60_000;
  for (const [ip, t] of lastRingByIp) if (t < limit) lastRingByIp.delete(ip);
}, 60_000);

server.listen(PORT, () => {
  console.log(`Sonnette en ligne sur http://localhost:${PORT}`);
  console.log(`Page admin : http://localhost:${PORT}/admin`);
  if (!process.env.ADMIN_PASSWORD)
    console.warn("⚠  Mot de passe admin par défaut (admin123) — définis ADMIN_PASSWORD !");
});
