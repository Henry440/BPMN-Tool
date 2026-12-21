"use strict";
// Prozess-Tool Frontend (reines JavaScript, kein Build-Schritt)
//
// Datenmodell:  doc = { nodes: [...], edges: [...] }
//   node = { id, parent, x, y, w, h, title, desc, color, shape, kind }
//          parent = null -> oberste Ebene, sonst id des Bausteins, dessen Unterebene es ist
//          shape  = rect | diamond | term | event_start | event_mid | event_end |
//                   task | sub | call | gw_x | gw_and | gw_or | data | store | note | lane | out
//          kind   = Untertyp (Aufgabenart bei task, Auslöser bei Ereignissen)
//   edge = { id, parent, from, to, label, sp, tp, kind, fp, ix, iy }
//          kind = seq | msg | assoc
//          fp   = Ausgang des Quell-Bausteins (id eines "out"-Elements in dessen Unterebene)
//          from = "in:<edgeId>" bedeutet: Eingang, der aus der oberen Ebene stammt
//          ix/iy = Position dieses Eingangs in der Unterebene (nur bei Kanten der oberen Ebene)

const NS = "http://www.w3.org/2000/svg";
const MAX_DEPTH = 3;
const SNAP = 10;

const SHAPES = {
  rect:        { label: "Baustein",                  w: 180, h: 90,  color: "blue",   title: "Neuer Baustein" },
  diamond:     { label: "Entscheidung (Raute)",      w: 160, h: 110, color: "blue",   title: "Entscheidung?" },
  term:        { label: "Start / Ende (abgerundet)", w: 150, h: 50,  color: "blue",   title: "Start" },
  event_start: { label: "Startereignis",             w: 50,  h: 50,  color: "green",  title: "Start",            outside: true, fixed: true },
  event_mid:   { label: "Zwischenereignis",          w: 50,  h: 50,  color: "orange", title: "Zwischenereignis", outside: true, fixed: true },
  event_end:   { label: "Endereignis",               w: 50,  h: 50,  color: "red",    title: "Ende",             outside: true, fixed: true },
  task:        { label: "Aufgabe",                   w: 160, h: 80,  color: "blue",   title: "Neue Aufgabe" },
  sub:         { label: "Unterprozess",              w: 160, h: 80,  color: "blue",   title: "Unterprozess" },
  call:        { label: "Aufruf-Aktivität",          w: 160, h: 80,  color: "blue",   title: "Aufruf" },
  gw_x:        { label: "Exklusives Gateway (XOR)",  w: 60,  h: 60,  color: "gray",   title: "Entscheidung?",    outside: true, fixed: true },
  gw_and:      { label: "Paralleles Gateway (UND)",  w: 60,  h: 60,  color: "gray",   title: "Parallel",         outside: true, fixed: true },
  gw_or:       { label: "Inklusives Gateway (ODER)", w: 60,  h: 60,  color: "gray",   title: "Inklusiv",         outside: true, fixed: true },
  data:        { label: "Datenobjekt",               w: 50,  h: 64,  color: "gray",   title: "Dokument",         outside: true },
  store:       { label: "Datenspeicher",             w: 70,  h: 64,  color: "gray",   title: "Datenbank",        outside: true },
  note:        { label: "Anmerkung",                 w: 170, h: 60,  color: "gray",   title: "Anmerkung" },
  lane:        { label: "Bahn / Pool",               w: 640, h: 200, color: "blue",   title: "Bereich" },
  out:         { label: "Ausgang (nach oben)",       w: 170, h: 50,  color: "green",  title: "Ausgang" },
  in:          { label: "Eingang",                   w: 170, h: 56,  color: "gray",   title: "Eingang",          fixed: true },
  group:       { label: "Gruppe",                    w: 200, h: 120, color: "blue",   title: "Gruppe",           fixed: true },  // nur Gesamtansicht
};

const SHAPE_GROUPS = [
  ["Grundformen", ["rect", "diamond", "term"]],
  ["Ereignisse", ["event_start", "event_mid", "event_end"]],
  ["Aufgaben", ["task", "sub", "call"]],
  ["Gateways", ["gw_x", "gw_and", "gw_or"]],
  ["Daten und Sonstiges", ["data", "store", "note", "lane"]],
  ["Ein- und Ausgang", ["out"]],
];

const KINDS = {
  task: [["none", "Standard"], ["user", "Benutzer"], ["manual", "Manuell"], ["service", "Service (automatisch)"],
         ["script", "Skript"], ["send", "Senden"], ["receive", "Empfangen"]],
  event: [["none", "Ohne Auslöser"], ["message", "Nachricht"], ["timer", "Zeit / Timer"],
          ["signal", "Signal"], ["error", "Fehler"]],
};
const kindsOf = (shape) => (shape === "task" ? "task" : shape.startsWith("event_") ? "event" : null);

// Elementauswahl: [Form, Typ, Beschriftung]
const PALETTE = [
  ["Grundformen", [["rect", "none", "Baustein"], ["diamond", "none", "Entscheidung"], ["term", "none", "Start / Ende"]]],
  ["Ereignisse", [
    ["event_start", "none", "Start"], ["event_start", "message", "Start (Nachricht)"], ["event_start", "timer", "Start (Zeit)"],
    ["event_mid", "none", "Zwischen"], ["event_mid", "message", "Zwischen (Nachricht)"], ["event_mid", "timer", "Zwischen (Zeit)"],
    ["event_end", "none", "Ende"], ["event_end", "error", "Ende (Fehler)"]]],
  ["Aufgaben", [
    ["task", "none", "Aufgabe"], ["task", "user", "Benutzer"], ["task", "manual", "Manuell"],
    ["task", "service", "Service"], ["task", "script", "Skript"], ["task", "send", "Senden"],
    ["task", "receive", "Empfangen"], ["sub", "none", "Unterprozess"], ["call", "none", "Aufruf"]]],
  ["Gateways", [["gw_x", "none", "Exklusiv (XOR)"], ["gw_and", "none", "Parallel (UND)"], ["gw_or", "none", "Inklusiv (ODER)"]]],
  ["Daten und Sonstiges", [["data", "none", "Datenobjekt"], ["store", "none", "Datenspeicher"],
                           ["note", "none", "Anmerkung"], ["lane", "none", "Bahn / Pool"]]],
];

const OPENABLE = new Set(["rect", "diamond", "term", "task", "sub", "call"]);
const OPPOSITE = { r: "l", l: "r", t: "b", b: "t" };
const HORIZ = (s) => s === "l" || s === "r";
const TEXT_IN = new Set(["rect", "task", "sub", "call", "in", "out"]);   // Beschreibung wird im Element gezeigt

const $ = (id) => document.getElementById(id);
const svg = $("canvas");
const world = $("world");
const gLanes = $("lanes");
const gNodes = $("nodes");
const gEdges = $("edges");

let doc = { nodes: [], edges: [] };
let level = null;            // aktuelle Ebene: id des Eltern-Bausteins oder null
let selected = null;         // { type: "node"|"edge"|"input", id }
let linkMode = false;
let linkFrom = null;         // id des Quell-Elements (auch "in:...")
let linkPort = null;         // gewählter Ausgang des Quell-Bausteins
let view = { x: 40, y: 40, k: 1 };
let editing = null;          // Auswahl, die im Panel bearbeitet wird
let panelSnap = null, panelPushed = false;
let lastTap = {};
let undoStack = [];
let dirty = false;
let saveTimer = null;
let resizing = null;
let overview = false;        // Gesamtansicht (alle Ebenen aufgeklappt, nur Ansicht)
let overviewData = null;
let palState = null;         // Palette wird neu gebaut, wenn sich "in einer Unterebene?" ändert
let palSuppress = false;

const isWide = () => window.innerWidth >= 800;
const EMPTY_TEXT = "Wähle ein Element oder eine Verbindung aus, um es hier zu bearbeiten.";

const uid = () => "n" + Math.random().toString(36).slice(2, 10);
const snap = (v) => Math.round(v / SNAP) * SNAP;

// ---------- Laden / Speichern ----------

function normalize() {
  doc.nodes = doc.nodes || [];
  doc.edges = doc.edges || [];
  for (const n of doc.nodes) {
    if (n.parent === undefined) n.parent = null;
    if (!SHAPES[n.shape]) n.shape = "rect";
    n.color = n.color || SHAPES[n.shape].color;
    n.desc = n.desc || "";
    n.kind = n.kind || "none";
  }
  for (const e of doc.edges) {
    if (e.parent === undefined) e.parent = null;
    e.kind = e.kind || "seq";
    e.fp = e.fp || null;
    e.label = e.label || "";
  }
  cleanup();
}

// Entfernt Verbindungen, deren Enden nicht mehr existieren, und ungültige Ausgangs-Zuordnungen
function cleanup() {
  let changed = true;
  while (changed) {
    changed = false;
    const nodeIds = new Set(doc.nodes.map((n) => n.id));
    const kept = doc.nodes.filter((n) => n.parent === null || nodeIds.has(n.parent));
    if (kept.length !== doc.nodes.length) { doc.nodes = kept; changed = true; continue; }
    const edgeById = new Map(doc.edges.map((e) => [e.id, e]));
    const ok = (id) => (id.startsWith("in:") ? edgeById.has(id.slice(3)) : nodeIds.has(id));
    const validIn = (e) => {
      if (!e.from.startsWith("in:")) return true;
      const x = edgeById.get(e.from.slice(3));
      return !!x && x.to === e.parent;        // Eingang gehört zur Unterebene seines Ziel-Bausteins
    };
    const keep = doc.edges.filter((e) => ok(e.from) && ok(e.to) && validIn(e));
    if (keep.length !== doc.edges.length) { doc.edges = keep; changed = true; }
  }
  for (const e of doc.edges) {
    if (!e.fp) continue;
    const p = doc.nodes.find((n) => n.id === e.fp);
    if (!p || p.shape !== "out" || p.parent !== e.from) e.fp = null;
  }
}

async function load() {
  try {
    const r = await fetch("/api/doc");
    doc = await r.json();
  } catch (e) {
    setStatus("Server nicht erreichbar", "bad");
    return;
  }
  normalize();
  render();
  fit();
  setStatus("gespeichert");
}

function setStatus(text, cls) {
  const s = $("status");
  s.textContent = text;
  s.title = text;
  s.className = cls || "";
}

function markDirty() {
  dirty = true;
  setStatus("nicht gespeichert", "dirty");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => save(), 500);
}

async function save(keepalive = false) {
  clearTimeout(saveTimer);
  if (!dirty) return;
  dirty = false;
  try {
    const r = await fetch("/api/doc", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(doc),
      keepalive,
    });
    if (!r.ok) throw new Error("HTTP " + r.status);
    if (!dirty) setStatus("gespeichert");
  } catch (e) {
    dirty = true;
    setStatus("Speichern fehlgeschlagen", "bad");
    saveTimer = setTimeout(() => save(), 3000);
  }
}

document.addEventListener("visibilitychange", () => { if (document.hidden) save(true); });
window.addEventListener("pagehide", () => save(true));

// ---------- Rückgängig ----------

function pushUndo(snapshot) {
  undoStack.push(snapshot || JSON.stringify(doc));
  if (undoStack.length > 50) undoStack.shift();
  updateToolbar();
}

function undo() {
  if (!undoStack.length) return;
  doc = JSON.parse(undoStack.pop());
  normalize();
  if (level && !nodeById(level)) level = null;
  selected = null;
  linkFrom = null; linkPort = null;
  closePanel();
  markDirty();
  render();
}

// ---------- Hilfsfunktionen ----------

const nodesHere = () => doc.nodes.filter((n) => n.parent === level);
const edgesHere = () => doc.edges.filter((e) => e.parent === level);
const childCount = (id) => doc.nodes.filter((n) => n.parent === id).length;
const isSel = (type, id) => !!selected && selected.type === type && selected.id === id;
const realNode = (id) => doc.nodes.find((n) => n.id === id);

function nodeById(id) {
  if (typeof id === "string" && id.startsWith("in:")) return inputNode(id.slice(3));
  return realNode(id);
}

function path() {
  const p = [];
  let cur = level;
  while (cur) {
    const n = realNode(cur);
    if (!n) break;
    p.unshift(n);
    cur = n.parent;
  }
  return p;
}
const currentDepth = () => path().length + 1;

function el(name, attrs, parent) {
  const e = document.createElementNS(NS, name);
  for (const k in attrs || {}) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

function wrap(text, maxChars, maxLines) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const w of words) {
    if (line && (line + " " + w).length > maxChars) { lines.push(line); line = w; }
    else line = line ? line + " " + w : w;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = lines[maxLines - 1].replace(/.{0,2}$/, "…");
  }
  return lines.length ? lines : [""];
}

const clip = (s, n) => { s = String(s || ""); return s.length > n ? s.slice(0, Math.max(1, n - 1)) + "…" : s; };

// ---------- Ein- und Ausgänge ----------

// Text einer Verbindung: eigene Beschriftung, sonst der Name des gewählten Ausgangs
function edgeText(e) {
  if (e.label) return e.label;
  if (e.fp) { const p = realNode(e.fp); if (p) return p.title || ""; }
  return "";
}

// Ausgänge eines Bausteins = "out"-Elemente in seiner Unterebene, von oben nach unten
function portsOf(b) {
  return doc.nodes.filter((n) => n.parent === b.id && n.shape === "out")
    .sort((p, q) => p.y - q.y || p.x - q.x);
}
function portOffset(b, count, idx) {
  if (count < 2 || b.shape === "diamond") return 0;
  const step = Math.min(26, (b.h * 0.7) / (count - 1));
  return (idx - (count - 1) / 2) * step;
}

// Eingänge = Verbindungen der oberen Ebene, die auf den aktuellen Baustein zeigen.
// Sie erscheinen in der Unterebene als verschiebbare Anschlusspunkte.
function inputNode(eid) {
  const e = doc.edges.find((x) => x.id === eid);
  if (!e) return null;
  if (e.ix === undefined || e.iy === undefined) {
    const kids = doc.nodes.filter((n) => n.parent === e.to && n.shape !== "lane");
    const sibs = doc.edges.filter((x) => x.to === e.to && x.parent === e.parent);
    const i = Math.max(0, sibs.indexOf(e));
    e.ix = snap(kids.length ? Math.min(...kids.map((n) => n.x)) - 230 : 20);
    e.iy = snap((kids.length ? Math.min(...kids.map((n) => n.y)) : 20) + i * 80);
    setTimeout(markDirty, 0);
  }
  const src = nodeById(e.from);
  const d = SHAPES.in;
  return {
    id: "in:" + e.id, parent: e.to, x: e.ix, y: e.iy, w: d.w, h: d.h,
    shape: "in", kind: "none", color: "gray",
    title: edgeText(e) || "Eingang",
    desc: "von " + clip(src && src.title ? src.title : "…", 22),
    _edge: e,
  };
}

function inputsFor(levelId) {
  if (levelId === null) return [];
  const b = realNode(levelId);
  if (!b) return [];
  return doc.edges.filter((e) => e.to === levelId && e.parent === b.parent)
    .map((e) => inputNode(e.id)).filter(Boolean);
}
const inputsHere = () => inputsFor(level);
const itemsHere = () => nodesHere().concat(inputsHere());

// ---------- Verbindungen: Seiten, Abstände, Routing ----------

function anchor(n, side, off) {
  switch (side) {
    case "r": return { x: n.x + n.w, y: n.y + n.h / 2 + off };
    case "l": return { x: n.x, y: n.y + n.h / 2 + off };
    case "t": return { x: n.x + n.w / 2 + off, y: n.y };
    default:  return { x: n.x + n.w / 2 + off, y: n.y + n.h };
  }
}

function planEdges(list, resolve) {
  const used = new Set();
  const plans = [];

  for (const e of list) {
    let a, b;
    if (resolve) { const r = resolve(e); if (!r) continue; a = r[0]; b = r[1]; }
    else { a = nodeById(e.from); b = nodeById(e.to); }
    if (!a || !b) continue;
    const dx = b.x + b.w / 2 - (a.x + a.w / 2);
    const dy = b.y + b.h / 2 - (a.y + a.h / 2);
    const horiz = Math.abs(dx) / ((a.w + b.w) / 2) >= Math.abs(dy) / ((a.h + b.h) / 2);
    const primary = horiz ? (dx >= 0 ? "r" : "l") : (dy >= 0 ? "b" : "t");
    let s1 = primary, s2 = OPPOSITE[primary];
    let fixed1 = false, o1 = 0;

    // Rauten und Gateways: ist die Hauptseite schon belegt, seitlich/unten herausgehen (Ja/Nein)
    const branching = a.shape === "diamond" || a.shape === "gw_x" || a.shape === "gw_or";
    if (!e.sp && !e.tp && !e.fp && branching && used.has(a.id + primary)) {
      if (horiz) { s1 = dy >= 0 ? "b" : "t"; s2 = dx >= 0 ? "l" : "r"; }
      else       { s1 = dx >= 0 ? "r" : "l"; s2 = dy >= 0 ? "t" : "b"; }
    }
    // Ausgang eines Bausteins: rechts austreten, auf der Höhe seines Platzes
    if (e.fp && !resolve && a.shape !== "in") {
      const ports = portsOf(a);
      const idx = ports.findIndex((p) => p.id === e.fp);
      if (idx >= 0) {
        fixed1 = true;
        o1 = portOffset(a, ports.length, idx);
        s1 = "r"; s2 = OPPOSITE[s1];
      }
    }
    if (resolve && a.shape === "out" && !e.sp) { s1 = "r"; s2 = OPPOSITE[s1]; }   // gesamt: vom Ausgang nach rechts
    if (e.sp) { s1 = e.sp; if (!e.tp) s2 = OPPOSITE[s1]; }
    if (e.tp) s2 = e.tp;
    used.add(a.id + s1);
    plans.push({ e, a, b, s1, s2, o1, o2: 0, fixed1 });
  }

  // Mehrere Linien an derselben Seite nebeneinander auffächern
  const groups = new Map();
  const add = (n, side, plan, end) => {
    const k = n.id + "|" + side;
    if (!groups.has(k)) groups.set(k, []);
    const other = end === "s" ? plan.b : plan.a;
    const key = HORIZ(side) ? other.y + other.h / 2 : other.x + other.w / 2;
    groups.get(k).push({ plan, end, key, n, side });
  };
  for (const p of plans) {
    if (!p.fixed1) add(p.a, p.s1, p, "s");
    add(p.b, p.s2, p, "t");
  }
  for (const arr of groups.values()) {
    const { n, side } = arr[0];
    if (arr.length < 2 || n.shape === "diamond") continue;
    arr.sort((x, y) => x.key - y.key);
    const sideLen = HORIZ(side) ? n.h : n.w;
    const step = Math.min(26, (sideLen * 0.7) / (arr.length - 1));
    arr.forEach((it, i) => {
      const off = (i - (arr.length - 1) / 2) * step;
      if (it.end === "s") it.plan.o1 = off; else it.plan.o2 = off;
    });
  }

  for (const p of plans) {
    p.p1 = anchor(p.a, p.s1, p.o1);
    p.p2 = anchor(p.b, p.s2, p.o2);
  }
  return plans;
}

function route(p1, s1, p2, s2) {
  let pts;
  if (HORIZ(s1) && HORIZ(s2)) {
    const mx = (p1.x + p2.x) / 2;
    pts = [p1, { x: mx, y: p1.y }, { x: mx, y: p2.y }, p2];
  } else if (!HORIZ(s1) && !HORIZ(s2)) {
    const my = (p1.y + p2.y) / 2;
    pts = [p1, { x: p1.x, y: my }, { x: p2.x, y: my }, p2];
  } else if (HORIZ(s1)) {
    pts = [p1, { x: p2.x, y: p1.y }, p2];
  } else {
    pts = [p1, { x: p1.x, y: p2.y }, p2];
  }
  return pts.filter((p, i) => i === 0 || p.x !== pts[i - 1].x || p.y !== pts[i - 1].y);
}

function labelPoint(pts, textLen) {
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const last = pts[pts.length - 1];
  const straight = pts.every((p) => p.x === pts[0].x) || pts.every((p) => p.y === pts[0].y);
  if (straight) return mid(pts[0], last);
  const len = (i) => Math.abs(pts[i + 1].x - pts[i].x) + Math.abs(pts[i + 1].y - pts[i].y);
  const horizontal = (i) => pts[i].y === pts[i + 1].y;
  const need = (i) => (horizontal(i) ? textLen * 7.5 + 16 : 40);
  let best = -1;
  for (let i = 0; i < pts.length - 1; i++) if (len(i) >= need(i)) { best = i; break; }
  if (best < 0) {
    best = 0;
    for (let i = 1; i < pts.length - 1; i++) if (len(i) > len(best)) best = i;
  }
  return mid(pts[best], pts[best + 1]);
}

// ---------- Formen zeichnen ----------

function icon(g, kind, x, y, size) {
  const ig = el("g", { transform: `translate(${x} ${y}) scale(${size / 20})` }, g);
  const I = (tag, a, extra) => el(tag, Object.assign({ class: "ico" + (extra ? " " + extra : "") }, a), ig);
  switch (kind) {
    case "message": case "receive":
      I("rect", { x: 2, y: 5, width: 16, height: 11 });
      I("polyline", { points: "2,5 10,12 18,5" });
      break;
    case "send":
      I("rect", { x: 2, y: 5, width: 16, height: 11 }, "solid");
      I("polyline", { points: "2,5 10,12 18,5" }, "knock");
      break;
    case "timer":
      I("circle", { cx: 10, cy: 10, r: 8 });
      I("polyline", { points: "10,4.5 10,10 14,12" });
      break;
    case "signal":
      I("polygon", { points: "10,3 18,17 2,17" });
      break;
    case "error":
      I("polygon", { points: "2,17 7,4 11,10 18,3 13,17 9,11" });
      break;
    case "user":
      I("circle", { cx: 10, cy: 6, r: 3.5 });
      I("path", { d: "M3 18 V15.5 C3 12.5 6 11 10 11 C14 11 17 12.5 17 15.5 V18 Z" });
      break;
    case "service": {
      I("circle", { cx: 10, cy: 10, r: 5.5 });
      I("circle", { cx: 10, cy: 10, r: 2 });
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
        I("line", { x1: 10 + 5.5 * c, y1: 10 + 5.5 * s, x2: 10 + 8.8 * c, y2: 10 + 8.8 * s, style: "stroke-width:2.6" });
      }
      break;
    }
    case "script":
      I("path", { d: "M5 3 H16 V17 H5 Z" });
      I("polyline", { points: "8,7 13,7" });
      I("polyline", { points: "8,10 13,10" });
      I("polyline", { points: "8,13 13,13" });
      break;
    case "manual":
      I("path", { d: "M4 11 V6.5 C4 5.3 6 5.3 6 6.5 V3.8 C6 2.6 8 2.6 8 3.8 V3.4 C8 2.2 10 2.2 10 3.4 V4 C10 2.8 12 2.8 12 4 V11 L13.6 9 C14.6 7.9 16.2 9 15.4 10.2 L12.8 15 C11.8 16.8 10.2 17.6 8.2 17.6 C5.8 17.6 4 15.8 4 13 Z" });
      break;
  }
}

function buildShape(g, n) {
  const { w, h } = n, s = n.shape;
  const P = (tag, a, extra) => el(tag, Object.assign({ class: "shape" + (extra ? " " + extra : "") }, a), g);
  const I = (tag, a, extra) => el(tag, Object.assign({ class: "ico" + (extra ? " " + extra : "") }, a), g);
  const cx = w / 2, cy = h / 2;
  switch (s) {
    case "diamond":
      P("polygon", { points: `${cx},0 ${w},${cy} ${cx},${h} 0,${cy}` });
      break;
    case "term":
      P("rect", { width: w, height: h, rx: h / 2 });
      break;
    case "rect":
      P("rect", { width: w, height: h, rx: 3 });
      break;
    case "task":
      P("rect", { width: w, height: h, rx: 12 });
      if (n.kind && n.kind !== "none") icon(g, n.kind, 8, 6, 18);
      break;
    case "sub":
      P("rect", { width: w, height: h, rx: 12 });
      I("rect", { x: cx - 9, y: h - 21, width: 18, height: 16 });
      I("polyline", { points: `${cx - 5},${h - 13} ${cx + 5},${h - 13}` });
      I("polyline", { points: `${cx},${h - 18} ${cx},${h - 8}` });
      break;
    case "call":
      P("rect", { width: w, height: h, rx: 12 }, "thick");
      break;
    case "event_start":
      P("circle", { cx, cy, r: w / 2 - 1 });
      if (n.kind !== "none") icon(g, n.kind, cx - w * 0.28, cy - w * 0.28, w * 0.56);
      break;
    case "event_mid":
      P("circle", { cx, cy, r: w / 2 - 1 });
      P("circle", { cx, cy, r: w / 2 - 5 }, "inner");
      if (n.kind !== "none") icon(g, n.kind, cx - w * 0.25, cy - w * 0.25, w * 0.5);
      break;
    case "event_end":
      P("circle", { cx, cy, r: w / 2 - 2 }, "thick");
      if (n.kind !== "none") icon(g, n.kind, cx - w * 0.25, cy - w * 0.25, w * 0.5);
      break;
    case "gw_x": case "gw_and": case "gw_or":
      P("polygon", { points: `${cx},0 ${w},${cy} ${cx},${h} 0,${cy}` });
      if (s === "gw_x") {
        I("line", { x1: w * .36, y1: h * .36, x2: w * .64, y2: h * .64 }, "heavy");
        I("line", { x1: w * .64, y1: h * .36, x2: w * .36, y2: h * .64 }, "heavy");
      } else if (s === "gw_and") {
        I("line", { x1: cx, y1: h * .27, x2: cx, y2: h * .73 }, "heavy");
        I("line", { x1: w * .27, y1: cy, x2: w * .73, y2: cy }, "heavy");
      } else {
        I("circle", { cx, cy, r: h * .2 }, "heavy");
      }
      break;
    case "data":
      P("path", { d: `M0 0 H${w - 12} L${w} 12 V${h} H0 Z` });
      I("polyline", { points: `${w - 12},0 ${w - 12},12 ${w},12` });
      break;
    case "store":
      P("path", { d: `M0 9 A${cx} 9 0 0 1 ${w} 9 V${h - 9} A${cx} 9 0 0 1 0 ${h - 9} Z` });
      I("path", { d: `M0 9 A${cx} 9 0 0 0 ${w} 9` });
      break;
    case "note":
      P("path", { d: `M14 0 H0 V${h} H14` });
      break;
    case "group":
      P("rect", { width: w, height: h, rx: 14 }, "groupbox");
      break;
    case "lane":
      P("rect", { width: w, height: h }, "lanebody");
      P("rect", { width: 36, height: h }, "lanehead");
      break;
    case "out":
      P("polygon", { points: `0,0 ${w - 18},0 ${w},${cy} ${w - 18},${h} 0,${h}` });
      break;
    case "in":
      P("polygon", { points: `0,0 ${w - 18},0 ${w},${cy} ${w - 18},${h} 0,${h} 16,${cy}` });
      break;
  }
}

function drawLabel(g, n) {
  const sh = SHAPES[n.shape];
  const T = (x, y, text, cls) => { const t = el("text", { x, y, class: cls || "" }, g); t.textContent = text; return t; };

  if (n.shape === "group") {
    T(16, 20, clip(n.title, Math.max(6, Math.floor((n.w - 110) / 8))), "grouptitle");
    T(n.w - 14, 20, "Ebene " + (n.depth || 1), "sub grouplevel");
    return;
  }
  if (n.shape === "lane") {
    const t = el("text", { class: "lanetitle", transform: `translate(18 ${n.h / 2}) rotate(-90)` }, g);
    t.textContent = clip(n.title, Math.max(4, Math.floor((n.h - 20) / 8)));
    return;
  }
  if (n.shape === "note") {
    wrap(n.title, Math.max(8, Math.floor((n.w - 28) / 7.2)), 6).forEach((ln, i) => T(20, 18 + i * 17, ln, "notetext"));
    return;
  }
  if (sh.outside) {
    if (!n.title) return;
    wrap(n.title, 18, 3).forEach((ln, i) => T(n.w / 2, n.h + 14 + i * 16, ln, "outlabel"));
    return;
  }
  const inset = n.shape === "diamond" ? n.w * 0.55 : (n.shape === "in" || n.shape === "out") ? n.w - 56 : n.w - 24;
  const lines = wrap(n.title, Math.max(6, Math.floor(inset / 8)), 4);
  const hasDesc = !!n.desc && TEXT_IN.has(n.shape);
  const lh = 18;
  const total = lines.length * lh + (hasDesc ? 16 : 0);
  let y = (n.h - total) / 2 + lh / 2;
  if (n.shape === "sub") y -= 7;
  if (n.shape === "task" && n.kind !== "none") y += 3;
  const x = n.shape === "in" ? n.w / 2 + 6 : n.shape === "out" ? n.w / 2 - 6 : n.w / 2;
  for (const ln of lines) { T(x, y, ln); y += lh; }
  if (hasDesc) T(x, y - 2, clip(n.desc, 30), "sub");
}

function render() {
  if (overview) { renderOverview(); return; }
  syncPalette();
  if (selected) {
    const ok = selected.type === "node" ? !!realNode(selected.id)
      : selected.type === "edge" ? doc.edges.some((e) => e.id === selected.id)
      : doc.edges.some((e) => e.id === selected.id);
    if (!ok) selected = null;
  }
  applyView();
  gLanes.replaceChildren();
  gNodes.replaceChildren();
  redrawEdges();
  const items = itemsHere();
  items.filter((n) => n.shape === "lane").forEach(drawNode);
  items.filter((n) => n.shape !== "lane").forEach(drawNode);
  renderBreadcrumb();
  $("levelbadge").textContent = `Ebene ${currentDepth()} von ${MAX_DEPTH}`;

  let hint = "";
  if (linkMode) {
    if (!linkFrom) hint = "Start antippen: Baustein, Eingang oder Ausgangspfeil";
    else if (linkPort) hint = `Ziel antippen · Ausgang „${(realNode(linkPort) || {}).title || ""}“`;
    else hint = "Ziel antippen";
  } else if (!items.length) {
    hint = "Leer. Oben ein Element hinzufügen.";
  } else if (level && !nodesHere().length) {
    hint = "Die Eingänge von oben liegen links. Elemente hinzufügen und mit „Verbinden“ anschließen.";
  }
  $("hint").textContent = hint;
  updateToolbar();
}

function applyView() {
  world.setAttribute("transform", `translate(${view.x} ${view.y}) scale(${view.k})`);
}

function redrawEdges() {
  gEdges.replaceChildren();
  const list = edgesHere();
  planEdges(list).forEach(drawEdge);
  drawDangling(list);
}

function updateToolbar() {
  const selNode = selected && selected.type === "node" ? realNode(selected.id) : null;
  const editable = !overview && selected && selected.type !== "input";
  $("btn-up").disabled = overview || level === null;
  $("btn-undo").disabled = overview || undoStack.length === 0;
  $("btn-link").disabled = overview;
  $("btn-open").disabled = overview || !(selNode && OPENABLE.has(selNode.shape));
  $("btn-edit").disabled = !editable;
  $("btn-del").disabled = !editable;
  $("btn-link").classList.toggle("active", linkMode && !overview);
  $("btn-all").classList.toggle("active", overview);
  $("btn-all").textContent = overview ? "✕ Gesamtansicht beenden" : "⤢ Alles aufklappen";
  document.body.classList.toggle("ov", overview);
  world.classList.toggle("overview", overview);
}

function select(sel) {
  selected = sel;
  document.querySelectorAll(".node").forEach((g) => {
    const id = g.dataset.id;
    const on = !!sel && (sel.type === "input" ? id === "in:" + sel.id : sel.type === "node" && id === sel.id);
    g.classList.toggle("selected", on);
  });
  document.querySelectorAll(".edge").forEach((g) => g.classList.toggle("selected", isSel("edge", g.dataset.id)));
  updateToolbar();
  // Breit: die rechte Leiste zeigt immer die Auswahl. Handy: nur, wenn das Blatt schon offen ist.
  if (isWide() || editing) {
    if (sel && sel.type !== "input") openPanel(sel, false);
    else closePanel(sel && sel.type === "input"
      ? "Eingang aus der oberen Ebene. Name und Quelle bearbeitest du an der Verbindung dort." : undefined);
  }
}

function drawNode(n) {
  const key = n._edge ? { type: "input", id: n._edge.id } : { type: "node", id: n.id };
  const cls = `node ${n.color} ${n.shape}`
    + (isSel(key.type, key.id) ? " selected" : "")
    + (linkFrom === n.id ? " linksrc" : "");
  const g = el("g", { class: cls, transform: `translate(${n.x} ${n.y})` }, n.shape === "lane" ? gLanes : gNodes);
  g.dataset.id = n.id;
  if (n.shape !== "lane") el("rect", { class: "hitbox", width: n.w, height: n.h, fill: "transparent" }, g);
  buildShape(g, n);
  drawLabel(g, n);
  if (n.desc && !TEXT_IN.has(n.shape)) el("title", {}, g).textContent = n.desc;

  const cnt = OPENABLE.has(n.shape) ? childCount(n.id) : 0;
  if (cnt > 0) {
    const bx = n.shape === "diamond" ? n.w * 0.18 : 4;      // links oben, damit Ausgangspfeile frei bleiben
    const by = n.shape === "diamond" ? n.h * 0.2 : 4;
    const b = el("g", { class: "badge" }, g);
    el("circle", { cx: bx, cy: by, r: 10 }, b);
    el("text", { x: bx, y: by }, b).textContent = String(cnt);
  }

  if (!SHAPES[n.shape].fixed) {
    const h = el("rect", { class: "handle", x: n.w - 7, y: n.h - 7, width: 14, height: 14, rx: 3 }, g);
    h.addEventListener("pointerdown", (ev) => {
      ev.stopPropagation();
      svg.setPointerCapture(ev.pointerId);
      resizing = { n, sx: ev.clientX, sy: ev.clientY, w0: n.w, h0: n.h, undo: JSON.stringify(doc), changed: false };
    });
  }
  attachNode(g, n, key);
}

function drawEdge(pl) {
  const { e, p1, p2, s1, s2 } = pl;
  const pts = route(p1, s1, p2, s2);
  const d = "M " + pts.map((p) => `${p.x} ${p.y}`).join(" L ");
  const kind = e.kind || "seq";
  const g = el("g", { class: `edge ${kind}` + (isSel("edge", e.id) ? " selected" : "") }, gEdges);
  g.dataset.id = e.id;
  const line = el("path", { class: "line", d }, g);
  if (kind === "seq") line.setAttribute("marker-end", "url(#arrow)");
  if (kind === "msg") { line.setAttribute("marker-end", "url(#arrow-open)"); line.setAttribute("marker-start", "url(#dot-open)"); }
  const hit = overview ? null : el("path", { class: "hit", d }, g);
  const text = edgeText(e);
  if (text) {
    const lp = labelPoint(pts, text.length);
    el("text", { x: lp.x, y: lp.y, "text-anchor": "middle", "dominant-baseline": "central" }, g).textContent = text;
  }
  if (!hit) return;
  hit.addEventListener("pointerdown", (ev) => {
    ev.stopPropagation();
    select({ type: "edge", id: e.id });
    const now = Date.now();
    if (lastTap.id === e.id && now - lastTap.t < 350) { lastTap = {}; openPanel({ type: "edge", id: e.id }); }
    else lastTap = { id: e.id, t: now };
  });
  hit.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    select({ type: "edge", id: e.id });
    openPanel({ type: "edge", id: e.id });
  });
}

// Ausgänge, die noch nirgends hinführen: gestrichelter Pfeil am Baustein
function drawDangling(list) {
  for (const b of nodesHere()) {
    const ports = portsOf(b);
    ports.forEach((p, i) => {
      if (list.some((e) => e.from === b.id && e.fp === p.id)) return;
      const p1 = anchor(b, "r", portOffset(b, ports.length, i));
      const len = Math.min(170, Math.max(70, (p.title || "").length * 7 + 22));
      const d = `M ${p1.x} ${p1.y} L ${p1.x + len} ${p1.y}`;
      const g = el("g", { class: "edge dangling" }, gEdges);
      el("path", { class: "line", d, "marker-end": "url(#arrow-accent)" }, g);
      el("text", { x: p1.x + 8, y: p1.y - 9, "text-anchor": "start" }, g).textContent = p.title || "Ausgang";
      const hit = el("path", { class: "hit", d }, g);
      hit.addEventListener("pointerdown", (ev) => {
        ev.stopPropagation();
        if (linkMode) { linkFrom = b.id; linkPort = p.id; render(); }
        else select({ type: "node", id: b.id });
      });
    });
  }
}

function renderBreadcrumb() {
  const bc = $("breadcrumb");
  bc.replaceChildren();
  const mk = (txt, id) => {
    const s = document.createElement("span");
    s.textContent = txt;
    s.onclick = () => { if (id !== level) goTo(id); };
    bc.appendChild(s);
  };
  mk("Gesamtprozess", null);
  for (const n of path()) mk(n.title || "Ohne Titel", n.id);
}

// ---------- Koordinaten ----------

function toWorld(cx, cy) {
  const r = svg.getBoundingClientRect();
  return { x: (cx - r.left - view.x) / view.k, y: (cy - r.top - view.y) / view.k };
}

function zoomAt(cx, cy, k) {
  k = Math.min(3, Math.max(0.05, k));
  const r = svg.getBoundingClientRect();
  const wx = (cx - r.left - view.x) / view.k;
  const wy = (cy - r.top - view.y) / view.k;
  view.k = k;
  view.x = cx - r.left - wx * k;
  view.y = cy - r.top - wy * k;
  applyView();
}

// ---------- Interaktion: Elemente ----------

function moveGroup(id, x, y) {
  const g = document.querySelector(`.node[data-id="${id}"]`);
  if (g) g.setAttribute("transform", `translate(${x} ${y})`);
}

// Beim Verschieben einer Bahn nehmen die Elemente darin mit
function collectCarry(lane) {
  const inside = (o) => {
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    return cx > lane.x && cx < lane.x + lane.w && cy > lane.y && cy < lane.y + lane.h;
  };
  const out = [];
  for (const m of nodesHere()) {
    if (m !== lane && m.shape !== "lane" && inside(m)) out.push({ id: m.id, x0: m.x, y0: m.y, set: (x, y) => { m.x = x; m.y = y; } });
  }
  for (const gh of inputsHere()) {
    if (inside(gh)) out.push({ id: gh.id, x0: gh.x, y0: gh.y, set: (x, y) => { gh._edge.ix = x; gh._edge.iy = y; } });
  }
  return out;
}

function attachNode(g, n, key) {
  let drag = null;

  g.addEventListener("pointerdown", (ev) => {
    ev.stopPropagation();
    if (ev.button > 0) return;
    g.setPointerCapture(ev.pointerId);
    const w = toWorld(ev.clientX, ev.clientY);
    drag = {
      sx: ev.clientX, sy: ev.clientY, dx: w.x - n.x, dy: w.y - n.y, lx: n.x, ly: n.y,
      moved: false, long: false, undo: JSON.stringify(doc), timer: null,
      carry: n.shape === "lane" ? collectCarry(n) : null,
    };
    if (!linkMode) select(key);
    if (ev.pointerType !== "mouse" && key.type === "node") {
      drag.timer = setTimeout(() => {
        if (drag && !drag.moved) { drag.long = true; openPanel(key); }
      }, 600);
    }
  });

  g.addEventListener("pointermove", (ev) => {
    if (!drag || linkMode) return;
    if (!drag.moved && Math.hypot(ev.clientX - drag.sx, ev.clientY - drag.sy) < 5) return;
    if (!drag.moved) { drag.moved = true; clearTimeout(drag.timer); }
    const w = toWorld(ev.clientX, ev.clientY);
    const nx = snap(w.x - drag.dx), ny = snap(w.y - drag.dy);
    if (nx === n.x && ny === n.y) return;
    n.x = nx; n.y = ny;
    if (n._edge) { n._edge.ix = nx; n._edge.iy = ny; }
    g.setAttribute("transform", `translate(${n.x} ${n.y})`);
    if (drag.carry) {
      for (const c of drag.carry) {
        const x = c.x0 + (n.x - drag.lx), y = c.y0 + (n.y - drag.ly);
        c.set(x, y);
        moveGroup(c.id, x, y);
      }
    }
    redrawEdges();
  });

  g.addEventListener("pointerup", () => {
    if (!drag) return;
    clearTimeout(drag.timer);
    const d = drag;
    drag = null;
    if (d.moved) { pushUndo(d.undo); markDirty(); return; }
    if (d.long) return;
    if (linkMode) { linkTap(n); return; }
    const now = Date.now();
    if (lastTap.id === n.id && now - lastTap.t < 350) { lastTap = {}; openNode(n.id); return; }
    lastTap = { id: n.id, t: now };
  });

  g.addEventListener("pointercancel", () => {
    if (drag) clearTimeout(drag.timer);
    drag = null;
  });

  g.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    if (key.type !== "node") return;
    select(key);
    openPanel(key);
  });
}

function linkTap(n) {
  if (n.shape === "lane") return;
  if (!linkFrom) {
    if (n.shape === "out") {
      $("hint").textContent = "Ausgänge werden in der oberen Ebene am Baustein weiterverbunden.";
      return;
    }
    linkFrom = n.id; linkPort = null; render();
    return;
  }
  if (n.shape === "in") return;                       // ein Eingang kann kein Ziel sein
  const src = nodeById(linkFrom);
  const exists = doc.edges.some((e) => e.parent === level && e.from === linkFrom && e.to === n.id
    && (e.fp || null) === (linkPort || null));
  if (src && linkFrom !== n.id && !exists) {
    pushUndo();
    const out = edgesHere().filter((e) => e.from === src.id).length;
    const yesno = (src.shape === "diamond" || src.shape === "gw_x") && !linkPort;
    const label = yesno ? (out === 0 ? "Ja" : out === 1 ? "Nein" : "") : "";
    const assocShapes = ["note", "data", "store"];
    const kind = assocShapes.includes(src.shape) || assocShapes.includes(n.shape) ? "assoc" : "seq";
    doc.edges.push({ id: uid(), parent: level, from: src.id, to: n.id, label, sp: null, tp: null, kind, fp: linkPort || null });
    markDirty();
  }
  linkFrom = null; linkPort = null;
  render();
}

// ---------- Interaktion: Hintergrund (Verschieben, Zoomen) ----------

const pointers = new Map();
let pan = null;
let pinch = null;

svg.addEventListener("pointerdown", (ev) => {
  if (ev.button > 0) return;
  svg.setPointerCapture(ev.pointerId);
  pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: view.k };
    pan = null;
  } else {
    pan = { ox: ev.clientX - view.x, oy: ev.clientY - view.y, sx: ev.clientX, sy: ev.clientY, moved: false };
  }
});

svg.addEventListener("pointermove", (ev) => {
  if (resizing) {
    const r = resizing, n = r.n;
    const minW = n.shape === "lane" ? 200 : n.shape === "term" ? 80 : 60;
    const minH = n.shape === "lane" ? 100 : n.shape === "term" ? 36 : 40;
    const w = Math.max(minW, snap(r.w0 + (ev.clientX - r.sx) / view.k));
    const h = Math.max(minH, snap(r.h0 + (ev.clientY - r.sy) / view.k));
    if (w !== n.w || h !== n.h) { n.w = w; n.h = h; r.changed = true; render(); }
    return;
  }
  if (!pointers.has(ev.pointerId)) return;
  pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (pinch && pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, pinch.k * d / pinch.d);
    return;
  }
  if (pan) {
    if (Math.abs(ev.clientX - pan.sx) + Math.abs(ev.clientY - pan.sy) > 4) pan.moved = true;
    view.x = ev.clientX - pan.ox;
    view.y = ev.clientY - pan.oy;
    applyView();
  }
});

function endPointer(ev) {
  if (resizing) {
    if (resizing.changed) { pushUndo(resizing.undo); markDirty(); }
    resizing = null;
    return;
  }
  const had = pointers.delete(ev.pointerId);
  if (pointers.size < 2) pinch = null;
  if (ev.type === "pointerup" && had && pan && !pan.moved) {
    if (overview) {
      const t = document.elementFromPoint(ev.clientX, ev.clientY);
      const g = t && t.closest ? t.closest(".node") : null;
      if (g) jumpTo(g.dataset.id);
    } else {
      select(null);
      if (linkFrom) { linkFrom = null; linkPort = null; render(); }
    }
  }
  if (pointers.size === 0) pan = null;
}
svg.addEventListener("pointerup", endPointer);
svg.addEventListener("pointercancel", endPointer);

svg.addEventListener("wheel", (ev) => {
  ev.preventDefault();
  zoomAt(ev.clientX, ev.clientY, view.k * (ev.deltaY < 0 ? 1.1 : 0.9));
}, { passive: false });

// ---------- Navigation zwischen Ebenen ----------

function goTo(id) {
  level = id;
  selected = null;
  linkFrom = null; linkPort = null;
  closePanel();
  render();
  fit();
}

function openNode(id) {
  const n = realNode(id);
  if (!n || !OPENABLE.has(n.shape)) return;
  if (currentDepth() >= MAX_DEPTH) {
    alert(`Mehr als ${MAX_DEPTH} Ebenen sind nicht vorgesehen.`);
    return;
  }
  goTo(id);
}

function fit() {
  const r = svg.getBoundingClientRect();
  if (overview && overviewData) {
    const k = Math.min(1.3, Math.max(0.05,
      Math.min((r.width - 60) / overviewData.w, (r.height - 90) / overviewData.h)));
    view.k = k;
    view.x = (r.width - overviewData.w * k) / 2;
    view.y = (r.height - overviewData.h * k) / 2 + 14;
    applyView();
    return;
  }
  const list = itemsHere();
  if (!list.length || !r.width) {
    view = { x: 40, y: 50, k: 1 };
    applyView();
    return;
  }
  // Ausgangspfeile reichen rechts über die Bausteine hinaus
  const extra = (n) => (OPENABLE.has(n.shape) && portsOf(n).length ? 190 : 0);
  const minX = Math.min(...list.map((n) => n.x)), maxX = Math.max(...list.map((n) => n.x + n.w + extra(n)));
  const minY = Math.min(...list.map((n) => n.y)), maxY = Math.max(...list.map((n) => n.y + n.h + (SHAPES[n.shape].outside ? 50 : 0)));
  const k = Math.min(1.3, Math.max(0.2,
    Math.min((r.width - 80) / (maxX - minX), (r.height - 100) / (maxY - minY))));
  view.k = k;
  view.x = (r.width - (maxX - minX) * k) / 2 - minX * k;
  view.y = (r.height - (maxY - minY) * k) / 2 - minY * k + 12;
  applyView();
}

// ---------- Elemente anlegen ----------

function addNode(shape, kind = "none", at) {
  if (overview) return;
  pushUndo();
  const d = SHAPES[shape];
  const r = svg.getBoundingClientRect();
  const c = at || toWorld(r.left + r.width / 2, r.top + r.height * (isWide() ? 0.5 : 0.3));
  let x = snap(c.x - d.w / 2), y = snap(c.y - d.h / 2);
  const taken = itemsHere();
  while (taken.some((o) => o.x === x && o.y === y)) { x += 20; y += 20; }
  const n = {
    id: uid(), parent: level, x, y, w: d.w, h: d.h,
    title: d.title, desc: "", color: d.color, shape, kind,
  };
  doc.nodes.push(n);
  selected = { type: "node", id: n.id };
  markDirty();
  render();
  openPanel(selected);
}

$("btn-all").onclick = () => setOverview(!overview);
$("btn-link").onclick = () => { linkMode = !linkMode; linkFrom = null; linkPort = null; render(); };
$("btn-edit").onclick = () => { if (selected && selected.type !== "input") openPanel(selected); };
$("btn-open").onclick = () => { if (selected && selected.type === "node") openNode(selected.id); };
$("btn-fit").onclick = fit;
$("btn-undo").onclick = undo;
$("btn-up").onclick = () => { if (level) goTo((realNode(level) || {}).parent || null); };

$("btn-del").onclick = () => {
  if (!selected || selected.type === "input") return;
  if (selected.type === "edge") {
    pushUndo();
    doc.edges = doc.edges.filter((e) => e.id !== selected.id);
  } else {
    const ids = new Set([selected.id]);
    let grew = true;
    while (grew) {                       // alle Unterbausteine mitlöschen
      grew = false;
      for (const n of doc.nodes) {
        if (n.parent && ids.has(n.parent) && !ids.has(n.id)) { ids.add(n.id); grew = true; }
      }
    }
    const sub = ids.size - 1;
    if (sub > 0 && !confirm(`Der Baustein enthält ${sub} Unterbausteine. Alles löschen?`)) return;
    pushUndo();
    doc.nodes = doc.nodes.filter((n) => !ids.has(n.id));
    doc.edges = doc.edges.filter((e) => !ids.has(e.from) && !ids.has(e.to) && !ids.has(e.parent));
  }
  cleanup();
  selected = null;
  closePanel();
  markDirty();
  render();
};

// ---------- Elementspalte (links, immer sichtbar) ----------

function previewSvg(shape, kind) {
  const d = SHAPES[shape];
  const s = document.createElementNS(NS, "svg");
  const pad = 6;
  s.setAttribute("viewBox", `${-pad} ${-pad} ${d.w + 2 * pad} ${d.h + 2 * pad}`);
  s.setAttribute("class", "pal-prev");
  const g = el("g", { class: `node ${d.color} ${shape}` }, s);
  buildShape(g, { shape, kind, w: d.w, h: d.h, color: d.color, title: "", desc: "" });
  return s;
}

// Mit der Maus lässt sich ein Element auf die Zeichenfläche ziehen; ein Klick legt es in der Mitte ab.
function palItem(shape, kind, label) {
  const b = document.createElement("button");
  b.className = "pal-item";
  b.title = label;
  b.appendChild(previewSvg(shape, kind));
  const t = document.createElement("span");
  t.textContent = label;
  b.appendChild(t);

  b.addEventListener("pointerdown", (ev) => {
    if (ev.pointerType !== "mouse" || ev.button !== 0 || overview) return;
    const start = { x: ev.clientX, y: ev.clientY };
    let ghost = null, moved = false;
    const move = (e) => {
      if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) return;
      moved = true;
      if (!ghost) {
        ghost = document.createElement("div");
        ghost.className = "pal-ghost";
        ghost.appendChild(previewSvg(shape, kind));
        document.body.appendChild(ghost);
      }
      ghost.style.left = e.clientX + "px";
      ghost.style.top = e.clientY + "px";
    };
    const up = (e) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (ghost) ghost.remove();
      if (!moved) return;
      palSuppress = true;
      setTimeout(() => { palSuppress = false; }, 0);
      const r = svg.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
        addNode(shape, kind, toWorld(e.clientX, e.clientY));
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });
  b.onclick = () => { if (!palSuppress) addNode(shape, kind); };
  return b;
}

function buildPalette() {
  const body = $("pal-body");
  body.replaceChildren();
  const groups = PALETTE.slice();
  if (level !== null) groups.push(["Ausgang dieser Ebene", [["out", "none", "Ausgang"]]]);
  for (const [group, items] of groups) {
    const sec = document.createElement("div");
    sec.className = "pal-group";
    const h = document.createElement("h4");
    h.textContent = group;
    const grid = document.createElement("div");
    grid.className = "pal-grid";
    for (const [shape, kind, label] of items) grid.appendChild(palItem(shape, kind, label));
    sec.append(h, grid);
    body.appendChild(sec);
  }
}

function syncPalette() {
  const inSub = level !== null;
  if (inSub !== palState) { palState = inSub; buildPalette(); }
}

// Auf dem Handy soll ein offenes Bearbeiten-Blatt nicht über dem Menü liegen
function closeSheets() {
  if (!isWide()) closePanel();
}

// ---------- Eigenschaften-Panel (Änderungen gelten sofort) ----------

function buildShapeSelect() {
  const sel = $("f-shape");
  for (const [group, list] of SHAPE_GROUPS) {
    const og = document.createElement("optgroup");
    og.label = group;
    for (const s of list) {
      const o = document.createElement("option");
      o.value = s;
      o.textContent = SHAPES[s].label;
      og.appendChild(o);
    }
    sel.appendChild(og);
  }
}
buildShapeSelect();

function fillKindSelect(n) {
  const k = kindsOf(n.shape);
  $("grp-kind").hidden = !k;
  const sel = $("f-kind");
  sel.replaceChildren();
  if (!k) return;
  for (const [v, t] of KINDS[k]) {
    const o = document.createElement("option");
    o.value = v; o.textContent = t;
    sel.appendChild(o);
  }
  sel.value = n.kind || "none";
}

function openPanel(sel, focus = true) {
  const isNode = sel.type === "node";
  const obj = isNode ? realNode(sel.id) : doc.edges.find((e) => e.id === sel.id);
  if (!obj) return;
  if (!editing || editing.id !== sel.id || editing.type !== sel.type) {
    panelSnap = JSON.stringify(doc);
    panelPushed = false;
  }
  editing = sel;
  $("menu").classList.add("hidden");
  $("p-head").textContent = isNode ? "Baustein" : "Verbindung";
  $("l-title").textContent = isNode ? "Titel" : "Beschriftung";
  $("grp-node").hidden = !isNode;
  $("grp-edge").hidden = isNode;
  if (isNode) {
    $("f-title").value = obj.title;
    $("f-title").placeholder = "";
    $("f-desc").value = obj.desc || "";
    $("f-shape").value = obj.shape;
    $("f-color").value = obj.color;
    fillKindSelect(obj);
  } else {
    $("f-title").value = obj.label || "";
    const port = obj.fp ? realNode(obj.fp) : null;
    $("f-title").placeholder = port ? port.title : "";
    $("f-ekind").value = obj.kind || "seq";
    $("f-sp").value = obj.sp || "";
    $("f-tp").value = obj.tp || "";
  }
  $("panel").classList.remove("empty");
  revealBehindPanel(sel);
  if (focus) setTimeout(() => { $("f-title").focus(); $("f-title").select(); }, 0);
}

// Das bearbeitete Element soll nicht hinter dem Fenster liegen: Ansicht bei Bedarf verschieben
function revealBehindPanel(sel) {
  if (sel.type !== "node" || isWide()) return;   // breit: Leiste liegt neben der Fläche
  const n = realNode(sel.id);
  if (!n) return;
  const wide = false;
  const pr = $("panel").getBoundingClientRect();
  const cr = svg.getBoundingClientRect();
  const right = wide ? Math.min(cr.right, pr.left) : cr.right;     // Seitenleiste: rechter Rand
  const bottom = wide ? cr.bottom : Math.min(cr.bottom, pr.top);   // Handy: unteres Blatt
  const x1 = cr.left + view.x + n.x * view.k, x2 = x1 + n.w * view.k;
  const y1 = cr.top + view.y + n.y * view.k, y2 = y1 + n.h * view.k;
  const pad = 24;
  let dx = 0, dy = 0;
  if (x2 > right - pad) dx = right - pad - x2;
  if (x1 + dx < cr.left + pad) dx = cr.left + pad - x1;
  if (y2 > bottom - pad) dy = bottom - pad - y2;
  if (y1 + dy < cr.top + pad) dy = cr.top + pad - y1;
  if (dx || dy) { view.x += dx; view.y += dy; applyView(); }
}

function closePanel(message) {
  $("panel").classList.add("empty");
  $("p-empty").textContent = message || EMPTY_TEXT;
  editing = null;
}

function changeShape(n, shape) {
  const old = SHAPES[n.shape], nw = SHAPES[shape];
  if (n.w === old.w && n.h === old.h) { n.w = nw.w; n.h = nw.h; }
  if (n.color === old.color) n.color = nw.color;
  n.shape = shape;
  n.kind = "none";
  $("f-color").value = n.color;
  fillKindSelect(n);
}

function onPanelChange() {
  if (!editing) return;
  const isNode = editing.type === "node";
  const obj = isNode ? realNode(editing.id) : doc.edges.find((e) => e.id === editing.id);
  if (!obj) return;
  if (!panelPushed) { pushUndo(panelSnap); panelPushed = true; }
  if (isNode) {
    obj.title = $("f-title").value;
    obj.desc = $("f-desc").value;
    obj.color = $("f-color").value;
    const shape = $("f-shape").value;
    if (shape !== obj.shape) {
      changeShape(obj, shape);
      cleanup();                                  // z. B. Ausgang -> anderes Element
    } else if (!$("grp-kind").hidden) {
      obj.kind = $("f-kind").value || "none";
    }
  } else {
    obj.label = $("f-title").value.trim();
    obj.kind = $("f-ekind").value || "seq";
    obj.sp = $("f-sp").value || null;
    obj.tp = $("f-tp").value || null;
  }
  markDirty();
  render();
}

["f-title", "f-desc"].forEach((id) => $(id).addEventListener("input", onPanelChange));
["f-shape", "f-kind", "f-color", "f-ekind", "f-sp", "f-tp"].forEach((id) => $(id).addEventListener("change", onPanelChange));
$("f-done").onclick = closePanel;
$("f-title").addEventListener("keydown", (ev) => {
  if (ev.key === "Enter") { if (isWide()) $("f-title").blur(); else closePanel(); }
});

$("f-rev").onclick = () => {
  if (!editing || editing.type !== "edge") return;
  const e = doc.edges.find((x) => x.id === editing.id);
  if (!e) return;
  if (e.from.startsWith("in:")) { alert("Eingänge von oben lassen sich nicht umkehren."); return; }
  if (!panelPushed) { pushUndo(panelSnap); panelPushed = true; }
  [e.from, e.to] = [e.to, e.from];
  [e.sp, e.tp] = [e.tp, e.sp];
  e.fp = null;
  cleanup();
  $("f-sp").value = e.sp || "";
  $("f-tp").value = e.tp || "";
  markDirty();
  render();
};

window.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") {
    if (overview) setOverview(false);
    else if (!$("menu").classList.contains("hidden")) $("menu").classList.add("hidden");
    else if (!$("panel").classList.contains("empty") && !isWide()) closePanel();
    else { linkMode = false; linkFrom = null; linkPort = null; render(); }
    return;
  }
  if (ev.target.matches("input,textarea,select")) return;
  if (overview) return;
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z") { ev.preventDefault(); undo(); return; }
  if (ev.key === "Delete" || ev.key === "Backspace") $("btn-del").click();
  if (ev.key.toLowerCase() === "e" && selected && selected.type !== "input") openPanel(selected);
});

// ---------- Versionen und Daten ----------

async function autoBackup(label) {
  await save();
  if (!doc.nodes.length) return;
  await fetch("/api/versions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ label }),
  });
}

async function loadVersions() {
  const ul = $("v-list");
  ul.replaceChildren();
  let list = [];
  try { list = await (await fetch("/api/versions")).json(); } catch (e) { return; }
  if (!list.length) {
    const li = document.createElement("li");
    li.textContent = "Noch keine Versionen gesichert.";
    ul.appendChild(li);
  }
  for (const v of list) {
    const li = document.createElement("li");
    const info = document.createElement("div");
    info.textContent = v.label;
    const small = document.createElement("small");
    small.textContent = new Date(v.created).toLocaleString("de-DE");
    info.appendChild(small);

    const btns = document.createElement("div");
    btns.className = "btns";
    const loadBtn = document.createElement("button");
    loadBtn.textContent = "Laden";
    loadBtn.onclick = async () => {
      if (!confirm("Diese Version laden? Der aktuelle Stand wird vorher automatisch gesichert.")) return;
      await save();
      const res = await fetch(`/api/versions/${v.id}/restore`, { method: "POST" });
      doc = await res.json();
      normalize();
      level = null; selected = null; undoStack = [];
      render(); fit(); loadVersions();
    };
    const del = document.createElement("button");
    del.textContent = "✕";
    del.onclick = async () => {
      if (!confirm("Version löschen?")) return;
      await fetch(`/api/versions/${v.id}`, { method: "DELETE" });
      loadVersions();
    };
    btns.append(loadBtn, del);
    li.append(info, btns);
    ul.appendChild(li);
  }
}

$("btn-menu").onclick = () => {
  closeSheets();
  $("menu").classList.remove("hidden");
  loadVersions();
};
$("m-close").onclick = () => $("menu").classList.add("hidden");

$("v-save").onclick = async () => {
  await save();
  const label = $("v-label").value.trim() || "Version vom " + new Date().toLocaleString("de-DE");
  await fetch("/api/versions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ label }),
  });
  $("v-label").value = "";
  loadVersions();
};

function replaceDoc(newDoc) {
  pushUndo();
  doc = newDoc;
  normalize();
  level = null; selected = null; linkFrom = null; linkPort = null;
  closePanel();
  markDirty();
  render();
  fit();
}

$("d-export").onclick = () => {
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "prozess-" + new Date().toISOString().slice(0, 10) + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

$("d-import").onclick = () => $("import-file").click();
$("import-file").onchange = async (ev) => {
  const file = ev.target.files[0];
  ev.target.value = "";
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.nodes) || !Array.isArray(data.edges)) throw new Error("Format");
    if (!confirm("Die importierte Datei ersetzt den aktuellen Stand (vorher wird automatisch eine Version gesichert). Fortfahren?")) return;
    await autoBackup("Automatisch vor Import");
    replaceDoc(data);
    $("menu").classList.add("hidden");
  } catch (e) {
    alert("Die Datei ist keine gültige Prozess-Datei.");
  }
};

$("d-example").onclick = async () => {
  if (!confirm("Beispiel laden? Der aktuelle Stand wird vorher automatisch als Version gesichert.")) return;
  await autoBackup("Automatisch vor Beispiel");
  replaceDoc(exampleDoc());
  $("menu").classList.add("hidden");
};

// ---------- Gesamtansicht: alle Ebenen aufgeklappt ----------
// Jeder Baustein mit Unterebene wird zu einem Container, in dem sein Inhalt (Eingänge, Schritte, Ausgänge)
// liegt. Der Platz dafür wird im umgebenden Ablauf geschaffen, die Verbindungen laufen vom Ausgang
// des einen Bausteins zum Eingang des nächsten. Nur Ansicht, bearbeitet wird in den Ebenen.

const OV = { PAD: 28, HEAD: 38, GAP: 24 };
const extOf = (it) => (SHAPES[it.shape] && SHAPES[it.shape].outside ? 38 : 0);

function layoutLevel(parentId, depth) {
  const raw = doc.nodes.filter((n) => n.parent === parentId).concat(inputsFor(parentId));
  const items = raw.map((n) => Object.assign({}, n, { level: parentId, depth }));
  const lanes = items.filter((i) => i.shape === "lane");
  const members = new Map(lanes.map((l) => [l.id, items.filter((i) => i.shape !== "lane"
    && i.x + i.w / 2 >= l.x && i.x + i.w / 2 <= l.x + l.w
    && i.y + i.h / 2 >= l.y && i.y + i.h / 2 <= l.y + l.h)]));

  // Unterebenen rekursiv berechnen
  const subs = new Map();
  for (const it of items) {
    if (it.shape === "lane" || !OPENABLE.has(it.shape) || depth >= MAX_DEPTH || !childCount(it.id)) continue;
    const sub = layoutLevel(it.id, depth + 1);
    subs.set(it.id, sub);
    it.nw = Math.max(it.w, sub.w + 2 * OV.PAD);
    it.nh = Math.max(it.h, sub.h + OV.HEAD + OV.PAD);
  }

  // Platz schaffen: nach rechts bzw. unten verschieben
  const open = items.filter((i) => subs.has(i.id)).sort((a, b) => a.x - b.x || a.y - b.y);
  const flow = items.filter((i) => i.shape !== "lane");
  for (const E of open) {
    const dw = E.nw - E.w, dh = E.nh - E.h;
    for (const o of flow) {
      if (o === E) continue;
      const vOver = o.y < E.y + E.nh && o.y + o.h + extOf(o) > E.y;
      const hOver = o.x < E.x + E.nw && o.x + o.w > E.x;
      if (dw > 0 && o.x >= E.x + E.w - 1 && vOver) o.x += dw;
      else if (dh > 0 && o.y >= E.y + E.h - 1 && hOver) o.y += dh;
    }
    E.w = E.nw; E.h = E.nh;
  }

  // Restliche Überlappungen auseinanderschieben
  for (let pass = 0; pass < 60; pass++) {
    let moved = false;
    for (let i = 0; i < flow.length; i++) for (let j = i + 1; j < flow.length; j++) {
      const a = flow[i], b = flow[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h + extOf(a), b.y + b.h + extOf(b)) - Math.max(a.y, b.y);
      if (ox > 0 && oy > 0) {
        if (ox <= oy) { (a.x <= b.x ? b : a).x += ox + OV.GAP; }
        else { (a.y <= b.y ? b : a).y += oy + OV.GAP; }
        moved = true;
      }
    }
    if (!moved) break;
  }

  // Bahnen um ihre Elemente herum neu aufspannen
  for (const l of lanes) {
    const mem = members.get(l.id);
    if (!mem.length) continue;
    const x0 = Math.min(...mem.map((m) => m.x)) - 24, y0 = Math.min(...mem.map((m) => m.y)) - 34;
    const x1 = Math.max(...mem.map((m) => m.x + m.w)) + 24, y1 = Math.max(...mem.map((m) => m.y + m.h + extOf(m))) + 24;
    l.x = x0; l.y = y0; l.w = x1 - x0; l.h = y1 - y0;
  }

  // Auf (0,0) normalisieren
  const all = items;
  const minX = all.length ? Math.min(...all.map((i) => i.x)) : 0;
  const minY = all.length ? Math.min(...all.map((i) => i.y)) : 0;
  all.forEach((i) => { i.x -= minX; i.y -= minY; });
  const w = all.length ? Math.max(...all.map((i) => i.x + i.w)) : 0;
  const h = all.length ? Math.max(...all.map((i) => i.y + i.h + extOf(i))) : 0;

  // Zusammensetzen: Container + Inhalt (verschoben)
  const out = [];
  for (const it of items) {
    it.z = it.shape === "lane" ? depth * 2 : 0;
    if (subs.has(it.id)) {
      const g = Object.assign({}, it, { shape: "group", depth: depth + 1, z: depth * 2 + 1, isGroup: true });
      out.push(g);
      for (const s of subs.get(it.id).items) {
        out.push(Object.assign({}, s, { x: s.x + it.x + OV.PAD, y: s.y + it.y + OV.HEAD }));
      }
    } else out.push(it);
  }
  return { items: out, w, h };
}

function buildOverview() {
  const lay = layoutLevel(null, 1);
  const flat = new Map();
  lay.items.forEach((i) => flat.set(i.id, i));
  overviewData = { items: lay.items, flat, w: lay.w, h: lay.h };
}

function drawOv(n) {
  const wide = n.shape === "lane" || n.shape === "group";
  const g = el("g", { class: `node ${n.color} ${n.shape}`, transform: `translate(${n.x} ${n.y})` }, wide ? gLanes : gNodes);
  g.dataset.id = n.id;
  if (n.shape !== "lane") el("rect", { class: "hitbox", width: n.w, height: n.h, fill: "transparent" }, g);
  buildShape(g, n);
  drawLabel(g, n);
  if (n.desc && !TEXT_IN.has(n.shape) && n.shape !== "group") el("title", {}, g).textContent = n.desc;
}

function renderOverview() {
  buildOverview();
  const { items, flat } = overviewData;
  applyView();
  gLanes.replaceChildren(); gNodes.replaceChildren(); gEdges.replaceChildren();

  const wide = (i) => i.shape === "lane" || i.shape === "group";
  items.filter(wide).sort((a, b) => a.z - b.z).forEach(drawOv);

  const resolve = (e) => {
    const a = (e.fp && flat.get(e.fp)) || flat.get(e.from);
    const b = flat.get("in:" + e.id) || flat.get(e.to);
    return a && b ? [a, b] : null;
  };
  planEdges(doc.edges, resolve).forEach(drawEdge);

  // Ausgänge ohne Verbindung: offener Pfeil nach rechts
  for (const o of items.filter((i) => i.shape === "out")) {
    if (doc.edges.some((e) => e.fp === o.id)) continue;
    const y = o.y + o.h / 2;
    const g = el("g", { class: "edge dangling" }, gEdges);
    el("path", { class: "line", d: `M ${o.x + o.w} ${y} L ${o.x + o.w + 60} ${y}`, "marker-end": "url(#arrow-accent)" }, g);
  }

  items.filter((i) => !wide(i)).forEach(drawOv);

  const bc = $("breadcrumb");
  bc.replaceChildren();
  const s = document.createElement("span");
  s.textContent = "Gesamtansicht (alle Ebenen)";
  bc.appendChild(s);
  $("levelbadge").textContent = "Gesamtansicht";
  $("hint").textContent = "Nur Ansicht. Element antippen springt zu seiner Ebene.";
  updateToolbar();
}

function jumpTo(id) {
  const it = overviewData && overviewData.flat.get(id);
  if (!it) return;
  overview = false;
  overviewData = null;
  level = it.level;
  selected = null;
  linkMode = false; linkFrom = null; linkPort = null;
  render();
  fit();
  if (it._edge) select({ type: "input", id: it._edge.id });
  else if (realNode(id)) select({ type: "node", id });
}

function setOverview(on) {
  if (on === overview) return;
  closePanel();
  selected = null;
  linkMode = false; linkFrom = null; linkPort = null;
  overview = on;
  if (!on) overviewData = null;
  render();
  fit();
}

// ---------- Beispiel ----------
// Ebene 1: Kunde -> Vertrieb -> Einkauf / Fertigungsleitung (Vertrieb hat drei Ausgänge, einer noch offen)
// Ebene 2 (in Vertrieb): Eingang "Anfrage" von oben, Entscheidungen, Aufgaben, drei Ausgänge nach oben

function exampleDoc() {
  const N = (id, parent, x, y, w, h, title, shape, color, desc, kind) =>
    ({ id, parent, x, y, w, h, title, desc: desc || "", color: color || SHAPES[shape || "rect"].color, shape: shape || "rect", kind: kind || "none" });
  const E = (id, parent, from, to, label, extra) =>
    Object.assign({ id, parent, from, to, label: label || "", sp: null, tp: null, kind: "seq", fp: null }, extra || {});
  return {
    nodes: [
      // Ebene 1
      N("ex_kunde", null, 40, 120, 180, 90, "Kunde"),
      N("ex_vertrieb", null, 340, 120, 180, 90, "Vertrieb", "rect", "green", "Anfrage bearbeiten"),
      N("ex_einkauf", null, 740, 120, 180, 90, "Einkauf", "rect", "blue", "Bleche prüfen"),
      N("ex_fertigung", null, 740, 260, 180, 90, "Fertigungsleitung", "rect", "blue", "Terminbestätigung"),
      // Ebene 2 in Vertrieb
      N("ex_neukunde", "ex_vertrieb", 260, 150, 160, 110, "Neukunde?", "diamond"),
      N("ex_kundeanlegen", "ex_vertrieb", 540, 50, 180, 80, "Kunde anlegen", "task", "blue", "", "user"),
      N("ex_neuteil", "ex_vertrieb", 260, 330, 160, 110, "Neuteil?", "diamond"),
      N("ex_teil", "ex_vertrieb", 540, 345, 180, 80, "Teil anlegen und kalkulieren", "task", "blue", "", "user"),
      N("ex_preis", "ex_vertrieb", 540, 480, 180, 80, "Kalkulierten Preis prüfen", "task", "blue", "", "user"),
      N("ex_out_angebot", "ex_vertrieb", 820, 65, 170, 50, "Angebot senden", "out"),
      N("ex_out_material", "ex_vertrieb", 820, 360, 170, 50, "Material prüfen", "out"),
      N("ex_out_termin", "ex_vertrieb", 820, 495, 170, 50, "Termin bestätigen", "out"),
    ],
    edges: [
      E("ex_e1", null, "ex_kunde", "ex_vertrieb", "Anfrage", { ix: 20, iy: 177 }),   // Mitte des Eingangs liegt auf Höhe der Raute
      E("ex_e2", null, "ex_vertrieb", "ex_einkauf", "", { fp: "ex_out_material" }),
      E("ex_e3", null, "ex_vertrieb", "ex_fertigung", "", { fp: "ex_out_termin" }),
      E("ex_e4", "ex_vertrieb", "in:ex_e1", "ex_neukunde", ""),
      E("ex_e5", "ex_vertrieb", "ex_neukunde", "ex_kundeanlegen", "Ja"),
      E("ex_e6", "ex_vertrieb", "ex_neukunde", "ex_neuteil", "Nein"),
      E("ex_e7", "ex_vertrieb", "ex_neuteil", "ex_teil", "Ja"),
      E("ex_e8", "ex_vertrieb", "ex_neuteil", "ex_preis", "Nein"),
      E("ex_e9", "ex_vertrieb", "ex_kundeanlegen", "ex_out_angebot", ""),
      E("ex_e10", "ex_vertrieb", "ex_teil", "ex_out_material", ""),
      E("ex_e11", "ex_vertrieb", "ex_preis", "ex_out_termin", ""),
    ],
  };
}

window.addEventListener("resize", () => applyView());
load();
