// GPU renderer for the player layer: the live camera picture and the silhouette.
// Everything here runs in one WebGL2 draw per frame so the main thread stays free.

const VERTEX = `#version 300 es
in vec2 corner;
out vec2 screenUv;
void main() {
  screenUv = corner * 0.5 + 0.5;
  screenUv.y = 1.0 - screenUv.y;
  gl_Position = vec4(corner, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 screenUv;
out vec4 outColor;

uniform sampler2D videoTexture;
uniform sampler2D maskTexture;
uniform vec4 frame;          // x, y, width, height of the camera picture in screen uv
uniform vec2 resolution;     // canvas pixels
uniform float time;
uniform float mode;          // 0 = silhouette, 1 = live
uniform float hasVideo;
uniform float hasMask;
uniform float pulse;         // 0..1 flash after a slice
uniform vec3 pulseColor;
uniform vec4 hands;          // two hand positions in screen uv (x1, y1, x2, y2)
uniform vec2 handPower;      // brightness of each hand light

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

float handLight(vec2 uv, vec2 hand, float power) {
  vec2 d = (uv - hand) * vec2(resolution.x / resolution.y, 1.0);
  return power * exp(-dot(d, d) * 90.0);
}

void main() {
  // Mirror so the player moves like a reflection.
  vec2 local = (screenUv - frame.xy) / frame.zw;
  vec2 cameraUv = vec2(1.0 - local.x, local.y);
  bool inside = all(greaterThanEqual(local, vec2(0.0))) && all(lessThanEqual(local, vec2(1.0)));

  float m = 0.0, near = 0.0, glow = 0.0, wide = 0.0;
  if (hasMask > 0.5 && inside) {
    // Four offset taps soften the upscaled mask edge into a clean curve.
    vec2 texel = 0.5 / vec2(textureSize(maskTexture, 0));
    float raw = texture(maskTexture, cameraUv + vec2(texel.x, texel.y)).r + texture(maskTexture, cameraUv + vec2(-texel.x, texel.y)).r
      + texture(maskTexture, cameraUv + vec2(texel.x, -texel.y)).r + texture(maskTexture, cameraUv - texel).r;
    m = smoothstep(0.36, 0.64, raw * 0.25);
    near = textureLod(maskTexture, cameraUv, 1.6).r;
    glow = textureLod(maskTexture, cameraUv, 3.4).r * 0.55 + textureLod(maskTexture, cameraUv, 4.6).r * 0.45;
    // Sample the aura a little below each pixel so light appears to rise off the body.
    vec2 rise = vec2(0.0, 0.035 + 0.02 * noise(vec2(screenUv.x * 9.0, time * 0.7)));
    wide = textureLod(maskTexture, cameraUv + rise, 5.6).r;
  }
  float rim = clamp(m * (1.0 - near) * 3.2, 0.0, 1.0);
  float lights = handLight(screenUv, hands.xy, handPower.x) + handLight(screenUv, hands.zw, handPower.y);

  vec3 cyan = vec3(0.37, 0.95, 0.92);
  vec3 violet = vec3(0.56, 0.42, 1.0);
  vec3 rimColor = mix(cyan, violet, 0.5 + 0.5 * sin(screenUv.y * 5.0 - time * 1.3 + screenUv.x * 2.0));
  rimColor = mix(rimColor, pulseColor, pulse * 0.75);

  if (mode < 0.5) {
    // Silhouette: a dark figure with a living light edge, rising energy, and lit hands.
    float edgeLine = clamp(m * (1.0 - smoothstep(0.55, 0.98, near)) * 2.4, 0.0, 1.0);
    float bands = smoothstep(0.7, 1.0, sin(screenUv.y * resolution.y * 0.42 + time * 7.0)) * 0.03;
    float current = noise(vec2(screenUv.x * 6.0 + time * 0.2, screenUv.y * 10.0 - time * 1.4));
    current = smoothstep(0.66, 0.96, current) * 0.25 * near;
    vec3 body = mix(vec3(0.012, 0.03, 0.05), vec3(0.02, 0.08, 0.11), 1.0 - screenUv.y);
    body += rimColor * (current + bands) + rimColor * lights * 1.1;
    body += mix(rimColor, vec3(1.0), 0.12) * edgeLine * (1.9 + pulse * 1.8);
    body += rimColor * rim * 0.6;

    // Outer light: a tight halo plus wisps that drift upward off the figure.
    float halo = clamp(glow - m, 0.0, 1.0);
    float wisps = noise(vec2(screenUv.x * 14.0, screenUv.y * 7.0 + time * 1.8)) * noise(vec2(screenUv.x * 5.0 - time * 0.3, screenUv.y * 3.0 + time * 0.9));
    float aura = clamp(wide - m, 0.0, 1.0) * (0.35 + wisps * 1.6);
    vec3 outer = rimColor * (halo * (0.95 + pulse * 1.4) + aura * (0.55 + pulse * 0.8)) + rimColor * lights * 0.6 * (1.0 - m);
    // Premultiplied: colour above alpha adds light over the arena behind.
    outColor = vec4(body * m + outer * (1.0 - m), m);
    return;
  }

  // Live camera: graded to sit inside the arena, with a soft edge light around the player.
  if (hasVideo < 0.5 || !inside) {
    outColor = vec4(0.0);
    return;
  }
  vec3 picture = texture(videoTexture, cameraUv).rgb;
  float luma = dot(picture, vec3(0.299, 0.587, 0.114));
  picture = mix(vec3(luma), picture, 1.08);
  picture = (picture - 0.5) * 1.08 + 0.5;
  picture *= vec3(0.94, 1.0, 1.04);
  float background = 1.0 - (hasMask > 0.5 ? smoothstep(0.2, 0.7, glow + m) : 0.0);
  picture *= 1.0 - background * 0.28;
  float edge = clamp(glow * (1.0 - m) * 1.6, 0.0, 1.0);
  vec3 color = picture + rimColor * (edge * (0.45 + pulse * 0.8) + rim * 0.35 + lights * 0.4);
  vec2 v = screenUv - 0.5;
  color *= 1.0 - dot(v, v) * 0.55;
  outColor = vec4(color, 1.0);
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader failed to compile: ${log}`);
  }
  return shader;
}

export class PlayerStage {
  static create(canvas) {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, desynchronized: true });
    if (!gl) return null;
    try {
      return new PlayerStage(canvas, gl);
    } catch (error) {
      console.error(error);
      return null;
    }
  }

  constructor(canvas, gl) {
    this.canvas = canvas;
    this.gl = gl;
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`Shader failed to link: ${gl.getProgramInfoLog(program)}`);
    }
    this.program = program;
    this.uniforms = {};
    for (const name of ['videoTexture', 'maskTexture', 'frame', 'resolution', 'time', 'mode', 'hasVideo',
      'hasMask', 'pulse', 'pulseColor', 'hands', 'handPower']) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }

    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, 'corner');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

    this.videoTexture = this.texture(gl.LINEAR);
    this.maskTexture = this.texture(gl.LINEAR_MIPMAP_LINEAR);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  }

  texture(minFilter) {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  uploadMask(pixels, width, height) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.maskTexture);
    if (this.maskWidth !== width || this.maskHeight !== height) {
      this.maskWidth = width;
      this.maskHeight = height;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, pixels);
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RED, gl.UNSIGNED_BYTE, pixels);
    }
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  resize(width, height, pixelRatio) {
    this.canvas.width = Math.max(1, Math.round(width * pixelRatio));
    this.canvas.height = Math.max(1, Math.round(height * pixelRatio));
  }

  clear() {
    const { gl } = this;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  draw({ mode, video, hasMask, frame, time, pulse, pulseColor, hands }) {
    const { gl, uniforms } = this;
    const live = mode === 'live';
    const hasVideo = live && video?.readyState >= 2 && video.videoWidth > 0;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!hasVideo && !hasMask) return;

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.videoTexture);
    if (hasVideo) {
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
      } catch {
        // A cross-origin or not-yet-decoded frame: keep the previous picture.
      }
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTexture);
    gl.uniform1i(uniforms.videoTexture, 0);
    gl.uniform1i(uniforms.maskTexture, 1);
    gl.uniform4f(uniforms.frame, frame.x, frame.y, frame.width, frame.height);
    gl.uniform2f(uniforms.resolution, this.canvas.width, this.canvas.height);
    gl.uniform1f(uniforms.time, time);
    gl.uniform1f(uniforms.mode, live ? 1 : 0);
    gl.uniform1f(uniforms.hasVideo, hasVideo ? 1 : 0);
    gl.uniform1f(uniforms.hasMask, hasMask && this.maskWidth ? 1 : 0);
    gl.uniform1f(uniforms.pulse, pulse);
    gl.uniform3f(uniforms.pulseColor, ...pulseColor);
    gl.uniform4f(uniforms.hands, hands[0], hands[1], hands[2], hands[3]);
    gl.uniform2f(uniforms.handPower, hands[4], hands[5]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
