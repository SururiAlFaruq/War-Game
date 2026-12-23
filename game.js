const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const overlay = document.getElementById("overlay");
const overlayTitle = document.getElementById("overlayTitle");
const overlayDesc = document.getElementById("overlayDesc");
const startBtn = document.getElementById("startBtn");
const waveText = document.getElementById("waveText");
const scoreText = document.getElementById("scoreText");
const soundBtn = document.getElementById("soundBtn");
const pauseBtn = document.getElementById("pauseBtn");

let W = 0;
let H = 0;

function resize() {
  const rect = canvas.parentElement.getBoundingClientRect();
  W = canvas.width = rect.width;
  H = canvas.height = rect.height;
}
window.addEventListener("resize", resize);
resize();

// ===== LOAD ASET GAMBAR =====
const sprites = {
  bg: new Image(),
  blue: new Image(),
  elite: new Image(),
  mech: new Image(),
  red: new Image(),
  bossRed: new Image(),
  bossTank: new Image(),
  bossOverlord: new Image(),
};
sprites.bg.src = "bg_battlefield.png";
sprites.blue.src = "soldier_blue.png";
sprites.elite.src = "soldier_elite.png";
sprites.mech.src = "soldier_mech.png";
sprites.red.src = "soldier_red.png";
sprites.bossRed.src = "boss_red.png";
sprites.bossTank.src = "boss_tank.png";
sprites.bossOverlord.src = "boss_overlord.png";

// ===== AUDIO ENGINE (Ringkas, fokus animasi dulu) =====
let soundOn = true;
let audioCtx = null;
let noiseBuffer = null;

function ensureAudio() {
  if (!audioCtx) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioContext();
    const bufSize = audioCtx.sampleRate * 0.5;
    noiseBuffer = audioCtx.createBuffer(1, bufSize, audioCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
  }
  if (audioCtx.state === "suspended") audioCtx.resume();
}

function playTone(freq, dur, type = "sawtooth", vol = 0.08, slideTo = null, delay = 0) {
  if (!soundOn || !audioCtx) return;
  const now = audioCtx.currentTime + delay;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(18, slideTo), now + dur);
  gain.gain.setValueAtTime(vol, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + dur);
}

function playNoise(dur, filterFreq = 900, vol = 0.1, type = "lowpass") {
  if (!soundOn || !audioCtx || !noiseBuffer) return;
  const now = audioCtx.currentTime;
  const src = audioCtx.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = audioCtx.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(filterFreq, now);
  filter.frequency.exponentialRampToValueAtTime(90, now + dur);
  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(vol, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(audioCtx.destination);
  src.start(now);
  src.stop(now + dur);
}

const sfx = {
  shoot(squadSize = 1) {
    playTone(Math.max(145, 290 - squadSize * 4), 0.05, "square", 0.02, 72);
  },
  hit() {
    playTone(135, 0.035, "triangle", 0.022, 48);
  },
  stomp() {
    playTone(82, 0.13, "sine", 0.065, 28);
    playNoise(0.08, 300, 0.04, "lowpass");
  },
  playerHurt() {
    playTone(165, 0.18, "sawtooth", 0.1, 42);
    playNoise(0.14, 650, 0.12, "lowpass");
  },
  squadUp() {
    [440, 554.37, 659.25].forEach((f, i) => playTone(f, 0.12, "triangle", 0.065, null, i * 0.04));
  },
  evolve() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => playTone(f, 0.18, "sawtooth", 0.055, f * 1.02, i * 0.05));
  },
  gateMultiply() {
    playTone(620, 0.05, "sine", 0.03, 990);
  },
  cannonFire() {
    playTone(125, 0.35, "sawtooth", 0.14, 26);
    playNoise(0.3, 700, 0.2, "lowpass");
  },
  boom() {
    playTone(90, 0.5, "square", 0.13, 19);
    playNoise(0.45, 580, 0.26, "lowpass");
  },
  win() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => playTone(f, 0.22, "triangle", 0.08, null, i * 0.09));
  },
  lose() {
    [246.94, 220, 196, 130.81].forEach((f, i) => playTone(f, 0.25, "sawtooth", 0.08, f * 0.78, i * 0.13));
  },
};

soundBtn.addEventListener("click", () => {
  soundOn = !soundOn;
  soundBtn.textContent = soundOn ? "🔊" : "🔇";
});

// ===== KONFIGURASI TIER PASUKAN (Balanced) =====
const TIER_STATS = {
  1: { hp: 1, dmg: 1, size: 36, label: "Normal", aura: null },
  2: { hp: 3, dmg: 2, size: 42, label: "Elite", aura: "rgba(56, 189, 248, 0.55)" },
  3: { hp: 6, dmg: 4, size: 48, label: "Mech", aura: "rgba(250, 204, 21, 0.72)" },
};
const MAX_SQUAD = 24;

// ===== PROFIL BOS TIAP WAVE =====
function createBossForWave(w) {
  const cycle = (w - 1) % 3;
  const loop = Math.floor((w - 1) / 3);
  const scaleHp = 1 + loop * 0.65;

  const base = {
    x: W / 2,
    y: 125,
    targetX: W / 2,
    vx: 0,
    stridePhase: 0,
    lastHalfCycle: 0,
    hitFlash: 0,
    spawnPop: 0,
    crouchTimer: 0,
    recoilY: 0,
    recoilTilt: 0,
    squash: 0,
    lift: 0,
    tilt: 0,
    dashTrail: [],
    stepShake: 2.5,
  };

  if (cycle === 1) {
    const maxHp = Math.round((460 + w * 220) * scaleHp);
    return {
      ...base,
      type: "tank",
      name: "GOLEM TANK",
      sprite: sprites.bossTank,
      aura: "rgba(249, 115, 22, 0.48)",
      r: 42,
      hp: maxHp,
      maxHp,
      speed: 4.0 + w * 0.8,
      strideRate: 3.4,
      waddleAmp: 0.13,
      hopHeight: 11,
      moveTimer: 2.0,
      spawnMult: 1,
      dashSpeed: 125,
      stepShake: 4.2,
      damage: 6 + loop * 3,
    };
  }
  if (cycle === 2) {
    const maxHp = Math.round((380 + w * 200) * scaleHp);
    return {
      ...base,
      type: "overlord",
      name: "OVERLORD MECH",
      sprite: sprites.bossOverlord,
      aura: "rgba(234, 179, 8, 0.52)",
      r: 40,
      hp: maxHp,
      maxHp,
      speed: 5.3 + w * 1.0,
      strideRate: 5.2,
      waddleAmp: 0.17,
      hopHeight: 15,
      moveTimer: 1.3,
      spawnMult: 1.4,
      dashSpeed: 195,
      stepShake: 3.0,
      damage: 8 + loop * 4,
    };
  }
  const maxHp = Math.round((220 + w * 180) * scaleHp);
  return {
    ...base,
    type: "red",
    name: "KOMANDAN MERAH",
    sprite: sprites.bossRed,
    aura: null,
    r: 36,
    hp: maxHp,
    maxHp,
    speed: 4.6 + w * 0.9,
    strideRate: 4.2,
    waddleAmp: 0.15,
    hopHeight: 13,
    moveTimer: 1.7,
    spawnMult: 1,
    dashSpeed: 155,
    stepShake: 2.6,
    damage: 4 + loop * 2,
  };
}

// ===== STATE GAME =====
let state = "menu";
let wave = 1;
let score = 0;
let shake = 0;
let flash = 0;
let hurtFlash = 0;
let lastTime = 0;
let animTime = 0;

const player = {
  x: W / 2,
  y: H - 108,
  units: [],
  fireInterval: 0.28,
  fireTimer: 0,
  leftBonus: 1,
  leftHits: 0,
  leftMax: 6,
  gateValue: 3,
  cannonCharge: 0,
  cannonMax: 25,
  leftPulse: 0,
  midPulse: 0,
  rightPulse: 0,
};

let projectiles = [];
let enemies = [];
let particles = [];
let floatTexts = [];
let shells = [];
let boss = null;
let spawnTimer = 0;
let gateTimer = 0;
let isDragging = false;

function getTotalSquadHp() {
  return player.units.reduce((sum, u) => sum + u.hp, 0);
}
function getTotalSquadMaxHp() {
  return player.units.reduce((sum, u) => sum + u.maxHp, 0);
}

function addOrEvolveSquad(amount) {
  let added = 0;
  let evolved = 0;

  for (let i = 0; i < amount; i++) {
    if (player.units.length < MAX_SQUAD) {
      player.units.push({ tier: 1, hp: 1, maxHp: 1 });
      added++;
    } else {
      let idx = player.units.findIndex((u) => u.tier === 1);
      if (idx !== -1) {
        player.units[idx] = { tier: 2, hp: TIER_STATS[2].hp, maxHp: TIER_STATS[2].hp };
        evolved++;
        continue;
      }
      idx = player.units.findIndex((u) => u.tier === 2);
      if (idx !== -1) {
        player.units[idx] = { tier: 3, hp: TIER_STATS[3].hp, maxHp: TIER_STATS[3].hp };
        evolved++;
        continue;
      }
      const hurt = player.units.find((u) => u.hp < u.maxHp);
      if (hurt) hurt.hp = hurt.maxHp;
    }
  }

  if (evolved > 0) {
    addFloatText(player.x, player.y - 42, `EVOLVE +${evolved}!`, "#facc15");
    addParticles(player.x, player.y, "#facc15", 16);
    sfx.evolve();
  } else if (added > 0) {
    addFloatText(player.x, player.y - 34, `+${added} SQUAD!`, "#34d399");
    addParticles(player.x, player.y, "#34d399", 10);
    sfx.squadUp();
  }
}

function damageSquad(amount) {
  let remaining = amount;
  while (remaining > 0 && player.units.length > 0) {
    let minIdx = 0;
    for (let i = 1; i < player.units.length; i++) {
      if (player.units[i].tier < player.units[minIdx].tier) minIdx = i;
    }
    const target = player.units[minIdx];
    const take = Math.min(target.hp, remaining);
    target.hp -= take;
    remaining -= take;
    if (target.hp <= 0) player.units.splice(minIdx, 1);
  }

  hurtFlash = amount >= 4 ? 0.55 : 0.28;
  shake = Math.max(shake, amount >= 4 ? 15 : 6);
  sfx.playerHurt();
  addFloatText(player.x, player.y - 26, `-${amount} HP`, "#f87171");

  if (player.units.length <= 0) endGame(false);
}

// ===== PAUSE =====
function togglePause() {
  if (state === "playing") {
    state = "paused";
    isDragging = false;
    if (pauseBtn) pauseBtn.textContent = "▶️";
    overlayTitle.textContent = "Game Dijeda";
    overlayDesc.textContent = `Wave ${wave} • Skor: ${score} • HP Squad: ${getTotalSquadHp()}`;
    startBtn.textContent = "LANJUT MAIN";
    overlay.classList.add("show");
  } else if (state === "paused") {
    state = "playing";
    if (pauseBtn) pauseBtn.textContent = "⏸️";
    overlay.classList.remove("show");
    lastTime = performance.now();
  }
}

if (pauseBtn) {
  pauseBtn.addEventListener("click", () => {
    ensureAudio();
    togglePause();
  });
}

window.addEventListener("keydown", (e) => {
  if (e.key === "p" || e.key === "P" || e.key === "Escape") {
    if (state === "playing" || state === "paused") {
      ensureAudio();
      togglePause();
    }
  }
});

function resetGame(nextWave = 1) {
  wave = nextWave;
  if (nextWave === 1) {
    score = 0;
    player.units = [{ tier: 1, hp: 1, maxHp: 1 }];
  } else {
    player.units.forEach((u) => (u.hp = u.maxHp));
    if (player.units.length === 0) player.units = [{ tier: 1, hp: 1, maxHp: 1 }];
  }

  waveText.textContent = wave;
  scoreText.textContent = score;

  player.x = W / 2;
  player.y = H - 108;
  player.fireTimer = 0;
  player.leftBonus = 1;
  player.leftHits = 0;
  player.leftMax = 6;
  player.gateValue = Math.min(2 + wave, 7);
  player.cannonCharge = 0;
  player.cannonMax = 25;
  player.leftPulse = 0;
  player.midPulse = 0;
  player.rightPulse = 0;

  projectiles = [];
  enemies = [];
  particles = [];
  floatTexts = [];
  shells = [];
  spawnTimer = 0;
  gateTimer = 0;
  hurtFlash = 0;

  boss = createBossForWave(wave);
}

function getSquadPositions() {
  const count = player.units.length;
  const positions = [];
  const cols = Math.min(count, 5);
  const spacingX = 25;
  const spacingY = 21;

  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const itemsInRow = Math.min(cols, count - row * cols);
    const ox = (col - (itemsInRow - 1) / 2) * spacingX;
    const oy = row * spacingY;
    positions.push({
      x: Math.max(20, Math.min(W - 20, player.x + ox)),
      y: Math.min(H - 28, player.y + oy),
      unit: player.units[i],
    });
  }
  return positions;
}

function setTargetX(clientX) {
  const rect = canvas.getBoundingClientRect();
  player.x = Math.max(36, Math.min(W - 36, clientX - rect.left));
}

canvas.addEventListener("pointerdown", (e) => {
  if (state !== "playing") return;
  ensureAudio();
  isDragging = true;
  setTargetX(e.clientX);
});
window.addEventListener("pointermove", (e) => {
  if (!isDragging || state !== "playing") return;
  setTargetX(e.clientX);
});
window.addEventListener("pointerup", () => (isDragging = false));

startBtn.addEventListener("click", () => {
  ensureAudio();
  if (state === "paused") {
    togglePause();
    return;
  }
  overlay.classList.remove("show");
  if (pauseBtn) pauseBtn.textContent = "⏸️";
  resetGame(state === "win" ? wave + 1 : 1);
  state = "playing";
  sfx.squadUp();
});

function addParticles(x, y, color, count = 8) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = 45 + Math.random() * 150;
    particles.push({
      x, y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s,
      life: 0.35 + Math.random() * 0.25,
      color,
      r: 2.5 + Math.random() * 3,
    });
  }
}

function addFloatText(x, y, text, color = "#fef08a") {
  floatTexts.push({ x, y, text, color, life: 0.9 });
}

function spawnEnemyGroup() {
  const baseCount = wave === 1 && score < 25 ? 1 : 2 + Math.min(wave, 5);
  const mult = boss ? boss.spawnMult : 1;
  const count = Math.round(baseCount * mult);
  const enemyDmg = wave >= 5 ? 3 : wave >= 3 ? 2 : 1;

  for (let i = 0; i < count; i++) {
    const spread = (Math.random() - 0.5) * (W * 0.44);
    enemies.push({
      x: Math.max(24, Math.min(W - 24, (boss ? boss.x : W / 2) + spread)),
      y: boss ? boss.y + 34 + Math.random() * 18 : 120,
      r: 11,
      hp: 1 + Math.floor(wave * 0.8),
      dmg: enemyDmg,
      speed: (wave === 1 ? 24 : 32) + wave * 4 + Math.random() * 8,
      phase: Math.random() * Math.PI * 2,
    });
  }
  if (boss) {
    boss.spawnPop = 1;
    boss.crouchTimer = 0;
  }
}

function spawnProjectile(x, y, isBonus = false, power = 1, tier = 1) {
  if (projectiles.length >= 260) return;
  projectiles.push({
    x, y,
    vx: (Math.random() - 0.5) * (isBonus ? 50 : 8),
    vy: isBonus ? -300 - Math.random() * 40 : -320,
    r: tier >= 3 ? 10 : 8,
    power,
    tier,
    passedGate: isBonus,
    phase: Math.random() * Math.PI * 2,
  });
}

function triggerCannon() {
  sfx.cannonFire();
  shake = 10;
  shells.push({
    x: W * 0.83,
    y: H * 0.56,
    tx: boss ? boss.x : W / 2,
    ty: boss ? boss.y : 140,
    progress: 0,
  });
  addFloatText(W * 0.83, H * 0.5, "TEMBAK!", "#facc15");
}

// ===== UPDATE LOOP =====
function update(dt) {
  if (state !== "playing") return;

  animTime += dt;
  player.y = H - 108;
  if (shake > 0) shake = Math.max(0, shake - dt * 32);
  if (flash > 0) flash = Math.max(0, flash - dt * 4);
  if (hurtFlash > 0) hurtFlash = Math.max(0, hurtFlash - dt * 2.5);
  player.leftPulse = Math.max(0, player.leftPulse - dt * 5);
  player.midPulse = Math.max(0, player.midPulse - dt * 5);
  player.rightPulse = Math.max(0, player.rightPulse - dt * 5);

  gateTimer += dt;
  if (gateTimer > 5.0 && player.gateValue < 99) {
    gateTimer = 0;
    player.gateValue = Math.min(99, player.gateValue + (player.gateValue < 10 ? 2 : 4));
  }

  player.fireTimer += dt;
  if (player.fireTimer >= player.fireInterval && player.units.length > 0) {
    player.fireTimer = 0;
    const squad = getSquadPositions();
    const maxVolley = Math.min(squad.length, 10);
    const scaleFactor = squad.length > maxVolley ? squad.length / maxVolley : 1;

    for (let i = 0; i < maxVolley; i++) {
      const idx = Math.floor((i / maxVolley) * squad.length);
      const pos = squad[idx];
      const baseDmg = TIER_STATS[pos.unit.tier].dmg;
      spawnProjectile(pos.x, pos.y - 16, false, Math.ceil(baseDmg * scaleFactor), pos.unit.tier);
    }
    sfx.shoot(squad.length);
  }

  // Spawn musuh merah (dengan ancang-ancang crouch bos 0.35 detik sebelum spawn)
  spawnTimer += dt;
  const spawnInterval = wave === 1 && score < 25 ? 2.0 : Math.max(0.65, 1.45 - wave * 0.08);
  if (boss && spawnInterval - spawnTimer < 0.35 && boss.crouchTimer <= 0 && spawnTimer < spawnInterval) {
    boss.crouchTimer = 0.35;
  }
  if (spawnTimer >= spawnInterval) {
    spawnTimer = 0;
    spawnEnemyGroup();
  }

  const laneW = W / 3;
  const gateY = H * 0.56;

  for (let i = projectiles.length - 1; i >= 0; i--) {
    const b = projectiles[i];
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.vx *= 0.94;
    b.x = Math.max(14, Math.min(W - 14, b.x));

    if (!b.passedGate && b.y < gateY + 14 && b.y > gateY - 22) {
      b.passedGate = true;
      if (b.x < laneW) {
        player.leftPulse = 1;
        player.leftHits++;
        if (player.leftHits >= player.leftMax) {
          player.leftHits = 0;
          addOrEvolveSquad(player.leftBonus);
          if (player.leftBonus < 3) player.leftBonus++;
        }
      } else if (b.x <= laneW * 2) {
        player.midPulse = 1;
        const extra = Math.min(4, Math.max(1, Math.floor(player.gateValue / 4)));
        for (let k = 0; k < extra; k++) {
          spawnProjectile(b.x + (Math.random() - 0.5) * 44, b.y - 8, true, b.power, b.tier);
        }
        sfx.gateMultiply();
      } else {
        player.rightPulse = 1;
        player.cannonCharge++;
        if (player.cannonCharge >= player.cannonMax) {
          player.cannonCharge = 0;
          triggerCannon();
        }
      }
    }

    if (boss && Math.hypot(b.x - boss.x, b.y - boss.y) < boss.r + b.r) {
      boss.hp -= b.power;
      boss.hitFlash = 1;
      boss.recoilY = Math.min(12, boss.recoilY + 2.8);
      boss.recoilTilt = (b.x < boss.x ? 1 : -1) * 0.1;
      score += b.power;
      addParticles(b.x, b.y, b.tier === 3 ? "#facc15" : "#60a5fa", 3);
      sfx.hit();
      projectiles.splice(i, 1);
      continue;
    }

    let hit = false;
    for (let j = enemies.length - 1; j >= 0; j--) {
      const e = enemies[j];
      if (Math.hypot(b.x - e.x, b.y - e.y) < e.r + b.r + 5) {
        e.hp -= b.power;
        hit = true;
        addParticles(e.x, e.y, "#f87171", 4);
        sfx.hit();
        if (e.hp <= 0) {
          enemies.splice(j, 1);
          score += 5;
        }
        break;
      }
    }
    if (hit || b.y < -30) projectiles.splice(i, 1);
  }

  for (let i = shells.length - 1; i >= 0; i--) {
    const s = shells[i];
    s.progress += dt * 1.6;
    if (s.progress >= 1) {
      addParticles(s.tx, s.ty, "#facc15", 32);
      addParticles(s.tx, s.ty, "#fb923c", 22);
      shake = 18;
      flash = 0.5;
      sfx.boom();
      if (boss) {
        boss.hp -= 120 + wave * 35;
        boss.hitFlash = 1;
        boss.recoilY = 22;
        boss.squash = 1.25;
        boss.recoilTilt = (Math.random() - 0.5) * 0.3;
      }
      for (let j = enemies.length - 1; j >= 0; j--) {
        if (Math.hypot(enemies[j].x - s.tx, enemies[j].y - s.ty) < 135) {
          enemies.splice(j, 1);
          score += 10;
        }
      }
      shells.splice(i, 1);
    }
  }

  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    e.y += e.speed * dt;
    if (e.y > player.y - 12) {
      addParticles(e.x, e.y, "#ef4444", 10);
      enemies.splice(i, 1);
      damageSquad(e.dmg);
      if (state !== "playing") return;
    }
  }

  // ===== UPDATE GERAK BOS (CHUNKY, PIVOT DI KAKI, STOMP + LUNGE) =====
  if (boss) {
    if (boss.hitFlash > 0) boss.hitFlash = Math.max(0, boss.hitFlash - dt * 8);
    if (boss.spawnPop > 0) boss.spawnPop = Math.max(0, boss.spawnPop - dt * 4.5);
    if (boss.squash > 0) boss.squash = Math.max(0, boss.squash - dt * 5.2);
    boss.recoilY *= Math.pow(0.05, dt);
    boss.recoilTilt *= Math.pow(0.05, dt);

    if (boss.crouchTimer > 0) {
      // Jongkok & ngerem sebelum spawn pasukan
      boss.crouchTimer = Math.max(0, boss.crouchTimer - dt);
      boss.vx *= 0.78;
      boss.lift *= 0.7;
    } else {
      boss.moveTimer -= dt;
      if (boss.moveTimer <= 0) {
        boss.moveTimer = boss.type === "overlord" ? 1.15 + Math.random() * 0.6 : 1.7 + Math.random() * 0.85;
        const margin = 60;
        boss.targetX = margin + Math.random() * (W - margin * 2);
      }

      const dx = boss.targetX - boss.x;
      const desiredVx = Math.max(-boss.dashSpeed, Math.min(boss.dashSpeed, dx * 2.8));
      boss.vx += (desiredVx - boss.vx) * Math.min(1, dt * 6.0);
      boss.x += boss.vx * dt;
      boss.y += boss.speed * dt;

      // Advance siklus langkah (lebih cepat kalau sedang bergerak kencang)
      const speedFactor = 1 + Math.min(0.65, Math.abs(boss.vx) / 220);
      boss.stridePhase += dt * boss.strideRate * speedFactor;

      // Kurva langkah tajam: naik lalu cepat jatuh napak tanah
      const rawSin = Math.sin(boss.stridePhase);
      const stepAbs = Math.pow(Math.abs(rawSin), 0.7);
      boss.lift = stepAbs * boss.hopHeight;

      // Deteksi tiap kali kaki napak (lewat titik 0)
      const halfCycle = Math.floor(boss.stridePhase / Math.PI);
      if (halfCycle !== boss.lastHalfCycle) {
        boss.lastHalfCycle = halfCycle;
        boss.squash = 0.95;
        const footSide = halfCycle % 2 === 0 ? 1 : -1;
        addParticles(boss.x + footSide * 18, boss.y + boss.r + 4, "rgba(214, 195, 160, 0.82)", 6);
        sfx.stomp();
        shake = Math.max(shake, boss.stepShake);
      }
    }

    // Gabungan waddle langkah + banking arah dash + recoil kena tembak
    const waddle = boss.crouchTimer > 0 ? 0 : Math.sin(boss.stridePhase) * boss.waddleAmp;
    const bank = Math.max(-0.2, Math.min(0.2, boss.vx / 460));
    const targetTilt = waddle + bank + boss.recoilTilt;
    boss.tilt += (targetTilt - boss.tilt) * Math.min(1, dt * 11);

    // Jejak bayangan (afterimage) pas lagi lunge cepat
    if (Math.abs(boss.vx) > 95) {
      boss.dashTrail.push({ x: boss.x, y: boss.y, lift: boss.lift, tilt: boss.tilt, alpha: 0.32 });
      if (boss.dashTrail.length > 5) boss.dashTrail.shift();
    }
    for (let i = boss.dashTrail.length - 1; i >= 0; i--) {
      boss.dashTrail[i].alpha -= dt * 1.4;
      if (boss.dashTrail[i].alpha <= 0) boss.dashTrail.splice(i, 1);
    }

    if (boss.hp <= 0) {
      addParticles(boss.x, boss.y, "#ef4444", 46);
      flash = 0.7;
      sfx.boom();
      boss = null;
      score += 250 * wave;
      endGame(true);
      return;
    }

    if (boss.y > player.y - 36) {
      addParticles(boss.x, boss.y + 18, "#ef4444", 24);
      damageSquad(boss.damage);
      if (state !== "playing") return;
      boss.y = Math.max(115, boss.y - 165);
      boss.recoilY = 18;
      boss.squash = 1.2;
    }
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
    if (p.life <= 0) particles.splice(i, 1);
  }

  for (let i = floatTexts.length - 1; i >= 0; i--) {
    const f = floatTexts[i];
    f.y -= 44 * dt;
    f.life -= dt;
    if (f.life <= 0) floatTexts.splice(i, 1);
  }

  scoreText.textContent = score;
}

function endGame(win) {
  state = win ? "win" : "gameover";
  if (pauseBtn) pauseBtn.textContent = "⏸️";
  overlay.classList.add("show");
  if (win) {
    const nextBoss = createBossForWave(wave + 1);
    overlayTitle.textContent = `Wave ${wave} Bersih!`;
    overlayDesc.textContent = `Squad: ${player.units.length} (HP ${getTotalSquadHp()}) • Skor: ${score}. Bos berikutnya: ${nextBoss.name}!`;
    startBtn.textContent = "WAVE BERIKUTNYA";
    sfx.win();
  } else {
    overlayTitle.textContent = "Pertahanan Jebol!";
    overlayDesc.textContent = `Semua pasukan gugur. Skor akhir: ${score}`;
    startBtn.textContent = "COBA LAGI";
    sfx.lose();
  }
}

function drawBattlefield() {
  if (sprites.bg.complete && sprites.bg.naturalWidth > 0) {
    ctx.drawImage(sprites.bg, 0, 0, W, H);
    ctx.fillStyle = "rgba(15, 23, 42, 0.14)";
    ctx.fillRect(0, 0, W, H);
  } else {
    ctx.fillStyle = "#5b6e42";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#b7996b";
    ctx.fillRect(W * 0.12, 0, W * 0.76, H);
    ctx.fillStyle = "#475569";
    ctx.fillRect(0, 0, W, 64);
  }
}

function drawGate25D(x, y, w, h, opts) {
  const { bgTop, bgBottom, border, textColor, strokeText, icon, mainText, subText, progress, barColor, pulse } = opts;
  const sc = 1 + pulse * 0.08;

  ctx.save();
  ctx.translate(x + w / 2, y);
  ctx.scale(sc, sc);

  ctx.fillStyle = "rgba(0, 0, 0, 0.38)";
  ctx.beginPath();
  ctx.roundRect(-w / 2 + 2, -h / 2 + 8, w - 4, h, 12);
  ctx.fill();

  const grad = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
  grad.addColorStop(0, bgTop);
  grad.addColorStop(1, bgBottom);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 11);
  ctx.fill();

  ctx.strokeStyle = border;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = "#334155";
  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(-w / 2 - 2, -h / 2 - 4, 8, h + 8, 3);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(w / 2 - 6, -h / 2 - 4, 8, h + 8, 3);
  ctx.fill();
  ctx.stroke();

  if (typeof progress === "number") {
    const bw = w - 22;
    const bh = 7;
    const bx = -bw / 2;
    const by = h / 2 - 12;
    ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 4);
    ctx.fill();
    ctx.fillStyle = barColor;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw * Math.max(0, Math.min(1, progress)), bh, 4);
    ctx.fill();
  }

  ctx.textAlign = "center";
  ctx.lineJoin = "round";
  ctx.font = "900 16px system-ui";
  ctx.strokeStyle = strokeText;
  ctx.lineWidth = 4;
  const titleY = typeof progress === "number" ? -4 : -2;
  ctx.strokeText(`${icon} ${mainText}`, 0, titleY);
  ctx.fillStyle = textColor;
  ctx.fillText(`${icon} ${mainText}`, 0, titleY);

  ctx.font = "800 10px system-ui";
  ctx.lineWidth = 3;
  const subY = typeof progress === "number" ? 10 : 14;
  ctx.strokeText(subText, 0, subY);
  ctx.fillStyle = textColor;
  ctx.fillText(subText, 0, subY);

  ctx.restore();
}

function getSoldierSprite(tier) {
  if (tier === 3 && sprites.mech.complete && sprites.mech.naturalWidth > 0) return sprites.mech;
  if (tier === 2 && sprites.elite.complete && sprites.elite.naturalWidth > 0) return sprites.elite;
  return sprites.blue;
}

function draw() {
  ctx.save();
  if (shake > 0) {
    ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  }

  drawBattlefield();

  const laneW = W / 3;
  const gateY = H * 0.56;

  ctx.strokeStyle = "rgba(239, 68, 68, 0.8)";
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 7]);
  ctx.beginPath();
  ctx.moveTo(0, player.y - 18);
  ctx.lineTo(W, player.y - 18);
  ctx.stroke();
  ctx.setLineDash([]);

  drawGate25D(8, gateY, laneW - 16, 58, {
    bgTop: "rgba(16, 185, 129, 0.88)",
    bgBottom: "rgba(5, 150, 105, 0.92)",
    border: "#6ee7b7",
    textColor: "#ffffff",
    strokeText: "#064e3b",
    icon: "🪖",
    mainText: `+${player.leftBonus}`,
    subText: player.units.length >= MAX_SQUAD ? `EVOLVE (${player.leftHits}/${player.leftMax})` : `SQUAD (${player.leftHits}/${player.leftMax})`,
    progress: player.leftHits / player.leftMax,
    barColor: "#a7f3d0",
    pulse: player.leftPulse,
  });

  drawGate25D(laneW + 8, gateY, laneW - 16, 58, {
    bgTop: "rgba(79, 70, 229, 0.9)",
    bgBottom: "rgba(37, 99, 235, 0.94)",
    border: "#93c5fd",
    textColor: "#ffffff",
    strokeText: "#1e1b4b",
    icon: "⚔️",
    mainText: `x${player.gateValue}`,
    subText: "GANDAKAN TEMBAKAN",
    progress: null,
    barColor: "#60a5fa",
    pulse: player.midPulse,
  });

  drawGate25D(laneW * 2 + 8, gateY, laneW - 16, 58, {
    bgTop: "rgba(251, 191, 36, 0.94)",
    bgBottom: "rgba(217, 119, 6, 0.96)",
    border: "#fef08a",
    textColor: "#fffbeb",
    strokeText: "#451a03",
    icon: "💣",
    mainText: `${player.cannonCharge}/${player.cannonMax}`,
    subText: "MERIAM BERAT",
    progress: player.cannonCharge / player.cannonMax,
    barColor: "#fef08a",
    pulse: player.rightPulse,
  });

  // ===== RENDER BOS (PIVOT DI KAKI + STOMP + BREATHING + DASH TRAIL) =====
  if (boss) {
    const activeSprite = boss.sprite && boss.sprite.complete && boss.sprite.naturalWidth > 0
      ? boss.sprite
      : sprites.bossRed;
    const size = boss.r * 2.95;
    const footY = boss.y + boss.r + 4;

    // Jejak bayangan pas bos nge-dash
    if (activeSprite.complete && activeSprite.naturalWidth > 0) {
      for (const tr of boss.dashTrail) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, tr.alpha);
        ctx.translate(tr.x, tr.y + boss.r + 4 - tr.lift);
        ctx.rotate(tr.tilt);
        ctx.drawImage(activeSprite, -size / 2, -size + 14, size, size);
        ctx.restore();
      }
    }

    // Bayangan tanah dinamis (mengecil pas terangkat, melebar pas napak/stomp)
    const shadowScale = 1 - boss.lift / (boss.hopHeight * 4.5) + boss.squash * 0.16;
    if (boss.aura) {
      ctx.fillStyle = boss.aura;
      ctx.beginPath();
      ctx.ellipse(boss.x, footY, boss.r * 1.15 * shadowScale, 15 * shadowScale, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.beginPath();
      ctx.ellipse(boss.x, footY, boss.r * 0.98 * shadowScale, 12 * shadowScale, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Transform dengan PIVOT DI KAKI (footY)
    const crouchAmt = boss.crouchTimer > 0 ? 0.14 : 0;
    const breath = Math.sin(animTime * 4.2) * 0.025;
    const jitterX = boss.crouchTimer > 0 ? (Math.random() - 0.5) * 6 : 0;

    const scaleX = 1 + boss.squash * 0.16 + crouchAmt + boss.spawnPop * 0.12 - breath * 0.6;
    const scaleY = 1 - boss.squash * 0.13 - crouchAmt + boss.spawnPop * 0.16 + breath;

    ctx.save();
    ctx.translate(boss.x + jitterX, footY - boss.recoilY - boss.lift);
    ctx.rotate(boss.tilt);
    ctx.scale(scaleX, scaleY);

    if (activeSprite.complete && activeSprite.naturalWidth > 0) {
      ctx.drawImage(activeSprite, -size / 2, -size + 14, size, size);
      if (boss.hitFlash > 0) {
        ctx.globalAlpha = boss.hitFlash * 0.5;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.ellipse(0, -size * 0.45, boss.r * 1.05, boss.r * 1.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    } else {
      ctx.fillStyle = boss.hitFlash > 0 ? "#fca5a5" : "#dc2626";
      ctx.beginPath();
      ctx.arc(0, -boss.r, boss.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Nama + Bar HP Bos
    const bw = 118;
    const barY = boss.y - boss.r - 34 - boss.lift * 0.5;
    ctx.font = "900 10px system-ui";
    ctx.textAlign = "center";
    ctx.strokeStyle = "rgba(0,0,0,0.9)";
    ctx.lineWidth = 3;
    ctx.strokeText(boss.name, boss.x, barY - 6);
    ctx.fillStyle = "#fef08a";
    ctx.fillText(boss.name, boss.x, barY - 6);

    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.roundRect(boss.x - bw / 2, barY, bw, 12, 6);
    ctx.fill();
    ctx.fillStyle = boss.type === "tank" ? "#f97316" : boss.type === "overlord" ? "#eab308" : "#ef4444";
    ctx.beginPath();
    ctx.roundRect(boss.x - bw / 2 + 1, barY + 1, (bw - 2) * Math.max(0, boss.hp / boss.maxHp), 10, 5);
    ctx.fill();
  }

  for (const e of enemies) {
    const bob = Math.sin(animTime * 12 + e.phase) * 2;
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath();
    ctx.ellipse(e.x, e.y + 13, 9, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    if (sprites.red.complete && sprites.red.naturalWidth > 0) {
      ctx.drawImage(sprites.red, e.x - 17, e.y - 17 + bob, 34, 34);
    } else {
      ctx.fillStyle = "#ef4444";
      ctx.beginPath();
      ctx.arc(e.x, e.y + bob, e.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  for (const b of projectiles) {
    const bob = Math.sin(animTime * 16 + b.phase) * 2;
    const spr = getSoldierSprite(b.tier);
    if (spr.complete && spr.naturalWidth > 0) {
      const s = b.tier === 3 ? 34 : b.tier === 2 ? 30 : 26;
      ctx.drawImage(spr, b.x - s / 2, b.y - s / 2 + bob, s, s);
    } else {
      ctx.fillStyle = b.tier === 3 ? "#facc15" : b.tier === 2 ? "#60a5fa" : "#38bdf8";
      ctx.beginPath();
      ctx.arc(b.x, b.y + bob, b.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  for (const s of shells) {
    const x = s.x + (s.tx - s.x) * s.progress;
    const y = s.y + (s.ty - s.y) * s.progress - Math.sin(s.progress * Math.PI) * 95;
    ctx.fillStyle = "#facc15";
    ctx.beginPath();
    ctx.arc(x, y, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff7ed";
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life * 2);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const squad = getSquadPositions();
  for (let i = 0; i < squad.length; i++) {
    const pos = squad[i];
    const st = TIER_STATS[pos.unit.tier];
    const pBob = Math.sin(animTime * 9 + i) * 1.8;

    if (st.aura) {
      ctx.fillStyle = st.aura;
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y + 15, st.size * 0.42, 7, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y + 16, 13, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const spr = getSoldierSprite(pos.unit.tier);
    if (spr.complete && spr.naturalWidth > 0) {
      const ps = squad.length > 10 ? st.size - 5 : st.size;
      ctx.drawImage(spr, pos.x - ps / 2, pos.y - ps / 2 + pBob, ps, ps);
    } else {
      ctx.fillStyle = pos.unit.tier === 3 ? "#facc15" : pos.unit.tier === 2 ? "#38bdf8" : "#2563eb";
      ctx.beginPath();
      ctx.arc(pos.x, pos.y + pBob, pos.unit.tier === 3 ? 16 : 12, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const hpNow = getTotalSquadHp();
  const hpMax = getTotalSquadMaxHp();
  ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
  ctx.beginPath();
  ctx.roundRect(player.x - 62, player.y + 28, 124, 22, 11);
  ctx.fill();
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = "#e0f2fe";
  ctx.font = "900 11px system-ui";
  ctx.textAlign = "center";
  ctx.fillText(`SQUAD ${player.units.length}/${MAX_SQUAD} • HP ${hpNow}/${hpMax}`, player.x, player.y + 43);

  ctx.textAlign = "center";
  ctx.font = "900 17px system-ui";
  for (const f of floatTexts) {
    ctx.globalAlpha = Math.max(0, f.life * 1.2);
    ctx.strokeStyle = "rgba(0,0,0,0.9)";
    ctx.lineWidth = 4;
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;

  if (flash > 0) {
    ctx.fillStyle = `rgba(255, 240, 180, ${flash})`;
    ctx.fillRect(0, 0, W, H);
  }
  if (hurtFlash > 0) {
    ctx.fillStyle = `rgba(239, 68, 68, ${hurtFlash})`;
    ctx.fillRect(0, 0, W, H);
  }

  ctx.restore();
}

function loop(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000 || 0);
  lastTime = now;
  update(dt);
  draw();
  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);