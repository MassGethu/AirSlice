// Body tracking off the main thread. MediaPipe waits for the GPU after each frame;
// doing that here keeps the game drawing at full speed while the camera is processed.
// This is a classic worker (not a module) because MediaPipe loads its runtime with importScripts.

let landmarker;
let timestamp = 0;
let smooth;
let bytes;

async function init({ bundle, wasm, model }) {
  const { FilesetResolver, PoseLandmarker } = await import(bundle);
  const files = await FilesetResolver.forVisionTasks(wasm);
  const options = (delegate) => ({
    baseOptions: { modelAssetPath: model, delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.42,
    minPosePresenceConfidence: 0.45,
    minTrackingConfidence: 0.45,
    outputSegmentationMasks: true,
  });
  try {
    landmarker = await PoseLandmarker.createFromOptions(files, options('GPU'));
    return 'GPU';
  } catch (error) {
    landmarker = await PoseLandmarker.createFromOptions(files, options('CPU'));
    return 'CPU';
  }
}

function track({ bitmap, captured }) {
  const started = performance.now();
  timestamp = Math.max(timestamp + 1, started);
  let message = { type: 'result', captured, person: null, mask: null };
  const transfer = [];
  try {
    landmarker.detectForVideo(bitmap, timestamp, ({ landmarks, segmentationMasks }) => {
      const person = landmarks[0];
      if (!person) return;
      const points = new Float32Array(person.length * 3);
      person.forEach((point, index) => {
        points[index * 3] = point.x;
        points[index * 3 + 1] = point.y;
        points[index * 3 + 2] = point.visibility ?? 0;
      });
      message.person = points;
      transfer.push(points.buffer);
      const mask = segmentationMasks?.[0];
      if (!mask) return;
      const values = mask.getAsFloat32Array();
      const count = mask.width * mask.height;
      if (!smooth || smooth.length !== count) smooth = new Float32Array(values);
      // Blend with the previous mask to calm edge flicker without a visible trail.
      bytes = new Uint8Array(count);
      for (let n = 0; n < count; n += 1) {
        const value = smooth[n] + (values[n] - smooth[n]) * 0.62;
        smooth[n] = value;
        bytes[n] = value * 255;
      }
      message.mask = { bytes, width: mask.width, height: mask.height };
      transfer.push(bytes.buffer);
    });
  } catch (error) {
    message = { type: 'error', message: error?.message || String(error) };
  } finally {
    bitmap.close();
  }
  message.inferenceMs = performance.now() - started;
  self.postMessage(message, transfer);
}

self.onmessage = async ({ data }) => {
  if (data.type === 'init') {
    try {
      const delegate = await init(data);
      self.postMessage({ type: 'ready', delegate });
    } catch (error) {
      self.postMessage({ type: 'error', message: error?.message || String(error) });
    }
  } else if (data.type === 'frame') {
    if (!landmarker) {
      data.bitmap.close();
      self.postMessage({ type: 'result', captured: data.captured, person: null, mask: null, inferenceMs: 0 });
      return;
    }
    track(data);
  } else if (data.type === 'close') {
    landmarker?.close();
    landmarker = undefined;
    self.close();
  }
};
