import { AirSliceGame } from './game.js';
import { AirSliceVision } from './vision.js';
import { connectXiaomi, disconnectXiaomi } from './xiaomi.js';
import { connectLeaderboard, playerCount, recordOnDevice, submitSharedScore } from './leaderboard.js';
import { cleanPlayerName, scoreEntry } from './scores.mjs';

const $ = (id) => document.getElementById(id);
const arena = $('arena');
const source = $('source');
const playerNameField = $('playerName');
const board = $('leaderboard');
const viewButtons = [...document.querySelectorAll('[data-view]')];
const overlays = ['menu', 'setup', 'paused', 'results'];
const lifeMarkers = Array.from({ length: 3 }, () => {
  const marker = document.createElement('span');
  marker.className = 'life';
  marker.setAttribute('aria-hidden', 'true');
  $('lives').append(marker);
  return marker;
});

const preferences = {
  get(key, fallback) {
    try { return localStorage.getItem(`airslice:${key}`) ?? fallback; }
    catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(`airslice:${key}`, value); }
    catch { /* The game remains playable without storage. */ }
  },
};

let phase = 'menu';
let mode = preferences.get('view', 'silhouette') === 'live' ? 'live' : 'silhouette';
let input = 'webcam';
let muted = preferences.get('muted', 'false') === 'true';
let cameraRun;
let cameraVideo;
let countdownStart;
let countdownValue;
let pointer;
let lastSeen = 0;
let status = { state: 'idle', message: '' };
let impact = 0;
let lastImpactFrame = 0;
let playerName = cleanPlayerName(preferences.get('player', ''));
let played = false;
let resultNumber = 0;

const refreshBoard = connectLeaderboard({
  dialog: board,
  status: $('boardStatus'),
  rows: $('boardRows'),
  foot: $('boardFoot'),
  getPlayerName: () => playerName,
  openButtons: [$('openLeaderboard'), $('resultLeaderboard')],
  onOpen() {
    pauseRound();
    return played && input === 'pointer' ? 'pointer' : 'motion';
  },
});

const vision = new AirSliceVision($('player'), {
  onStatus(nextStatus) { status = nextStatus; },
});
const game = new AirSliceGame($('effects'), {
  onUpdate: updateHud,
  onEnd: finishRound,
  onSlice({ color, gold, combo }) {
    vision.flash(color, gold ? 1 : Math.min(1, 0.45 + combo * 0.08));
    impact = Math.min(1, impact + (gold ? 0.9 : 0.35 + Math.min(combo, 8) * 0.05));
  },
});
// Handy when checking performance from the browser console.
window.airslice = { game, vision };

function numberLabel(value) {
  return String(value).padStart(4, '0');
}

function updateHud(state) {
  $('score').textContent = numberLabel(state.score);
  $('best').textContent = numberLabel(state.best);
  const seconds = Math.max(0, Math.ceil(state.time));
  $('time').textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  for (const [index, marker] of lifeMarkers.entries()) {
    marker.classList.toggle('active', index < state.lives);
  }
  $('lives').setAttribute('aria-label', `${state.lives} ${state.lives === 1 ? 'life' : 'lives'}`);
  const combo = $('combo');
  const showCombo = state.combo >= 2 && phase === 'playing';
  if (showCombo && combo.dataset.value !== String(state.combo)) {
    combo.textContent = `${state.combo}× COMBO`;
    combo.dataset.value = String(state.combo);
    combo.classList.remove('bump');
    void combo.offsetWidth;
    combo.classList.add('bump');
  }
  if (!showCombo) combo.dataset.value = '';
  combo.hidden = !showCombo;
  arena.classList.toggle('frenzy', Boolean(state.frenzy) && phase === 'playing');
  arena.style.setProperty('--danger', state.lives === 1 && phase === 'playing' ? '1' : '0');
}

function showPhase(next) {
  phase = next;
  arena.dataset.phase = next;
  for (const id of overlays) $(id).hidden = id !== next;
  $('playTools').hidden = next !== 'playing';
  if (next !== 'playing') {
    $('combo').hidden = true;
    $('trackingNote').hidden = true;
  }
  source.disabled = next !== 'menu';
}

function setView(value) {
  mode = value;
  arena.dataset.mode = value;
  preferences.set('view', mode);
  for (const button of viewButtons) button.setAttribute('aria-pressed', String(button.dataset.view === mode));
}

function syncSound() {
  const button = $('sound');
  const label = muted ? 'Unmute sound' : 'Mute sound';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-pressed', String(muted));
}

function releaseCamera() {
  cameraRun?.abort();
  cameraRun = undefined;
  vision.stop();
  if (cameraVideo) disconnectXiaomi(cameraVideo);
  cameraVideo = undefined;
}

function backToMenu() {
  releaseCamera();
  pointer = undefined;
  countdownStart = undefined;
  game.stop();
  showPhase('menu');
  $('play').focus({ preventScroll: true });
}

function startCountdown() {
  guide = '';
  countdownStart = undefined;
  countdownValue = undefined;
  $('count').hidden = true;
  $('setupTitle').textContent = input === 'pointer' ? 'Get ready' : 'Get in frame';
  $('setupMessage').textContent = input === 'pointer'
    ? 'Hold and drag through the fruit.'
    : 'Step back until both hands fit in the frame.';
  showPhase('setup');
}

async function enterArena(nextInput) {
  if (phase !== 'menu') return;
  game.warmAudio();
  input = nextInput;
  arena.dataset.input = input;
  startCountdown();
  if (input === 'pointer') return;

  $('setupTitle').textContent = 'Starting camera';
  $('setupMessage').textContent = input === 'xiaomi' ? 'Connecting to the Xiaomi stream…' : 'Allow camera access when prompted.';
  const run = new AbortController();
  cameraRun = run;
  try {
    if (input === 'xiaomi') {
      const video = await connectXiaomi({ signal: run.signal });
      if (run.signal.aborted) {
        disconnectXiaomi(video);
        return;
      }
      cameraVideo = video;
    }
    const ready = await vision.start(cameraVideo ? { video: cameraVideo } : 'webcam');
    if (ready && cameraRun === run) startCountdown();
  } catch (error) {
    if (run.signal.aborted) return;
    releaseCamera();
    $('setupTitle').textContent = 'Camera unavailable';
    $('setupMessage').textContent = error.name === 'NotAllowedError'
      ? 'Allow camera access in your browser, or try pointer practice.'
      : (error.message || 'Try the device camera or pointer practice.');
  }
}

function beginRound(now) {
  played = true;
  lastSeen = now;
  pointer = undefined;
  showPhase('playing');
  game.start();
}

function finishRound(state) {
  const result = ++resultNumber;
  $('resultTitle').textContent = state.reason === 'lives' ? 'Out of lives' : 'Time’s up';
  const parts = [`${state.hits} ${state.hits === 1 ? 'fruit' : 'fruit'} sliced`];
  if (state.maxCombo > 1) parts.push(`best combo ×${state.maxCombo}`);
  $('resultDetail').textContent = parts.join(' · ');
  $('resultBest').hidden = !state.newBest;
  $('replayHint').hidden = input === 'pointer';
  $('resultScore').textContent = numberLabel(state.score);
  const scoreStatus = $('scoreStatus');
  scoreStatus.hidden = true;
  showPhase('results');
  $('replay').focus({ preventScroll: true });

  const entry = scoreEntry({ name: playerName, mode: input === 'pointer' ? 'pointer' : 'motion', score: state.score });
  if (!entry) return;
  const deviceRank = recordOnDevice(entry);
  const showRank = (board, note = '') => {
    if (phase !== 'results' || result !== resultNumber || !board?.player) return;
    const { rank, score } = board.player;
    const best = score > entry.score ? ` · your best ${score.toLocaleString()}` : '';
    scoreStatus.textContent = `Ranked #${rank} of ${playerCount(board.total)}${best}${note}`;
    scoreStatus.hidden = false;
  };
  const submission = submitSharedScore(entry);
  if (!submission) {
    showRank(deviceRank, ' on this browser');
    return;
  }
  submission.then((board) => {
    showRank(board);
    refreshBoard(entry.mode);
  }).catch(() => {
    if (phase !== 'results' || result !== resultNumber) return;
    scoreStatus.textContent = 'Shared scores unavailable. Score kept in this browser.';
    scoreStatus.hidden = false;
  });
}

function pauseRound() {
  if (phase !== 'playing') return;
  pointer = undefined;
  game.pause();
  showPhase('paused');
  $('resume').focus({ preventScroll: true });
}

function resumeRound() {
  if (phase !== 'paused') return;
  lastSeen = performance.now();
  showPhase('playing');
  game.resume();
}

function pointerPosition(event) {
  const rect = arena.getBoundingClientRect();
  return {
    id: 'pointer',
    x: event.clientX - rect.left - arena.clientLeft,
    y: event.clientY - rect.top - arena.clientTop,
  };
}

arena.addEventListener('pointerdown', (event) => {
  if (phase !== 'playing' || input !== 'pointer' || event.target.closest('button') || !event.isPrimary) return;
  event.preventDefault();
  pointer = pointerPosition(event);
  arena.setPointerCapture(event.pointerId);
});
arena.addEventListener('pointermove', (event) => {
  if (pointer && event.isPrimary) pointer = pointerPosition(event);
});
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  arena.addEventListener(event, () => { pointer = undefined; });
}

// Performance readout, toggled with the backquote key (`).
let stats;
let lastFrame = 0;
let renderFps = 0;
function showStats(now) {
  const gap = lastFrame ? now - lastFrame : 16.7;
  lastFrame = now;
  renderFps += (1000 / Math.max(1, gap) - renderFps) * 0.08;
  if (now - (stats.shown || 0) < 250) return;
  stats.shown = now;
  const v = vision.stats;
  const camera = input === 'pointer' ? 'pointer' : `${v.delegate} · track ${v.trackingFps.toFixed(0)} fps · ${v.inferenceMs.toFixed(1)} ms · capture→result ${v.latencyMs.toFixed(0)} ms`;
  stats.textContent = `draw ${renderFps.toFixed(0)} fps · ${camera}`;
}
function toggleStats() {
  if (stats) {
    stats.remove();
    stats = undefined;
    return;
  }
  stats = document.createElement('output');
  stats.className = 'stats';
  arena.append(stats);
  lastFrame = 0;
}

// Tell the player what the camera needs, live, instead of one fixed instruction.
let guide = '';
function guideSetup(hands, now) {
  const seen = now - vision.personSeen < 600;
  const next = !seen ? 'Step into view — the camera needs to see you.'
    : hands.length < 2 ? 'Raise both hands so the camera can find them.'
      : 'Hold still — starting…';
  const title = !seen ? 'Get in frame' : hands.length < 2 ? 'Show both hands' : 'Ready';
  if (next === guide) return;
  guide = next;
  $('setupTitle').textContent = title;
  $('setupMessage').textContent = next;
}

// Results screen: raise both hands above your head to play again, no laptop needed.
let replayHold = 0;
let lastGestureCheck = 0;
function watchReplayGesture(hands, now) {
  const gap = lastGestureCheck ? Math.min(100, now - lastGestureCheck) : 0;
  lastGestureCheck = now;
  const raised = hands.length === 2 && vision.headY !== undefined && hands.every((hand) => hand.y < vision.headY);
  replayHold = raised ? replayHold + gap : Math.max(0, replayHold - gap * 2);
  $('replay').style.setProperty('--hold', String(Math.min(1, replayHold / 1000)));
  if (replayHold >= 1000) {
    replayHold = 0;
    $('replay').style.setProperty('--hold', '0');
    $('replay').click();
  }
}

function drawFrame(now) {
  const hands = input === 'pointer' ? (pointer ? [pointer] : []) : vision.update(now);
  if (input !== 'pointer' && phase !== 'menu') vision.draw(mode, now);
  if (phase === 'setup' && input !== 'pointer' && vision.ready) guideSetup(hands, now);
  if (phase === 'results' && input !== 'pointer' && !board.open && !$('instructions').open) watchReplayGesture(hands, now);
  else replayHold = 0;
  if (phase === 'setup' && (input === 'pointer' || vision.ready)) {
    const inFrame = input === 'pointer' || hands.length >= 2;
    if (inFrame && !document.hidden) {
      countdownStart ??= now;
      const remaining = Math.max(0, 3 - Math.floor((now - countdownStart) / 1000));
      if (remaining === 0) beginRound(now);
      else if (remaining !== countdownValue) {
        countdownValue = remaining;
        $('count').hidden = false;
        $('count').textContent = remaining;
        $('count').classList.remove('tick');
        void $('count').offsetWidth;
        $('count').classList.add('tick');
        game.playSound('tick');
      }
    } else {
      countdownStart = undefined;
      countdownValue = undefined;
      $('count').hidden = true;
    }
  } else if (phase === 'setup' && status.state === 'loading') {
    $('setupMessage').textContent = status.message;
  }

  if (phase === 'playing') {
    if (hands.length > 0) lastSeen = now;
    const failed = input !== 'pointer' && status.state === 'error';
    const lost = input !== 'pointer' && now - lastSeen > 1300;
    $('trackingNote').hidden = !lost && !failed;
    if (failed) $('trackingNote').textContent = status.message;
    else if (lost) $('trackingNote').textContent = 'Step back into frame so both hands are visible.';
  }
  game.update(hands, now);
  game.draw(now);
  // The arena lights answer each slice, then settle.
  if (impact > 0.001 || lastImpactFrame) {
    impact *= Math.exp(-Math.min(0.1, (now - (lastImpactFrame || now)) / 1000) * 5);
    lastImpactFrame = impact > 0.001 ? now : 0;
    arena.style.setProperty('--impact', impact > 0.001 ? impact.toFixed(3) : '0');
  }
  if (stats) showStats(now);
  requestAnimationFrame(drawFrame);
}

playerNameField.value = playerName;
playerNameField.addEventListener('input', () => playerNameField.setCustomValidity(''));
$('playerForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const name = cleanPlayerName(playerNameField.value);
  if (!name) {
    playerNameField.setCustomValidity('Enter a player name with 1 to 24 characters.');
    playerNameField.reportValidity();
    return;
  }
  playerName = name;
  playerNameField.value = name;
  preferences.set('player', name);
  enterArena(event.submitter === $('practice') ? 'pointer' : source.value);
});
$('pause').addEventListener('click', pauseRound);
$('resume').addEventListener('click', resumeRound);
$('replay').addEventListener('click', () => {
  game.stop();
  game.warmAudio();
  startCountdown();
});
for (const id of ['cancelSetup', 'quit', 'resultBack']) $(id).addEventListener('click', backToMenu);
for (const button of viewButtons) button.addEventListener('click', () => setView(button.dataset.view));
source.addEventListener('change', () => preferences.set('source', source.value));
$('sound').addEventListener('click', () => {
  muted = !muted;
  game.setMuted(muted);
  preferences.set('muted', String(muted));
  syncSound();
});
$('fullscreen').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.querySelector('.cabinet').requestFullscreen();
  } catch { /* Full-screen is optional. */ }
});
document.addEventListener('fullscreenchange', () => {
  const label = document.fullscreenElement ? 'Exit full screen' : 'Full screen';
  $('fullscreen').title = label;
  $('fullscreen').setAttribute('aria-label', label);
});
$('how').addEventListener('click', () => {
  pauseRound();
  $('instructions').showModal();
});
document.addEventListener('keydown', (event) => {
  if (event.target === playerNameField || board.open || $('instructions').open || event.repeat) return;
  if (event.key === '`') toggleStats();
  if (event.key !== 'Escape') return;
  if (phase === 'playing') pauseRound();
  else if (phase === 'paused') resumeRound();
  else if (phase === 'setup') backToMenu();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseRound();
});
window.addEventListener('pagehide', () => {
  releaseCamera();
  pointer = undefined;
  game.stop();
  showPhase('menu');
});

new ResizeObserver(() => {
  const width = arena.clientWidth;
  const height = arena.clientHeight;
  vision.resize(width, height);
  game.resize(width, height);
}).observe(arena);

setView(mode);
syncSound();
if (muted) game.setMuted(true);
if (document.documentElement.hasAttribute('data-hosted')) source.querySelector('[value=xiaomi]').remove();
else if (preferences.get('source', 'webcam') === 'xiaomi') source.value = 'xiaomi';
game.stop();
requestAnimationFrame(drawFrame);
