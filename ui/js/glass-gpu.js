// @ts-check

/** Samples in a bend profile. */
const LUT = 64;
/** Most tabs the lens can magnify. */
const CELLS = 8;

const VS = `#version 300 es
in vec2 aPos;
uniform vec4 uRect;
uniform vec2 uView;
void main() {
  vec2 p = uRect.xy - 1.0 + aPos * (uRect.zw + 2.0);
  vec2 c = p / uView * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec4 uRect;
uniform vec2 uView;
uniform float uRadius;
uniform float uDepth;
uniform float uPull;
uniform float uCap;
uniform float uRim;
uniform float uScale;
uniform float uAlpha;
uniform vec4 uImg;
uniform float uBright;
uniform vec4 uTint;
uniform vec4 uFrost;
out vec4 o;

float sdf(vec2 p, vec2 h, float r) {
  vec2 q = abs(p) - h + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
/* How far p is inside a continuous corner, and the way out of it in dir.
   The corner is round where the side is too short for its full reach. */
float inside(vec2 p, vec2 h, float r, out vec2 dir) {
  const float REACH = 1.528665;
  float reach = REACH * r;
  vec2 side = abs(p) - h;
  vec2 rounded = clamp((REACH - h / r) / (REACH - 1.0), 0.0, 1.0);
  float turn = mix(reach, r, max(rounded.x, rounded.y));

  vec2 away = max(side + turn, 0.0);
  if (away.x + away.y <= 0.0) away = side.x > side.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  dir = normalize(away) * sign(p);

  vec2 u = max(side / reach + 1.0, 0.0);
  float len = length(u);
  float t = min(u.x, u.y) / max(max(u.x, u.y), 1e-5);
  float bulge = (((-0.926054 * t + 3.15601) * t - 3.64122) * t + 1.26803) * t + 0.268531;
  float smoothed = reach * (len - 1.0 / (1.0 - bulge * t * t * min(len, 1.0)));
  float circle = length(max(side + r, 0.0)) - r;
  float along = u.x > u.y ? min(1.5 - t, 1.0) : max(t - 0.5, 0.0);
  float edge = mix(smoothed, circle, mix(rounded.x, rounded.y, along));
  return -edge - min(max(side.x, side.y) + turn, 0.0);
}
vec3 wall(vec2 p) {
  vec3 c = texture(uTex, (p - uImg.xy) / uImg.zw).rgb * uBright;
  return mix(c, uTint.rgb, uTint.a);
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y);
  vec2 h = uRect.zw * 0.5;
  vec2 l = p - uRect.xy - h;
  float r = clamp(uRadius, 0.0, min(h.x, h.y));
  float edge = sdf(l, h, r);
  float cover = clamp(0.5 - edge, 0.0, 1.0);
  if (cover <= 0.0) discard;
  vec2 from = p;
  if (edge > -1.25 * uDepth) {
    vec2 dir;
    float t = clamp(inside(l, h, max(r, 1.0), dir) / uDepth, 0.0, 1.0);
    from -= dir * min(uPull * (1.0 - sqrt((2.0 - t) * t)), uCap);
  }
  vec3 col = wall(from);
  if (uRim > 0.0) {
    vec2 s = max(abs(l) - h + r, 0.0);
    vec2 n = s / max(length(s), 0.001);
    float e = max(-edge, 0.0) / uScale;
    col *= 1.0 - 0.65 * n.x * n.x * max(1.0 - e / 0.8, 0.0);
    float fade = max(1.0 - e / 8.0, 0.0);
    col += uRim * n.y * n.y * (0.353 * max(1.0 - e / 1.2, 0.0) + 0.086 * fade * fade);
  }
  col = mix(col, uFrost.rgb, uFrost.a);
  float k = cover * uAlpha;
  o = vec4(col * k, k);
}`;

const BLUR_VS = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos;
  gl_Position = vec4(aPos * 2.0 - 1.0, 0.0, 1.0);
}`;

const BLUR_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uStep;
uniform float uSigma;
in vec2 vUv;
out vec4 o;
void main() {
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = -40; i <= 40; i++) {
    float x = float(i);
    if (abs(x) > 3.0 * uSigma) continue;
    float w = exp(-0.5 * x * x / (uSigma * uSigma));
    sum += texture(uTex, vUv + uStep * x) * w;
    total += w;
  }
  o = sum / total;
}`;

/** A glass edge, in points. A point at the edge shows the wallpaper `pull`
    further in, down to none at `depth`. Both shrink with a surface whose shorter
    side is under `side`. `rim` is the light on the top and bottom edges.
    @typedef {{ pull: number, depth: number, side: number, rim?: number }} GlassShape */

/** Measured on an iPhone. `surface` is every glass without a kind.
    @satisfies {Record<string, GlassShape>} */
const SHAPES = {
  surface: { pull: 60, depth: 20, side: 110 },
  tile: { pull: 48, depth: 20, side: 75, rim: 1.2 },
  plate: { pull: 41.7, depth: 9.5, side: 75 },
  pill: { pull: 13.9, depth: 6.3, side: 30 },
};
/** The control lens's bend. */
const SLAB = { bezel: 0.2535, base: 0.2488, rise: 0.3226 };
const IOR = 1.5;
export const MAX_SCALE = 2;
const squircle = (/** @type {number} */ x) => (1 - (1 - x) ** 4) ** 0.25;
/** @type {Map<number, Float32Array>} */
const profiles = new Map();
/** @param {number} bend */
export function slabProfile(bend) {
  let out = profiles.get(bend);
  if (out) return out;
  out = new Float32Array(LUT);
  const thick = bend / 0.9;
  const e = 1e-4;
  for (let i = 0; i < LUT - 1; i++) {
    const x = Math.max(i, 0.5) / (LUT - 1);
    const slope = (SLAB.rise * thick * (squircle(Math.min(x + e, 1)) - squircle(x))) / (e * SLAB.bezel);
    const a = Math.atan(slope);
    out[i] = (SLAB.base + SLAB.rise * squircle(x)) * thick * Math.tan(a - Math.asin(Math.sin(a) / IOR));
  }
  profiles.set(bend, out);
  return out;
}

/** The bend strength the shapes were measured at. */
const BEND = 0.9;
/** The edge of a glass whose shorter side is `short`, in points.
    @param {GlassItem['kind']} kind @param {number} short @param {number} bend */
export function edgeOf(kind, short, bend) {
  const { pull, depth, side, rim = 0 } = /** @type {GlassShape} */ (SHAPES[kind ?? 'surface']);
  const fit = Math.min(1, short / side);
  return { pull: (pull * fit * bend) / BEND, depth: depth * fit, rim };
}

/** @typedef {{ bend: number, dispersion: number, brightness: number, tint: number[], frost: number[] }} GlassLook */
/** @typedef {{ rect: { left: number, top: number, width: number, height: number }, radius: number, alpha: number, kind?: Exclude<keyof typeof SHAPES, 'surface'> }} GlassItem */

/** @param {WebGL2RenderingContext} gl @param {string} vs @param {string} fs */
function startCompile(gl, vs, fs) {
  const program = gl.createProgram();
  /** @type {WebGLShader[]} */
  const shaders = [];
  for (const [type, src] of /** @type {[number, string][]} */ ([
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ])) {
    const shader = gl.createShader(type);
    if (!shader) continue;
    shaders.push(shader);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return { program, shaders };
}

/** Returns null when the compile failed.
    @param {WebGL2RenderingContext} gl @param {ReturnType<typeof startCompile>} started */
function finishCompile(gl, { program, shaders }) {
  const fail = (/** @type {string} */ why) => {
    console.warn('[glass] shader failed:', why);
    for (const sh of shaders) gl.deleteShader(sh);
    gl.deleteProgram(program);
    return null;
  };
  if (shaders.length !== 2) return fail('no shader object');
  for (const sh of shaders)
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return fail(gl.getShaderInfoLog(sh) ?? 'compile');
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return fail(gl.getProgramInfoLog(program) ?? 'link');
  for (const sh of shaders) {
    gl.detachShader(program, sh);
    gl.deleteShader(sh);
  }
  /** @type {Record<string, WebGLUniformLocation|null>} */
  const u = {};
  const n = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(program, i);
    if (info) u[info.name] = gl.getUniformLocation(program, info.name);
  }
  return { program, u, aPos: gl.getAttribLocation(program, 'aPos') };
}

/** @param {WebGL2RenderingContext} gl */
function unitQuad(gl) {
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  return quad;
}

/** Leaves the new texture bound. @param {WebGL2RenderingContext} gl */
function linearTexture(gl) {
  const t = /** @type {WebGLTexture} */ (gl.createTexture());
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

/** @param {WebGL2RenderingContext} gl */
function setUp(gl) {
  const mainStarted = startCompile(gl, VS, FS);
  const quad = unitQuad(gl);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  /** @type {ReturnType<typeof finishCompile>|undefined} */
  let main;
  return {
    get main() {
      if (main === undefined) main = finishCompile(gl, mainStarted);
      return main;
    },
    quad,
    /** @type {number} */
    maxSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    /** @type {ReturnType<typeof startCompile>|null} */
    blurStarted: null,
    /** @type {ReturnType<typeof finishCompile>|undefined} */
    blur: undefined,
  };
}

/** Returns null without WebGL2 or a compiled shader. */
export function createGlassContext() {
  const off = new OffscreenCanvas(1, 1);
  const gl = /** @type {WebGL2RenderingContext|null} */ (
    off.getContext('webgl2', { premultipliedAlpha: true, antialias: false, alpha: true, powerPreference: 'low-power' })
  );
  if (!gl) return null;
  let s = setUp(gl);
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  /** @type {Map<ImageBitmap, { tex: WebGLTexture, users: number }>} */
  const pictures = new Map();
  /** @type {Set<HTMLCanvasElement>} */
  const views = new Set();

  off.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    pictures.clear();
    for (const v of views) v.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  });
  off.addEventListener('webglcontextrestored', () => {
    s = setUp(gl);
    const was = [...views];
    views.clear();
    if (s.main) for (const v of was) v.dispatchEvent(new Event('webglcontextrestored'));
  });

  /** @param {number} w @param {number} h @param {TexImageSource|null} src */
  const texture = (w, h, src) => {
    const t = linearTexture(gl);
    if (src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    return t;
  };

  /** Returns null when the GPU refused the bitmap.
      @param {ImageBitmap} bitmap */
  const hold = bitmap => {
    const have = pictures.get(bitmap);
    if (have) {
      have.users++;
      return have.tex;
    }
    gl.getError();
    const tex = texture(0, 0, bitmap);
    if (gl.getError() !== gl.NO_ERROR) {
      gl.deleteTexture(tex);
      return null;
    }
    pictures.set(bitmap, { tex, users: 1 });
    return tex;
  };

  /** @param {ImageBitmap} bitmap */
  const letGo = bitmap => {
    const have = pictures.get(bitmap);
    if (!have || --have.users > 0) return;
    gl.deleteTexture(have.tex);
    pictures.delete(bitmap);
  };

  /** Whether the blur shader is ready to use without a wait. The first call starts its compile. */
  const blurReady = () => {
    if (s.blur !== undefined) return true;
    if (!s.blurStarted) {
      s.blurStarted = startCompile(gl, BLUR_VS, BLUR_FS);
      return false;
    }
    return !parallel || gl.getProgramParameter(s.blurStarted.program, parallel.COMPLETION_STATUS_KHR) !== false;
  };

  /** Returns null without the blur shader.
      @param {WebGLTexture} src @param {number} w @param {number} h @param {number} sigma */
  const blurred = (src, w, h, sigma) => {
    if (s.blur === undefined) s.blur = finishCompile(gl, s.blurStarted ?? startCompile(gl, BLUR_VS, BLUR_FS));
    const prog = s.blur;
    if (!prog) return null;
    const bw = Math.max(1, Math.round(w / 4));
    const bh = Math.max(1, Math.round(h / 4));
    const a = texture(bw, bh, null);
    const b = texture(bw, bh, null);
    const fb = gl.createFramebuffer();
    gl.useProgram(prog.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, s.quad);
    gl.enableVertexAttribArray(prog.aPos);
    gl.vertexAttribPointer(prog.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.BLEND);
    for (const [from, to, step, sg] of /** @type {[WebGLTexture, WebGLTexture, number[], number][]} */ ([
      [src, a, [0, 0], 0.5],
      [a, b, [1 / bw, 0], sigma / 4],
      [b, a, [0, 1 / bh], sigma / 4],
    ])) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, to, 0);
      gl.viewport(0, 0, bw, bh);
      gl.bindTexture(gl.TEXTURE_2D, from);
      gl.uniform2f(prog.u.uStep, step[0], step[1]);
      gl.uniform1f(prog.u.uSigma, Math.max(0.5, sg));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.enable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    gl.deleteTexture(b);
    return a;
  };

  /** A glass layer drawn into `canvas`. Null after the context was lost and not restored.
      @param {HTMLCanvasElement} canvas @param {{ blur?: boolean }} [options] */
  function layer(canvas, options = {}) {
    if (gl.isContextLost()) return null;
    const out = canvas.getContext('bitmaprenderer');
    if (!out) return null;
    views.add(canvas);
    /** @type {WebGLTexture|null} */
    let tex = null;
    /** The shared upload this layer draws, when it draws one unblurred. @type {ImageBitmap|null} */
    let shared = null;
    let img = [0, 0, 1, 1];
    let scale = 1;
    let origin = [0, 0];

    const drop = () => {
      if (shared) letGo(shared);
      else if (tex) gl.deleteTexture(tex);
      tex = null;
      shared = null;
    };

    return {
      maxSize: s.maxSize,
      blurReady,
      /** Returns false when the GPU refused the picture. Sampling it would paint black.
          @param {ImageBitmap|null} bitmap @param {number[]} box wallpaper box in CSS px: x, y, w, h @param {number} blurPx
          @returns {boolean} */
      setWallpaper(bitmap, box, blurPx) {
        drop();
        if (!bitmap) return true;
        if (!s.main) return false;
        if (bitmap.width > s.maxSize || bitmap.height > s.maxSize) return false;
        const src = hold(bitmap);
        if (!src) return false;
        const soft =
          options.blur && blurPx > 0
            ? blurred(src, bitmap.width, bitmap.height, (blurPx * bitmap.width) / box[2])
            : null;
        if (soft) {
          letGo(bitmap);
          tex = soft;
        } else {
          tex = src;
          shared = bitmap;
        }
        img = box;
        return true;
      },
      /** Moves the wallpaper without a new upload. @param {number[]} box wallpaper box in CSS px: x, y, w, h */
      setBox(box) {
        img = box;
      },
      /** @param {number} width @param {number} height @param {number} [x] @param {number} [y] CSS px */
      resize(width, height, x = 0, y = 0) {
        scale = Math.min(globalThis.devicePixelRatio || 1, MAX_SCALE, s.maxSize / Math.max(width, height, 1));
        origin = [x, y];
        const w = Math.max(1, Math.round(width * scale));
        const h = Math.max(1, Math.round(height * scale));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
          out.transferFromImageBitmap(null);
        }
        if (w * h === 1) {
          off.width = 1;
          off.height = 1;
        }
      },
      /** @param {GlassItem[]} items @param {GlassLook} look */
      draw(items, look) {
        if (gl.isContextLost()) return;
        if (off.width !== canvas.width) off.width = canvas.width;
        if (off.height !== canvas.height) off.height = canvas.height;
        gl.viewport(0, 0, off.width, off.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        const main = s.main;
        if (tex && main && items.length) {
          const u = main.u;
          gl.useProgram(main.program);
          gl.bindBuffer(gl.ARRAY_BUFFER, s.quad);
          gl.enableVertexAttribArray(main.aPos);
          gl.vertexAttribPointer(main.aPos, 2, gl.FLOAT, false, 0, 0);
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.uniform2f(u.uView, off.width, off.height);
          const k = scale;
          const [ox, oy] = origin;
          gl.uniform4f(u.uImg, (img[0] - ox) * k, (img[1] - oy) * k, img[2] * k, img[3] * k);
          gl.uniform1f(u.uBright, look.brightness);
          gl.uniform4f(u.uTint, look.tint[0], look.tint[1], look.tint[2], look.tint[3]);
          gl.uniform4f(u.uFrost, look.frost[0], look.frost[1], look.frost[2], look.frost[3]);
          gl.uniform1f(u.uScale, k);
          for (const it of items) {
            const { left, top, width, height } = it.rect;
            const short = Math.min(width, height);
            const edge = edgeOf(it.kind, short, look.bend);
            gl.uniform4f(u.uRect, (left - ox) * k, (top - oy) * k, width * k, height * k);
            gl.uniform1f(u.uRadius, it.radius * k);
            gl.uniform1f(u.uRim, edge.rim);
            gl.uniform1f(u.uDepth, Math.max(1, edge.depth * k));
            gl.uniform1f(u.uPull, edge.pull * k);
            gl.uniform1f(u.uCap, 0.5 * short * k);
            gl.uniform1f(u.uAlpha, it.alpha);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          }
        }
        out.transferFromImageBitmap(off.transferToImageBitmap());
      },
    };
  }

  return { layer };
}

/** @typedef {NonNullable<ReturnType<NonNullable<ReturnType<typeof createGlassContext>>['layer']>>} GlassRenderer */

const LENS_VS = `#version 300 es
in vec2 aPos;
out vec2 v;
void main() {
  v = aPos;
  gl_Position = vec4(aPos * 2.0 - 1.0, 0.0, 1.0);
}`;

/** The rim bend grows as (1 - d / bevel) to this power. */
const RIM_CURVE = 1.6;

const LENS_FS = `#version 300 es
precision highp float;
in vec2 v;
out vec4 o;
uniform sampler2D uScene;
uniform sampler2D uScene2;
uniform float uMix;
uniform int uMode;
uniform vec3 uCard;
uniform vec4 uRail;
uniform vec3 uRailCol;
uniform vec3 uFillCol;
uniform float uFill;
uniform float uGrad;
uniform vec3 uMarks;
uniform float uMarkY;
uniform vec3 uMarkCol;
uniform float uDpr;
uniform vec2 uSize;
uniform vec4 uLens;
uniform float uBevel;
uniform float uDepth;
uniform float uFrost;
uniform vec3 uVeil;
uniform float uBlur;
uniform float uLine;
uniform float uRim;
uniform float uShadow;
uniform vec2 uShadowShape;
uniform float uDisp;
uniform float uLift;
uniform float uSlab;
uniform float uVert;
uniform float uSqueeze;
uniform float uSqueezeBand;
uniform float uIso;
uniform float uCap;
uniform float uRimIn;
uniform float uRimW;
uniform float uFloor;
uniform float uCapIn;
uniform float uCrisp;
uniform vec4 uMag;
uniform float uCorner;
uniform vec4 uInkAt;
uniform float uInkScale;
uniform vec4 uInkRim;
uniform vec2 uStretch;
uniform float uInkVert;
uniform float uClear;
uniform vec4 uPill;
uniform vec2 uGlass;
uniform vec3 uCell[${CELLS}];
uniform int uCells;
uniform float uProfile[${LUT}];
float sdf(vec2 p, vec2 h, float r) {
  vec2 q = abs(p) - h + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float edge(float e, float soft) {
  return soft > 0.0 ? smoothstep(soft, -soft, e) : clamp(0.5 - e * uDpr, 0.0, 1.0);
}
vec3 railScene(vec2 p, float soft) {
  vec2 rh = uRail.zw * 0.5;
  vec2 rc = uRail.xy + rh;
  float a = edge(sdf(p - rc, rh, rh.y), soft);
  vec3 rail = uGrad > 0.5 ? texture(uScene, vec2(clamp((p.x - uRail.x) / uRail.z, 0.0, 1.0), 0.5)).rgb : uRailCol;
  if (uGrad < 0.5 && uFill > 0.2) {
    vec2 fh = vec2(max(uFill, uRail.w) * 0.5, rh.y);
    rail = mix(rail, uFillCol, edge(sdf(p - vec2(uRail.x + fh.x, rc.y), fh, rh.y), soft));
  }
  vec3 s = mix(uCard, rail, a);
  float md = min(min(length(p - vec2(uMarks.x, uMarkY)), length(p - vec2(uMarks.y, uMarkY))), length(p - vec2(uMarks.z, uMarkY)));
  return mix(s, uMarkCol, clamp((1.5 - md) * uDpr * 0.5, 0.0, 1.0) * step(0.0, uMarkY));
}
vec3 scene(vec2 p) {
  if (uMode == 1) return railScene(p, 0.0);
  vec2 uv = p / uSize;
  return mix(texture(uScene, uv).rgb, texture(uScene2, uv).rgb, uMix);
}
vec2 unmagnify(vec2 q) {
  int n = 0;
  while (n < uCells - 1 && q.x >= uCell[n].y) n++;
  vec3 c = uCell[n];
  vec2 mid = vec2(c.x, uMag.y);
  if (q.y < uMag.y + (uMag.z - uMag.y) * uMag.x) return mid + (q - mid) / uMag.x;
  float base = uMag.y + (uMag.w - uMag.y) * uMag.x;
  return vec2(c.x + (q.x - c.x) / c.z, max(uMag.z, uMag.w + (q.y - base) / c.z));
}
float under = 0.0;
vec4 inkAt(vec2 p, vec2 q) {
  if (uCells > 0) q = unmagnify(q);
  if (uInkScale > 0.0) {
    vec2 m = (uInkAt.zw + (q - uInkAt.xy) / uInkScale) / uSize;
    return mix(texture(uScene, m), texture(uScene2, m), uMix);
  }
  vec4 i = texture(uScene, q / uSize);
  vec4 b = texture(uScene2, p / uSize) * under;
  b = vec4(uPill.rgb * uPill.a, uPill.a) + b * (1.0 - uPill.a);
  return i + b * (1.0 - i.a);
}
vec3 sceneBlur(vec2 p) {
  if (uBlur < 0.05) return scene(p);
  if (uMode == 1 && uBlur > 2.5) return railScene(p, uBlur * 0.6);
  vec3 c = vec3(0.0);
  for (int i = -2; i <= 2; i++)
    for (int j = -2; j <= 2; j++) c += scene(p + vec2(float(i), float(j)) * uBlur * 0.5);
  return c / 25.0;
}
void main() {
  vec2 p = vec2(v.x, 1.0 - v.y) * uSize;
  vec2 h = uLens.zw * 0.5 / uStretch;
  vec2 c = uLens.xy + uLens.zw * 0.5;
  vec2 l = (p - c) / uStretch;
  float r = uCorner > 0.0 ? min(uCorner, min(h.x, h.y)) : min(h.x, h.y);
  float e = sdf(l, h, r);
  vec2 g = vec2(sdf(l + vec2(0.5, 0.0), h, r) - sdf(l - vec2(0.5, 0.0), h, r),
                sdf(l + vec2(0.0, 0.5), h, r) - sdf(l - vec2(0.0, 0.5), h, r));
  g = length(g) > 0.0 ? normalize(g) / uStretch : vec2(0.0);
  if (length(g) > 0.0) {
    e /= length(g);
    g = normalize(g);
  }
  float shadow = uShadow * (1.0 - smoothstep(-0.45 * uShadowShape.y, uShadowShape.y, sdf(l - vec2(0.0, uShadowShape.x), h, r)));
  float cover = clamp(0.5 - e * mix(1.0, uDpr, uCrisp), 0.0, 1.0);
  if (cover <= 0.0) {
    o = vec4(0.0, 0.0, 0.0, shadow);
    return;
  }
  float d = -e;
  float t = clamp(1.0 - d / uBevel, 0.0, 1.0);
  float pull = pow(t, ${RIM_CURVE.toFixed(2)}) * uDepth * mix(g.x * g.x, 1.0, uIso) * mix(1.0, g.y * g.y, uCap)
             - uRimIn * (1.0 - smoothstep(0.0, uRimW, d));
  if (uMode == 2) {
    float pr = 0.0;
    float inkPull = 0.0;
    if (uSlab > 0.0) {
      float x = clamp(max(d, 0.0) / (${SLAB.bezel} * uSlab), 0.0, 1.0) * ${LUT - 1}.0;
      int i = int(x);
      float raw = min(mix(uProfile[i], uProfile[min(i + 1, ${LUT - 1})], fract(x)) * uSlab, r);
      pr = raw * mix(uVert, 1.0, g.x * g.x);
      inkPull = raw * mix(uInkVert, 1.0, g.x * g.x);
    }
    if (uSqueeze > 0.0) {
      float sx = clamp(d / uSqueezeBand, 0.0, 1.0);
      pr -= uSqueeze * 4.0 * sx * (1.0 - sx) * (g.y * g.y);
    }
    if (uCells == 0) inkPull = pr;
    under = uMix * mix(1.0, smoothstep(0.3, 2.5, abs(pr)), uClear);
    vec4 k = inkAt(p - g * pr, p - g * inkPull);
    if (uDisp > 0.0) {
      vec4 kr = inkAt(p - g * pr * (1.0 + uDisp), p - g * inkPull * (1.0 + uDisp));
      vec4 kb = inkAt(p - g * pr * (1.0 - uDisp), p - g * inkPull * (1.0 - uDisp));
      k = vec4(kr.r, k.g, kb.b, max(k.a, max(kr.a, kb.a)));
    }
    float rimLine = 1.0 - smoothstep(0.0, 1.5, d);
    k += uInkRim * rimLine * (1.0 - k.a);
    float shade = max(uGlass.x * (1.0 - smoothstep(0.2, 1.1, d)), uGlass.y * smoothstep(0.5, 6.0, d) * (1.0 - smoothstep(8.0, 18.0, d)));
    k = vec4(k.rgb * (1.0 - shade), k.a + shade * (1.0 - k.a));
    o = k * cover + vec4(0.0, 0.0, 0.0, shadow) * (1.0 - cover);
    return;
  }
  float sy = max(0.25, 1.0 - uCapIn * abs(g.x) * pow(t, ${RIM_CURVE.toFixed(2)}));
  vec2 at = p + g * pull;
  at.y = c.y + (at.y - c.y) * sy;
  vec3 col = sceneBlur(at);
  if (abs(pull * uDisp) * uDpr >= (uBlur >= 1.0 ? 0.02 : 0.005)) {
    col.r = sceneBlur(at + g * pull * uDisp).r;
    col.b = sceneBlur(at - g * pull * uDisp).b;
  }
  float dk = d * mix(1.0, uDpr, uCrisp);
  float line = 1.0 - smoothstep(0.0, 1.6, dk);
  col = pow(col, vec3(1.0 + 1.4 * line * uLine)) * (1.0 - 0.25 * line * uLine);
  col *= 1.0 - 0.09 * (1.0 - smoothstep(0.0, 7.0, d)) * uLine;
  col = mix(col, vec3(1.0), uLift * uLine);
  col = max(col, vec3(uFloor));
  col *= 1.0 - 0.06 * (1.0 - smoothstep(0.0, h.y * 0.9, l.y + h.y)) * uLine;
  float rimZone = (1.0 - smoothstep(0.5, 3.5, dk)) * smoothstep(0.0, 0.8, dk);
  float lit = max(dot(g, normalize(vec2(-0.6, -0.8))), 0.0) + 0.7 * max(dot(g, normalize(vec2(0.6, 0.8))), 0.0);
  col = mix(col, vec3(1.0), clamp(rimZone * lit * uRim, 0.0, 1.0));
  col = mix(col, uVeil, uFrost);
  o = vec4(col * cover, cover + shadow * (1.0 - cover));
}`;

/** @typedef {{ x: number, y: number, w: number, h: number, mix?: number, bevel?: number, depth?: number, frost?: number,
               veil?: number[], blur?: number, line?: number, rim?: number, shadow?: number, shadowShape?: number[], disp?: number,
               lift?: number, iso?: number, cap?: number, rimIn?: number, rimW?: number, floor?: number, capIn?: number, crisp?: number, ink?: boolean, corner?: number, inkAt?: number[], inkScale?: number, inkRim?: number[], slab?: { side: number, bend: number, vert?: number, inkVert?: number },
               stretch?: number[], clear?: boolean, pill?: number[], glass?: number[],
               mag?: { by: number, mid: number, split: number, base: number, cells: number[][] }, squeeze?: number, squeezeBand?: number,
               rail?: { card: number[], x: number, y: number, w: number, h: number, rail: number[], fill: number[], fillW: number, grad: boolean,
                       marks?: number[], markY?: number, markCol?: number[] } }} LensLook */

/** @typedef {{ cv: HTMLCanvasElement, gl: WebGL2RenderingContext, started: ReturnType<typeof startCompile>|null,
               prog: ReturnType<typeof finishCompile>,
               owner: object|null, copy: HTMLCanvasElement|null, size: [number, number],
               pics: Map<string, WebGLTexture> }} LensSlot */

/** Lens canvases, each with its own WebGL context. */
const POOL = 4;
/** Scene pictures kept on the GPU per slot, least recently used dropped first. */
const PICTURES = 16;
/** After WebGL2 fails, wait this long before trying again. */
const RETRY_MS = 10_000;
/** @type {LensSlot[]} */
const pool = [];
let failedAt = -Infinity;
/** @type {WeakMap<object, number>} */
const ownerIds = new WeakMap();
let nextOwner = 1;

/** @returns {LensSlot|null} */
function newSlot() {
  const cv = document.createElement('canvas');
  const gl = cv.getContext('webgl2', { premultipliedAlpha: true, antialias: false });
  if (!gl) return null;
  cv.className = 'glass-lens';
  cv.setAttribute('aria-hidden', 'true');
  gl.getExtension('KHR_parallel_shader_compile');
  /** @type {LensSlot} */
  const slot = {
    cv,
    gl,
    started: startCompile(gl, LENS_VS, LENS_FS),
    prog: null,
    owner: null,
    copy: null,
    size: [0, 0],
    pics: new Map(),
  };
  cv.addEventListener('webglcontextlost', () => dropSlot(slot));
  return slot;
}

/** @param {LensSlot} slot */
function dropSlot(slot) {
  const i = pool.indexOf(slot);
  if (i >= 0) pool.splice(i, 1);
  slot.pics.clear();
  slot.cv.remove();
}

/** Finishes the slot's shader the first time the slot draws. False when it failed.
    @param {LensSlot} slot */
function slotReady(slot) {
  if (slot.prog) return true;
  const { gl } = slot;
  const prog = slot.started && finishCompile(gl, slot.started);
  slot.started = null;
  if (!prog) {
    dropSlot(slot);
    failedAt = performance.now();
    return false;
  }
  gl.useProgram(prog.program);
  unitQuad(gl);
  gl.enableVertexAttribArray(prog.aPos);
  gl.vertexAttribPointer(prog.aPos, 2, gl.FLOAT, false, 0, 0);
  gl.uniform1i(prog.u.uScene, 0);
  gl.uniform1i(prog.u.uScene2, 1);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  slot.prog = prog;
  return true;
}

/** Whether a lens can be drawn: WebGL2 works. The shader is checked when a lens first draws. */
export function lensSupported() {
  if (pool.length) return true;
  if (performance.now() - failedAt < RETRY_MS) return false;
  const s = newSlot();
  if (!s) {
    failedAt = performance.now();
    return false;
  }
  pool.push(s);
  return true;
}

/** The lens canvas for `owner`, placed after `own`, or null when every slot is
    busy or there is no WebGL2. With `copy`, the slot stays off the page and each
    frame is copied into `own`.
    @param {object} owner @param {HTMLCanvasElement} own @param {boolean} [copy] */
export function lensClaim(owner, own, copy = false) {
  if (!lensSupported()) return null;
  let s = pool.find(x => x.owner === owner) || pool.find(x => !x.owner) || null;
  if (!s && pool.length < POOL) {
    s = newSlot();
    if (s) pool.push(s);
  }
  if (!s || !slotReady(s)) return null;
  if (copy) {
    s.owner = owner;
    s.copy = own;
    if (!s.cv.hidden) s.cv.hidden = true;
    if (own.hidden) own.hidden = false;
    return s;
  }
  if (s.owner !== owner || s.copy || s.cv.hidden || s.cv.previousSibling !== own) {
    s.owner = owner;
    s.copy = null;
    if (s.cv.previousSibling !== own) own.after(s.cv);
    s.cv.style.cssText = own.style.cssText;
    s.size = [0, 0];
    s.cv.hidden = false;
  }
  if (!own.hidden) own.hidden = true;
  return s;
}

/** @param {object} owner */
export function lensRelease(owner) {
  const s = pool.find(x => x.owner === owner);
  if (!s) return;
  s.owner = null;
  s.cv.hidden = true;
}

/** A scene picture kept on the GPU per owner and key, drawn the first time.
    A see-through picture without `premultiplied` samples dark edges.
    @param {LensSlot} s @param {object} owner @param {string} key @param {() => TexImageSource} draw
    @param {boolean} [premultiplied] */
export function lensPicture(s, owner, key, draw, premultiplied = false) {
  let id = ownerIds.get(owner);
  if (!id) {
    id = nextOwner++;
    ownerIds.set(owner, id);
  }
  const k = `${id}:${key}`;
  const m = s.pics;
  const have = m.get(k);
  if (have) {
    m.delete(k);
    m.set(k, have);
    return have;
  }
  const gl = s.gl;
  const t = linearTexture(gl);
  if (premultiplied) gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, draw());
  if (premultiplied) gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  m.set(k, t);
  if (m.size > PICTURES) {
    const [k0, t0] = /** @type {[string, WebGLTexture]} */ (m.entries().next().value);
    m.delete(k0);
    gl.deleteTexture(t0);
  }
  return t;
}

/** One frame into a w x h CSS px canvas at `dpr`.
    @param {LensSlot} s @param {WebGLTexture|null} a @param {WebGLTexture|null} b
    @param {number} w @param {number} h @param {number} dpr @param {LensLook} look */
export function lensFrame(s, a, b, w, h, dpr, look) {
  const { gl, cv, prog } = s;
  if (!prog) return;
  const u = prog.u;
  const W = Math.round(w * dpr);
  const H = Math.round(h * dpr);
  if (cv.width !== W || cv.height !== H) {
    cv.width = W;
    cv.height = H;
  }
  if (!s.copy && (s.size[0] !== w || s.size[1] !== h)) {
    s.size = [w, h];
    cv.style.width = `${w}px`;
    cv.style.height = `${h}px`;
  }
  gl.viewport(0, 0, W, H);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  if (a) {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, a);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, b ?? a);
    gl.activeTexture(gl.TEXTURE0);
  }
  const r = look.rail;
  gl.uniform1i(u.uMode, r ? 1 : look.ink ? 2 : 0);
  gl.uniform1f(u.uMix, look.mix ?? 0);
  gl.uniform1f(u.uDpr, dpr);
  if (r) {
    gl.uniform3f(u.uCard, r.card[0], r.card[1], r.card[2]);
    gl.uniform4f(u.uRail, r.x, r.y, r.w, r.h);
    gl.uniform3f(u.uRailCol, r.rail[0], r.rail[1], r.rail[2]);
    gl.uniform3f(u.uFillCol, r.fill[0], r.fill[1], r.fill[2]);
    gl.uniform1f(u.uFill, r.fillW);
    gl.uniform1f(u.uGrad, r.grad ? 1 : 0);
    const mk = r.marks ?? [];
    gl.uniform3f(u.uMarks, mk[0] ?? -99, mk[1] ?? -99, mk[2] ?? -99);
    gl.uniform1f(u.uMarkY, mk.length ? (r.markY ?? -1) : -1);
    const mc = r.markCol ?? [0, 0, 0];
    gl.uniform3f(u.uMarkCol, mc[0], mc[1], mc[2]);
  }
  const veil = look.veil ?? [1, 1, 1];
  gl.uniform2f(u.uSize, w, h);
  gl.uniform4f(u.uLens, look.x, look.y, look.w, look.h);
  gl.uniform1f(u.uBevel, look.bevel ?? 12);
  gl.uniform1f(u.uDepth, look.depth ?? 0);
  gl.uniform1f(u.uFrost, look.frost ?? 0);
  gl.uniform3f(u.uVeil, veil[0], veil[1], veil[2]);
  gl.uniform1f(u.uBlur, look.blur ?? 0);
  gl.uniform1f(u.uLine, look.line ?? 1);
  gl.uniform1f(u.uRim, look.rim ?? 0.8);
  gl.uniform1f(u.uShadow, look.shadow ?? 0.1);
  const ss = look.shadowShape ?? [3, 9];
  gl.uniform2f(u.uShadowShape, ss[0], ss[1]);
  gl.uniform1f(u.uDisp, look.disp ?? 0.02);
  gl.uniform1f(u.uLift, look.lift ?? 0.07);
  gl.uniform1f(u.uSlab, look.slab ? look.slab.side : 0);
  gl.uniform1f(u.uVert, look.slab?.vert ?? 1);
  gl.uniform1f(u.uInkVert, look.slab?.inkVert ?? look.slab?.vert ?? 1);
  const ends = look.stretch ?? [1, 1];
  gl.uniform2f(u.uStretch, ends[0], ends[1]);
  gl.uniform1f(u.uClear, look.clear ? 1 : 0);
  const pl = look.pill ?? [0, 0, 0, 0];
  gl.uniform4f(u.uPill, pl[0], pl[1], pl[2], pl[3]);
  const gs = look.glass ?? [0, 0];
  gl.uniform2f(u.uGlass, gs[0], gs[1]);
  gl.uniform1f(u.uSqueeze, look.squeeze ?? 0);
  gl.uniform1f(u.uSqueezeBand, look.squeezeBand ?? 1);
  gl.uniform1f(u.uIso, look.iso ?? 0);
  gl.uniform1f(u.uCap, look.cap ?? 0);
  gl.uniform1f(u.uRimIn, look.rimIn ?? 0);
  gl.uniform1f(u.uRimW, look.rimW ?? 1);
  gl.uniform1f(u.uFloor, look.floor ?? 0);
  gl.uniform1f(u.uCapIn, look.capIn ?? 0);
  gl.uniform1f(u.uCrisp, look.crisp ?? 0);
  gl.uniform1f(u.uCorner, look.corner ?? 0);
  const ia = look.inkAt ?? [0, 0, 0, 0];
  gl.uniform4f(u.uInkAt, ia[0], ia[1], ia[2], ia[3]);
  gl.uniform1f(u.uInkScale, look.inkScale ?? 0);
  const ir = look.inkRim ?? [0, 0, 0, 0];
  gl.uniform4f(u.uInkRim, ir[0], ir[1], ir[2], ir[3]);
  const mg = look.mag;
  const cells = mg && mg.cells.length <= CELLS ? mg.cells : [];
  gl.uniform1i(u.uCells, cells.length);
  if (mg && cells.length) {
    gl.uniform4f(u.uMag, mg.by, mg.mid, mg.split, mg.base);
    gl.uniform3fv(u['uCell[0]'], cells.flat());
  }
  if (look.slab) gl.uniform1fv(u['uProfile[0]'], slabProfile(look.slab.bend));
  const x0 = Math.max(0, Math.floor((look.x - 10) * dpr));
  const x1 = Math.min(W, Math.ceil((look.x + look.w + 10) * dpr));
  const y0 = Math.max(0, Math.floor((look.y - 8) * dpr));
  const y1 = Math.min(H, Math.ceil((look.y + look.h + 16) * dpr));
  gl.enable(gl.SCISSOR_TEST);
  gl.scissor(x0, H - y1, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.disable(gl.SCISSOR_TEST);
  const into = s.copy;
  if (into) {
    if (into.width !== W || into.height !== H) {
      into.width = W;
      into.height = H;
      into.style.width = `${w}px`;
      into.style.height = `${h}px`;
    }
    const ctx = into.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(cv, 0, 0);
    }
  }
}
