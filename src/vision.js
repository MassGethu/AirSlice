import { PlayerStage } from './stage.js';

const VISION_BASE = new URL('../assets/vision/', import.meta.url);
const MODEL = new URL('pose_landmarker_lite.task', VISION_BASE).href;
// Pose landmark indices (MediaPipe BlazePose). "left" is the player's own left hand.
const HANDS = [
  { id: 'left', elbow: 13, wrist: 15, pinky: 17, index: 19 },
  { id: 'right', elbow: 14, wrist: 16, pinky: 18, index: 20 },
];
// Tracking runs on a reduced copy of each frame. The model works at 256 px internally,
// so this keeps accuracy while making the body mask cheap to read back.
const TRACK_WIDTH = 640;
// How far ahead of the last camera frame the blades are drawn, as a share of the measured delay.
const PREDICTION = 0.8;
const MAX_LEAD_MS = 90;
const HAND_TIMEOUT_MS = 170;

let filesetPromise;

async function loadFileset() {
  if (!filesetPromise) {
    filesetPromise = import(new URL('vision_bundle.mjs', VISION_BASE).href).then(async (module) => ({
      PoseLandmarker: module.PoseLandmarker,
      files: await module.FilesetResolver.forVisionTasks(new URL('wasm', VISION_BASE).href),
    })).catch((error) => {
      filesetPromise = undefined;
      throw error;
    });
  }
  return filesetPromise;
}

async function createLandmarker() {
  const { PoseLandmarker, files } = await loadFileset();
  const options = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL, delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.42,
    minPosePresenceConfidence: 0.45,
    minTrackingConfidence: 0.45,
    outputSegmentationMasks: true,
  });
  // The GPU path is about four times faster on Apple silicon; the CPU path is the safety net.
  try {
    return { landmarker: await PoseLandmarker.createFromOptions(files, options('GPU')), delegate: 'GPU' };
  } catch (error) {
    console.warn('GPU body tracking unavailable, using CPU.', error);
    return { landmarker: await PoseLandmarker.createFromOptions(files, options('CPU')), delegate: 'CPU' };
  }
}

// Preferred path: tracking in a background worker so GPU waits never stall the game.
function startWorker(signal) {
  return new Promise((resolve, reject) => {
    let worker;
    try {
      worker = new Worker(new URL('./tracker-worker.js', import.meta.url));
    } catch (error) {
      reject(error);
      return;
    }
    const timeout = setTimeout(() => fail(new Error('Body tracking took too long to load.')), 20000);
    const abort = () => fail(new DOMException('Camera startup cancelled', 'AbortError'));
    function settle() {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      worker.onmessage = null;
      worker.onerror = null;
    }
    function fail(error) {
      settle();
      worker.terminate();
      reject(error);
    }
    worker.onmessage = ({ data }) => {
      if (data.type === 'ready') {
        settle();
        resolve({ worker, delegate: data.delegate });
      } else if (data.type === 'error') {
        fail(new Error(data.message));
      }
    };
    worker.onerror = (event) => {
      event.preventDefault?.();
      fail(new Error(event.message || 'The body tracking worker failed.'));
    };
    signal.addEventListener('abort', abort, { once: true });
    worker.postMessage({
      type: 'init',
      bundle: new URL('vision_bundle.mjs', VISION_BASE).href,
      wasm: new URL('wasm', VISION_BASE).href,
      model: MODEL,
    });
  });
}

function boundedPlay(video, signal) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(new Error('The camera did not deliver a video frame.')), 12000);
    const abort = () => finish(new DOMException('Camera startup cancelled', 'AbortError'));
    const loaded = () => finish();
    function finish(error) {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      video.removeEventListener('loadeddata', loaded);
      if (error) reject(error);
      else resolve();
    }
    video.addEventListener('loadeddata', loaded, { once: true });
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) {
      abort();
      return;
    }
    if (video.readyState >= 2) {
      Promise.resolve(video.play()).then(loaded, finish);
      return;
    }
    Promise.resolve(video.play()).catch(finish);
  });
}

function cameraError(error) {
  const messages = {
    NotAllowedError: 'Camera access was blocked. Allow it in your browser and try again.',
    NotFoundError: 'No camera was found. Connect a camera or try pointer controls.',
    NotReadableError: 'The camera is busy. Close other camera apps and try again.',
    OverconstrainedError: 'The selected camera is unavailable. Choose another camera.',
    SecurityError: 'This video could not be read by the browser.',
  };
  return messages[error?.name] || error?.message || 'The camera could not start.';
}

// One Euro filter: steady when the hand is still, almost no lag when it moves fast.
export class HandFilter {
  constructor() {
    this.minCutoff = 1.4;
    // Tuned in a simulated 30 fps swing: about half the lag of no prediction, ~2 px of rest jitter.
    this.beta = 0.012;
    this.derivativeCutoff = 6;
    this.reset();
  }

  reset() {
    this.time = undefined;
    this.x = this.y = 0;
    this.vx = this.vy = 0;
  }

  static alpha(cutoff, dt) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  push(x, y, time) {
    if (this.time === undefined || time - this.time > HAND_TIMEOUT_MS * 1.5) {
      this.time = time;
      this.x = x;
      this.y = y;
      this.vx = this.vy = 0;
      return;
    }
    const dt = Math.max(1, time - this.time) / 1000;
    this.time = time;
    const rawVx = (x - this.x) / dt;
    const rawVy = (y - this.y) / dt;
    const derivativeAlpha = HandFilter.alpha(this.derivativeCutoff, dt);
    this.vx += derivativeAlpha * (rawVx - this.vx);
    this.vy += derivativeAlpha * (rawVy - this.vy);
    const cutoff = this.minCutoff + this.beta * Math.hypot(this.vx, this.vy);
    const alpha = HandFilter.alpha(cutoff, dt);
    this.x += alpha * (x - this.x);
    this.y += alpha * (y - this.y);
  }
}

export class AirSliceVision {
  constructor(canvas, { onStatus } = {}) {
    this.canvas = canvas;
    this.stage = PlayerStage.create(canvas);
    this.context = this.stage ? null : canvas.getContext('2d');
    this.onStatus = onStatus;
    this.trackCanvas = document.createElement('canvas');
    this.trackContext = this.trackCanvas.getContext('2d', { alpha: false, desynchronized: true });
    this.width = 0;
    this.height = 0;
    this.pixelRatio = 1;
    this.filters = new Map(HANDS.map(({ id }) => [id, new HandFilter()]));
    this.samples = new Map();
    this.hands = [];
    this.hasMask = false;
    this.mode = 'silhouette';
    this.state = 'idle';
    this.pulse = 0;
    this.pulseColor = [1, 0.8, 0.4];
    this.stats = { delegate: '—', trackingFps: 0, inferenceMs: 0, latencyMs: 0, frames: 0 };
    this.lastTimestamp = 0;
  }

  get ready() {
    return Boolean(this.video && (this.worker || this.landmarker) && this.video.readyState >= 2);
  }

  async start(source = 'webcam') {
    this.release();
    const controller = new AbortController();
    this.controller = controller;
    this.report('loading', 'Connecting to the camera…');

    try {
      if (source?.video) {
        this.video = source.video;
      } else {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Open AirSlice on localhost or HTTPS to use your camera.');
        }
        const deviceId = source?.deviceId || (source !== 'webcam' && typeof source === 'string' ? source : '');
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            // Ask for 60 fps: on cameras that support it, this halves capture delay.
            frameRate: { ideal: 60 },
            ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' }),
          },
        });
        if (controller.signal.aborted) {
          stream.getTracks().forEach((track) => track.stop());
          return false;
        }
        this.stream = stream;
        this.video = document.createElement('video');
        this.video.srcObject = stream;
      }

      this.video.muted = true;
      this.video.playsInline = true;
      await boundedPlay(this.video, controller.signal);
      if (controller.signal.aborted) return false;
      this.report('loading', 'Loading body tracking…');
      try {
        const { worker, delegate } = await startWorker(controller.signal);
        if (controller.signal.aborted) {
          worker.terminate();
          return false;
        }
        this.worker = worker;
        this.stats.delegate = `${delegate} worker`;
        worker.onmessage = ({ data }) => this.receive(worker, data);
      } catch (error) {
        if (controller.signal.aborted) return false;
        console.warn('Background tracking unavailable, tracking on the main thread.', error);
        const { landmarker, delegate } = await createLandmarker();
        if (controller.signal.aborted) {
          landmarker.close();
          return false;
        }
        this.landmarker = landmarker;
        this.stats.delegate = delegate;
      }
      this.watchFrames();
      this.report('ready', 'Camera connected');
      return true;
    } catch (error) {
      if (controller.signal.aborted) return false;
      this.release();
      const message = cameraError(error);
      this.report('error', message);
      throw new Error(message, { cause: error });
    }
  }

  // Run tracking exactly once per new camera frame, as soon as the frame arrives,
  // instead of polling on every screen refresh.
  watchFrames() {
    const video = this.video;
    if (!video?.requestVideoFrameCallback) return;
    const onFrame = (now, metadata) => {
      if (this.video !== video || !(this.worker || this.landmarker)) return;
      this.frameHandle = video.requestVideoFrameCallback(onFrame);
      if (this.worker) this.sendFrame(now, metadata);
      else this.track(now, metadata);
    };
    this.frameHandle = video.requestVideoFrameCallback(onFrame);
  }

  stop() {
    this.release();
    this.report('idle', 'Camera off');
    this.clear();
  }

  release() {
    this.controller?.abort();
    if (this.frameHandle !== undefined) this.video?.cancelVideoFrameCallback?.(this.frameHandle);
    this.frameHandle = undefined;
    this.stream?.getTracks().forEach((track) => track.stop());
    if (this.stream && this.video) {
      this.video.pause();
      this.video.srcObject = null;
    }
    this.landmarker?.close();
    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.postMessage({ type: 'close' });
      this.worker = undefined;
    }
    this.inFlight = 0;
    this.video = undefined;
    this.landmarker = undefined;
    this.stream = undefined;
    this.lastVideoTime = -1;
    this.lastResult = -Infinity;
    this.samples.clear();
    for (const filter of this.filters.values()) filter.reset();
    this.hands = [];
    this.headY = undefined;
    this.personSeen = -Infinity;
    this.hasMask = false;
    this.smoothMask = undefined;
    this.stats.trackingFps = 0;
  }

  report(state, message) {
    if (state === this.state && message === this.message) return;
    this.state = state;
    this.message = message;
    this.onStatus?.({ state, message });
  }

  resize(width, height) {
    this.width = Math.max(0, width);
    this.height = Math.max(0, height);
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    if (this.stage) {
      this.stage.resize(this.width, this.height, this.pixelRatio);
    } else {
      this.canvas.width = Math.max(1, Math.round(this.width * this.pixelRatio));
      this.canvas.height = Math.max(1, Math.round(this.height * this.pixelRatio));
      this.context.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
    }
  }

  clear() {
    if (this.stage) this.stage.clear();
    else this.context.clearRect(0, 0, this.width, this.height);
  }

  // The camera picture fills the arena (cropping the edges if the shapes differ).
  getVideoRect() {
    const scale = Math.max(this.width / this.video.videoWidth, this.height / this.video.videoHeight);
    const width = this.video.videoWidth * scale;
    const height = this.video.videoHeight * scale;
    return { x: (this.width - width) / 2, y: (this.height - height) / 2, width, height };
  }

  trackSize() {
    const scale = Math.min(1, TRACK_WIDTH / this.video.videoWidth);
    return [Math.round(this.video.videoWidth * scale), Math.round(this.video.videoHeight * scale)];
  }

  // When the frame was really captured, so blades can be projected ahead by the true delay.
  captureTime(now, metadata) {
    const captured = metadata.captureTime ?? metadata.receiveTime;
    const clock = performance.now();
    return captured <= clock && clock - captured < 1000 ? captured : Math.min(now, clock) - 25;
  }

  // Worker path: hand the worker a small copy of the frame. Only one frame is in flight at a
  // time, so a slow frame is skipped rather than queued (queuing would add delay).
  sendFrame(now, metadata = {}) {
    if (!this.ready || !this.width || !this.height) return;
    if (this.inFlight && performance.now() - this.inFlight < 1000) return;
    const video = this.video;
    const worker = this.worker;
    const captured = this.captureTime(now, metadata);
    const [width, height] = this.trackSize();
    this.inFlight = performance.now();
    createImageBitmap(video, { resizeWidth: width, resizeHeight: height, resizeQuality: 'low' }).then((bitmap) => {
      if (this.worker !== worker || this.video !== video) {
        bitmap.close();
        return;
      }
      worker.postMessage({ type: 'frame', bitmap, captured }, [bitmap]);
    }, () => {
      this.inFlight = 0;
    });
  }

  receive(worker, data) {
    if (worker !== this.worker) return;
    if (data.type === 'error') {
      console.error('Body tracking stopped:', data.message);
      this.release();
      this.report('error', 'Body tracking stopped. Go back to the menu and enter the arena again.');
      return;
    }
    if (data.type !== 'result') return;
    this.inFlight = 0;
    if (!this.video || !this.width) return;
    let person = null;
    if (data.person) {
      person = [];
      for (let n = 0; n < data.person.length; n += 3) {
        person.push({ x: data.person[n], y: data.person[n + 1], visibility: data.person[n + 2] });
      }
    }
    this.applyResult(person, data.mask, data.captured, data.inferenceMs);
  }

  applyResult(person, mask, captured, inferenceMs) {
    const rect = this.getVideoRect();
    if (person) {
      for (const hand of HANDS) this.sampleHand(hand, person, rect, captured);
      // Top of the head, for the "raise both hands" gesture.
      const nose = person[0];
      this.headY = nose?.visibility > 0.4 ? rect.y + nose.y * rect.height : undefined;
      this.personSeen = captured;
      this.report('tracking', this.samples.size ? 'Body tracking active' : 'Bring your hands into view');
    } else {
      this.report('searching', 'Step into view so the camera can see your body');
    }
    const finished = performance.now();
    // Hold the last body shape through a single missed frame instead of flickering.
    if (mask) {
      this.showMask(mask.bytes, mask.width, mask.height);
      this.maskSeen = finished;
    }
    this.hasMask = Boolean(mask) || finished - (this.maskSeen ?? -Infinity) < 250;
    const stats = this.stats;
    stats.inferenceMs += (inferenceMs - stats.inferenceMs) * 0.1;
    stats.latencyMs += (finished - captured - stats.latencyMs) * 0.1;
    if (this.lastResult > 0) {
      stats.trackingFps += (1000 / Math.max(1, finished - this.lastResult) - stats.trackingFps) * 0.1;
    }
    stats.frames += 1;
    this.lastResult = finished;
  }

  // Main-thread fallback: called with each new camera frame.
  track(now, metadata = {}) {
    if (!this.ready || !this.width || !this.height || !this.video.videoWidth) return;
    const [width, height] = this.trackSize();
    if (this.trackCanvas.width !== width || this.trackCanvas.height !== height) {
      this.trackCanvas.width = width;
      this.trackCanvas.height = height;
    }
    this.trackContext.drawImage(this.video, 0, 0, width, height);
    const captured = this.captureTime(now, metadata);
    const timestamp = Math.max(this.lastTimestamp + 1, performance.now());
    this.lastTimestamp = timestamp;
    const started = performance.now();
    let person = null;
    let mask = null;
    try {
      this.landmarker.detectForVideo(this.trackCanvas, timestamp, ({ landmarks, segmentationMasks }) => {
        person = landmarks[0] ?? null;
        const result = person && segmentationMasks?.[0];
        if (result) mask = { bytes: this.smoothMaskBytes(result), width: result.width, height: result.height };
      });
    } catch (error) {
      this.release();
      this.report('error', cameraError(error));
      return;
    }
    this.applyResult(person, mask, captured, performance.now() - started);
  }

  sampleHand({ id, elbow, wrist, pinky, index }, person, rect, captured) {
    const w = person[wrist];
    if (!w || w.visibility < 0.45) return;
    const e = person[elbow];
    const i = person[index];
    const p = person[pinky];
    // Centre of the hand, then pushed a little past it along the forearm like a short blade.
    let x = w.x;
    let y = w.y;
    if (i?.visibility > 0.4 && p?.visibility > 0.4) {
      x = (w.x + i.x + p.x) / 3;
      y = (w.y + i.y + p.y) / 3;
    }
    if (e?.visibility > 0.4) {
      const fx = (w.x - e.x) * rect.width;
      const fy = (w.y - e.y) * rect.height;
      const length = Math.hypot(fx, fy);
      if (length > 1) {
        const reach = Math.min(length * 0.3, Math.min(rect.width, rect.height) * 0.05);
        x += (fx / length) * reach / rect.width;
        y += (fy / length) * reach / rect.height;
      }
    }
    const screenX = rect.x + (1 - x) * rect.width;
    const screenY = rect.y + y * rect.height;
    const filter = this.filters.get(id);
    filter.push(screenX, screenY, captured);
    this.samples.set(id, { time: captured, confidence: w.visibility });
  }

  smoothMaskBytes(mask) {
    const values = mask.getAsFloat32Array();
    const count = mask.width * mask.height;
    if (!this.smoothMask || this.smoothMask.length !== count) {
      this.smoothMask = new Float32Array(values);
      this.maskBytes = new Uint8Array(count);
    }
    // Blend with the previous mask to calm edge flicker without a visible trail.
    const smooth = this.smoothMask;
    const bytes = this.maskBytes;
    for (let n = 0; n < count; n += 1) {
      const value = smooth[n] + (values[n] - smooth[n]) * 0.62;
      smooth[n] = value;
      bytes[n] = value * 255;
    }
    return bytes;
  }

  showMask(bytes, width, height) {
    if (this.stage) this.stage.uploadMask(bytes, width, height);
    else this.paintMaskFallback(bytes, width, height);
  }

  // Older browsers only: a flat silhouette drawn with the 2D canvas.
  paintMaskFallback(bytes, width, height) {
    this.maskCanvas ??= document.createElement('canvas');
    if (this.maskCanvas.width !== width || this.maskCanvas.height !== height) {
      this.maskCanvas.width = width;
      this.maskCanvas.height = height;
      this.maskImage = this.maskCanvas.getContext('2d').createImageData(width, height);
    }
    const pixels = this.maskImage.data;
    for (let n = 0; n < bytes.length; n += 1) {
      const o = n * 4;
      pixels[o] = 10;
      pixels[o + 1] = 40;
      pixels[o + 2] = 52;
      pixels[o + 3] = bytes[n] > 90 ? 255 : bytes[n] * 2;
    }
    this.maskCanvas.getContext('2d').putImageData(this.maskImage, 0, 0);
  }

  // Hand positions for this screen refresh: filtered, then projected ahead by the camera delay.
  update(now) {
    if (!this.ready || !this.width || !this.height || !this.video.videoWidth) return [];
    // Browsers without per-frame callbacks fall back to checking for a new frame each refresh.
    if (this.frameHandle === undefined && this.video.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = this.video.currentTime;
      if (this.worker) this.sendFrame(now);
      else this.track(now);
    }
    const hands = [];
    const reachLimit = Math.min(this.width, this.height) * 0.1;
    for (const [id, sample] of this.samples) {
      const age = now - sample.time;
      if (age > HAND_TIMEOUT_MS + 80) {
        this.samples.delete(id);
        continue;
      }
      const filter = this.filters.get(id);
      // Predict only for real motion, so a resting hand stays perfectly still.
      const speed = Math.hypot(filter.vx, filter.vy);
      const motion = Math.min(1, Math.max(0, (speed - 150) / 450));
      const lead = Math.min(MAX_LEAD_MS, Math.max(0, age)) * PREDICTION * motion / 1000;
      let dx = filter.vx * lead;
      let dy = filter.vy * lead;
      const distance = Math.hypot(dx, dy);
      if (distance > reachLimit) {
        dx *= reachLimit / distance;
        dy *= reachLimit / distance;
      }
      const x = filter.x + dx;
      const y = filter.y + dy;
      if (x < -20 || x > this.width + 20 || y < -20 || y > this.height + 20) continue;
      hands.push({ id, x, y, time: now, speed, confidence: sample.confidence });
    }
    if (this.state === 'tracking' && now - this.lastResult > 400) {
      this.report('searching', 'Waiting for a fresh camera frame');
      this.hasMask = false;
    }
    this.hands = hands;
    return hands;
  }

  flash(color = [1, 0.8, 0.4], strength = 1) {
    this.pulse = Math.max(this.pulse, strength);
    this.pulseColor = color;
  }

  draw(mode = 'silhouette', now = performance.now()) {
    this.mode = mode;
    const dt = this.lastDraw ? Math.min(0.1, (now - this.lastDraw) / 1000) : 0;
    this.lastDraw = now;
    this.pulse = Math.max(0, this.pulse - dt * 2.8);
    if (!this.video?.videoWidth || this.video.readyState < 2) {
      this.clear();
      return;
    }
    const rect = this.getVideoRect();
    if (!this.stage) {
      this.drawFallback(mode, rect);
      return;
    }
    const lights = [0.5, 0.5, 0.5, 0.5, 0, 0];
    for (const hand of this.hands) {
      const slot = hand.id === 'left' ? 0 : 1;
      lights[slot * 2] = hand.x / this.width;
      lights[slot * 2 + 1] = hand.y / this.height;
      lights[4 + slot] = Math.min(1, 0.35 + hand.speed / (Math.min(this.width, this.height) * 3));
    }
    this.stage.draw({
      mode,
      video: this.video,
      hasMask: this.hasMask,
      frame: { x: rect.x / this.width, y: rect.y / this.height, width: rect.width / this.width, height: rect.height / this.height },
      time: now / 1000,
      pulse: this.pulse,
      pulseColor: this.pulseColor,
      hands: lights,
    });
  }

  drawFallback(mode, rect) {
    const context = this.context;
    context.clearRect(0, 0, this.width, this.height);
    if (mode !== 'live' && !this.hasMask) return;
    context.save();
    context.translate(this.width, 0);
    context.scale(-1, 1);
    const x = this.width - rect.x - rect.width;
    context.drawImage(mode === 'live' ? this.video : this.maskCanvas, x, rect.y, rect.width, rect.height);
    context.restore();
  }
}
