const playerTag = 'airslice-camera-player';
const sessions = new WeakMap();

async function startBridge(signal) {
  const response = await fetch('/api/xiaomi/start', { method: 'POST', signal });
  const status = await response.json();
  if (!status.running) throw new Error(status.error || 'Could not open the Xiaomi bridge.');
  if (!status.configured) throw new Error('The airslice-xiaomi stream is missing from go2rtc.');
}

export async function connectXiaomi({ signal } = {}) {
  await startBridge(signal);
  const { VideoRTC } = await import('/api/xiaomi/player.js');
  signal?.throwIfAborted();
  if (!customElements.get(playerTag)) {
    customElements.define(playerTag, class extends VideoRTC {});
  }

  const player = document.createElement(playerTag);
  // WebRTC carries frames with almost no buffering; the player switches to it as soon as it
  // connects and stays on MSE (a few hundred ms more delay) if WebRTC cannot connect.
  player.mode = 'webrtc,mse';
  player.media = 'video';
  player.background = true;
  player.style.cssText = 'position:fixed;left:-20px;top:0;width:1px;height:1px;pointer-events:none;opacity:0';
  player.setAttribute('aria-hidden', 'true');
  document.body.append(player);

  const video = player.video;
  video.muted = true;
  video.controls = false;
  sessions.set(video, player);

  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => settle(new Error(
        'The Xiaomi camera did not send video. Check the camera connection and try again.'
      )), 14000);
      const onPlaying = () => settle();
      const onError = () => settle(new Error('This browser could not decode the Xiaomi video.'));
      const onAbort = () => settle(signal.reason);

      function settle(error) {
        clearTimeout(timeout);
        video.removeEventListener('loadeddata', onPlaying);
        video.removeEventListener('error', onError);
        signal?.removeEventListener('abort', onAbort);
        if (error) reject(error);
        else resolve();
      }

      video.addEventListener('loadeddata', onPlaying, { once: true });
      video.addEventListener('error', onError, { once: true });
      signal?.addEventListener('abort', onAbort, { once: true });
      player.src = '/api/xiaomi/ws';
    });
    return video;
  } catch (error) {
    disconnectXiaomi(video);
    throw error;
  }
}

export function disconnectXiaomi(video) {
  const player = sessions.get(video);
  if (!player) return;
  sessions.delete(video);
  clearTimeout(player.reconnectTID);
  clearTimeout(player.disconnectTID);
  if (player.video.src.startsWith('blob:')) URL.revokeObjectURL(player.video.src);
  player.ondisconnect();
  player.remove();
}
