# AirSlice project details

AirSlice is a full-body fruit-slicing arcade game. Enter a nickname, choose Silhouette or Live Camera, step into frame, then swing either hand through the fruit. Each round lasts up to 60 seconds and starts with three lives.

## Run locally

From this directory, run `node server.mjs` and open <http://127.0.0.1:4173/> in Chrome. If AirSlice is already running there, open the link directly.

- **Device camera** opens the browser’s camera prompt. Body tracking and silhouette rendering use the bundled MediaPipe assets.
- **Xiaomi camera** uses the existing local go2rtc configuration and its `airslice-xiaomi` stream. AirSlice starts the bridge when you select this input and enter the arena. It tries WebRTC first (lowest delay) and falls back to MSE.
- **Practice with pointer** runs without a camera. Hold and sweep across fruit. Use **Esc** to pause or resume.

The saved nickname, device scores, and view settings stay in the browser. The game and its camera endpoints listen on loopback.

The bundled MediaPipe runtime and pose model are in `assets/vision`, alongside their license.

## Leaderboards and hosting

Completed rounds with a positive score count toward the leaderboards. Motion and pointer play each show the ten highest scores, with one best score per nickname. The HUD's Best still shows the browser's existing best score.

The [Netlify deployment](https://airslice-2c7f5ab8.netlify.app/) shares rankings across players and devices using Netlify Blobs. The static GitHub Pages build keeps rankings in each browser. Hosted builds support the device camera and pointer play. Xiaomi camera support uses the local server.

Run `npm install` and `npm run build` to build the Netlify version. Netlify uses `netlify.toml` to publish `dist/netlify` and bundle the leaderboard API. Run `node hosting/build.mjs pages` for the static Pages build in `dist/pages`.

## Playing

- Raise both hands to start the countdown. Each hand has its own blade colour: cyan for your left, orange for your right.
- Slicing two or more fruit in one swing earns a bonus. Golden fruit are worth more and never cost a life.
- Avoid lit bombs. Slicing one takes away up to 30 points, breaks your combo, and costs a life. The round ends when you run out of lives.
- The last eight seconds are **Frenzy**: more fruit, and misses are free.
- After a round, raise both hands above your head for a second to play again without touching the laptop.

## How the camera pipeline works

1. Each new camera frame (`requestVideoFrameCallback`) is shrunk to 640 px wide and sent to a background worker (`src/tracker-worker.js`).
2. The worker runs MediaPipe pose tracking on the GPU and sends back body landmarks and the body mask. Doing this off the main thread means the game never waits for tracking.
3. `src/vision.js` smooths each hand with a One Euro filter and projects it slightly ahead by the measured camera delay, so the blade keeps up with fast swings.
4. `src/stage.js` draws the player layer in one WebGL pass: the silhouette (edge light, rising aura, lit hands, slice flashes) or the graded live picture.
5. `src/game.js` handles fruit, slicing, effects and sound on a 2D canvas above it.

Press the backquote key (`` ` ``) during play to show a performance readout: draw rate, tracking rate, tracking time per frame, and the delay from camera capture to tracking result.
