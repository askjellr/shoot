const $ = (id) => document.getElementById(id);

const ring = $("ring");
const phaseLabel = $("phaseLabel");
const timeLabel = $("timeLabel");
const metaLabel = $("metaLabel");

const programSelect = $("programSelect");
const startBtn = $("startBtn");
const pauseBtn = $("pauseBtn");
const stopBtn = $("stopBtn");

const voiceOn = $("voiceOn");
const beepOn = $("beepOn");
const countdownOn = $("countdownOn");

const modal = $("modal");
const editBtn = $("editBtn");
const jsonArea = $("jsonArea");
const saveJsonBtn = $("saveJsonBtn");
const cancelJsonBtn = $("cancelJsonBtn");
const resetJsonBtn = $("resetJsonBtn");
const jsonMsg = $("jsonMsg");

const COLORS = {
  load:  "#facc15", // gul
  hold:  "#ef4444", // raud
  fire:  "#22c55e", // grøn
};

const LABELS = {
  load: "LADING",
  hold: "KLAR",
  fire: "ILD",
};

const SPOKEN = {
  load: "Lading",
  hold: "Klar",
  fire: "Ild",
  stop: "Stopp",
};

const STORAGE_KEY = "shootTimerPrograms_v1";

// --- Defaults (du kan endre i JSON-editoren) ---
function defaultPrograms() {
  const load = 60, ready = 7;

  const series = (title, repeat, fireSec) => ({
    title, repeat,
    phases: [
      { kind:"load", sec: load },
      { kind:"hold", sec: ready },
      { kind:"fire", sec: fireSec },
    ]
  });

  const duell = (title, repeat) => {
    // 5 skot: 7s (borte/hald) + 3s (framme/ild)
    const phases = [{ kind:"load", sec: load }, { kind:"hold", sec: ready }];
    for (let i=0;i<5;i++) { phases.push({kind:"hold",sec:7},{kind:"fire",sec:3}); }
    return { title, repeat, phases };
  };

  return [
    { name:"Finpistol (mal)", blocks:[
      series("Presisjon 5 min", 6, 300),
      duell("Duell 3/7", 6)
    ]},
    { name:"Standardpistol (mal)", blocks:[
      series("150 sek", 4, 150),
      series("20 sek", 4, 20),
      series("10 sek", 4, 10)
    ]},
    { name:"Hurtigpistol (mal)", blocks:[
      series("10 sek", 4, 10),
      series("8 sek", 4, 8),
      series("6 sek", 4, 6)
    ]},
    { name:"NAIS 25m (mal)", blocks:[
      series("Presisjon 150 sek", 2, 150),
      duell("Duell 3/7", 2),
      series("Hurtig 20 sek", 1, 20),
      series("Hurtig 10 sek", 1, 10)
    ]}
  ];
}

function loadPrograms() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) throw new Error("empty");
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) throw new Error("not array");
    return arr;
  } catch {
    const defs = defaultPrograms();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(defs, null, 2));
    return defs;
  }
}

function savePrograms(arr) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(arr, null, 2));
}

let programs = loadPrograms();

// --- Timeline ---
function buildTimeline(program) {
  const out = [];
  for (const block of program.blocks || []) {
    const reps = Math.max(1, Number(block.repeat || 1));
    for (let r=1; r<=reps; r++) {
      for (const p of (block.phases || [])) {
        const sec = Number(p.sec || 0);
        if (sec <= 0) continue;
        out.push({
          blockTitle: block.title || "Bolk",
          repIndex: r,
          repCount: reps,
          kind: p.kind,
          duration: sec
        });
      }
    }
  }
  return out;
}

// --- Audio ---
function speak(text) {
  if (!voiceOn.checked) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "nb-NO";
    u.rate = 0.95;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch {}
}

let audioCtx = null;
function beep() {
  if (!beepOn.checked) return;
  try {
    audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.connect(g); g.connect(audioCtx.destination);
    o.frequency.value = 880;
    g.gain.value = 0.06;
    o.start();
    setTimeout(() => { o.stop(); }, 120);
  } catch {}
}

// --- UI helpers ---
const CIRC = 2 * Math.PI * 128;
ring.style.strokeDasharray = `${CIRC}`;
function setProgress(frac) {
  const f = Math.max(0, Math.min(1, frac));
  ring.style.strokeDashoffset = `${CIRC * (1 - f)}`;
}
function fmt(sec) {
  sec = Math.max(0, sec|0);
  const m = Math.floor(sec/60);
  const s = sec%60;
  return `${m}:${String(s).padStart(2,"0")}`;
}
function setPhaseUI(kind, remaining, duration) {
  ring.style.stroke = COLORS[kind] || "#22c55e";
  phaseLabel.textContent = LABELS[kind] || "KLAR";
  timeLabel.textContent = fmt(remaining);
  setProgress(duration ? remaining/duration : 0);
}

// --- Engine ---
let timer = null;
let timeline = [];
let idx = 0;
let remaining = 0;
let paused = false;

function currentProgram() {
  const name = programSelect.value;
  return programs.find(p => p.name === name) || programs[0];
}

function start() {
  stop();
  const p = currentProgram();
  timeline = buildTimeline(p);
  if (!timeline.length) {
    metaLabel.textContent = "Programmet har ingen fasar.";
    return;
  }
  idx = 0;
  paused = false;
  beginPhase();
  timer = setInterval(tick, 1000);
}

function beginPhase() {
  const it = timeline[idx];
  remaining = it.duration;
  setPhaseUI(it.kind, remaining, it.duration);
  metaLabel.textContent = `${it.blockTitle} – serie ${it.repIndex}/${it.repCount}`;
  speak(SPOKEN[it.kind] || "");
  beep();
}

function tick() {
  if (paused || !timeline.length) return;

  const it = timeline[idx];

  // Nedtelling berre for litt lengre fasar
  if (countdownOn.checked && it.duration >= 12) {
    if (remaining === 10) speak("Ti");
    if (remaining === 3)  speak("Tre");
    if (remaining === 2)  speak("To");
    if (remaining === 1)  speak("Ein");
  }

  remaining -= 1;
  setPhaseUI(it.kind, remaining, it.duration);

  if (remaining <= 0) {
    idx += 1;
    if (idx >= timeline.length) {
      speak(SPOKEN.stop);
      beep(); beep();
      stop();
      metaLabel.textContent = "Ferdig.";
      return;
    }
    beginPhase();
  }
}

function pauseToggle() {
  if (!timer) return;
  paused = !paused;
  pauseBtn.textContent = paused ? "Hald fram" : "Pause";
  if (paused) metaLabel.textContent = "PAUSE";
  else {
    const it = timeline[idx];
    metaLabel.textContent = `${it.blockTitle} – serie ${it.repIndex}/${it.repCount}`;
  }
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
  paused = false;
  pauseBtn.textContent = "Pause";
  timeline = [];
  idx = 0;
  remaining = 0;
  setPhaseUI("hold", 0, 1);
}

// --- Program UI ---
function refreshSelect() {
  programSelect.innerHTML = "";
  for (const p of programs) {
    const opt = document.createElement("option");
    opt.value = p.name;
    opt.textContent = p.name;
    programSelect.appendChild(opt);
  }
}

refreshSelect();
setPhaseUI("hold", 0, 1);

// --- Editor ---
function openEditor() {
  jsonMsg.textContent = "";
  jsonArea.value = JSON.stringify(programs, null, 2);
  modal.classList.add("on");
}
function closeEditor() {
  modal.classList.remove("on");
}

editBtn.onclick = openEditor;
cancelJsonBtn.onclick = closeEditor;
modal.onclick = (e) => { if (e.target === modal) closeEditor(); };

saveJsonBtn.onclick = () => {
  try {
    const arr = JSON.parse(jsonArea.value);
    if (!Array.isArray(arr)) throw new Error("Må vere ei liste (array).");
    // lett validering
    for (const p of arr) {
      if (!p.name) throw new Error("Kvart program må ha 'name'.");
      if (!Array.isArray(p.blocks)) throw new Error(`Program '${p.name}' manglar 'blocks'.`);
    }
    programs = arr;
    savePrograms(programs);
    refreshSelect();
    jsonMsg.textContent = "Lagra.";
    closeEditor();
  } catch (err) {
    jsonMsg.textContent = `Feil: ${err.message || err}`;
  }
};

resetJsonBtn.onclick = () => {
  programs = defaultPrograms();
  savePrograms(programs);
  refreshSelect();
  jsonArea.value = JSON.stringify(programs, null, 2);
  jsonMsg.textContent = "Standard lagt inn.";
};

// --- Buttons ---
startBtn.onclick = start;
pauseBtn.onclick = pauseToggle;
stopBtn.onclick = () => { stop(); metaLabel.textContent = "Stoppa."; };

// iOS: krev brukar-interaksjon før lyd
document.addEventListener("click", () => { try { audioCtx?.resume?.(); } catch {} }, { once:true });
