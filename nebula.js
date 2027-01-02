/* eslint-disable */
/* ============================================================
   Nebula Drift — background fluid field
   Vanilla port of the Originkit React component (itself a port
   of haxiomic's GPU-Fluid-Experiments) for the static portfolio.
   Runs as a fixed, pointer-transparent canvas behind the page.
   ============================================================ */
(() => {
  'use strict';

  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  /* Original Originkit constants, kept verbatim. Mobile performance
     scaling happens in QUALITY below and never changes these colours. */
  const CONFIG = {
    colors: {
      slow: '#22001D',
      fast: '#017AFF',
      glint: '#A1ECFF',
    },
    background: '#000000',
    particles: { count: 7, size: 1, inertia: 0 },
    dye: { show: true, fade: 5 },
    strength: 5,
    stir: true,
    iterations: 18,
    detail: 5,
  };

  const CELL_SIZE = 32;
  const DYE_DECAY = [0.9797, 0.9494, 0.9696];
  const VELOCITY_DECAY = 0.999;
  const GLINT_SCALE = 0.1;
  const DYE_HIGH_SCALE = 3.34;
  const DYE_LOW_SCALE = 0.6;
  const PARTICLE_EXP_MIN = 7;
  const PARTICLE_EXP_MAX = 10;
  const FLUID_DIVISOR_MAX = 6;
  const FLUID_DIVISOR_MIN = 2;
  const GRID_MAX = 1024;
  const DPR_CAP = 2;

  const STIR_STROKE = 0.55;
  const STIR_PAUSE_MIN = 0.9;
  const STIR_PAUSE_MAX = 2.2;
  const HOVER_HOLD = 400;

  const nowMs = () =>
    typeof performance !== 'undefined' ? performance.now() : Date.now();

  const STEP = 1 / 60;
  const WARMUP = 240;
  const STILL_WARMUP = 260;

  /* Phones get lower simulation/drawing pressure, never a different
     palette. Desktop/null values mean "use the original CONFIG value". */
  function detectQuality() {
    const nav = typeof navigator !== 'undefined' ? navigator : {};
    const hasMQ = typeof window.matchMedia === 'function';
    const coarse =
      hasMQ &&
      (window.matchMedia('(pointer: coarse)').matches ||
        window.matchMedia('(any-pointer: coarse)').matches);
    const width = window.innerWidth || document.documentElement.clientWidth || 1024;
    const height = window.innerHeight || document.documentElement.clientHeight || 768;
    const shortSide = Math.min(width, height);
    const cores = nav.hardwareConcurrency || 8;
    const memory = nav.deviceMemory || 8;
    const lowPower = cores <= 4 || memory <= 3;

    if (coarse && (width <= 640 || shortSide <= 520)) {
      return lowPower
        ? {
            dprCap: 1.25,
            particleCount: 3,
            detail: 4,
            iterations: 12,
            warmup: 90,
            stillWarmup: 70,
            warmupStepsPerFrame: 4,
            rebuildDelay: 300,
            gridChange: 0.14,
          }
        : {
            dprCap: 1.5,
            particleCount: 4,
            detail: 5,
            iterations: 16,
            warmup: 140,
            stillWarmup: 110,
            warmupStepsPerFrame: 7,
            rebuildDelay: 260,
            gridChange: 0.12,
          };
    }

    if (coarse && width <= 1100) {
      return {
        dprCap: 1.75,
        particleCount: 5,
        detail: 5,
        iterations: 16,
        warmup: 170,
        stillWarmup: 130,
        warmupStepsPerFrame: 8,
        rebuildDelay: 220,
        gridChange: 0.08,
      };
    }

    return {
      dprCap: DPR_CAP,
      particleCount: null,
      detail: null,
      iterations: null,
      warmup: WARMUP,
      stillWarmup: STILL_WARMUP,
      warmupStepsPerFrame: 12,
      rebuildDelay: 180,
      gridChange: 0.04,
    };
  }

  const QUALITY = detectQuality();

  /* ------------------------------------------------------------- shaders */

  const FLUID_VERT = `
attribute vec2 vertexPosition;

uniform float aspectRatio;

varying vec2 texelCoord;

/* Simulation position: clip space where the aspect ratio is maintained
   and the height is fixed at 1 */
varying vec2 p;

void main() {
    texelCoord = vertexPosition;
    vec2 clipSpace = 2.0 * texelCoord - 1.0;
    p = vec2(clipSpace.x * aspectRatio, clipSpace.y);
    gl_Position = vec4(clipSpace, 0.0, 1.0);
}
`

  const PLANE_VERT = `
attribute vec2 vertexPosition;
varying vec2 texelCoord;

void main() {
    texelCoord = vertexPosition;
    gl_Position = vec4(vertexPosition * 2.0 - vec2(1.0, 1.0), 0.0, 1.0);
}
`

  const FLUID_BASE = `
#define PRESSURE_BOUNDARY
#define VELOCITY_BOUNDARY

uniform vec2 invresolution;
uniform float aspectRatio;

varying vec2 texelCoord;
varying vec2 p;

vec2 clipToSimSpace(vec2 clipSpace){
    return vec2(clipSpace.x * aspectRatio, clipSpace.y);
}

vec2 simToTexelSpace(vec2 simSpace){
    return vec2(simSpace.x / aspectRatio + 1.0, simSpace.y + 1.0) * .5;
}

// sampling pressure texture factoring in boundary conditions
float samplePressue(sampler2D pressure, vec2 coord){
    vec2 cellOffset = vec2(0.0, 0.0);

    // pure Neumann boundary conditions: 0 pressure gradient across the
    // boundary, dP/dx = 0
    #ifdef PRESSURE_BOUNDARY
    if(coord.x < 0.0)      cellOffset.x = 1.0;
    else if(coord.x > 1.0) cellOffset.x = -1.0;
    if(coord.y < 0.0)      cellOffset.y = 1.0;
    else if(coord.y > 1.0) cellOffset.y = -1.0;
    #endif

    return texture2D(pressure, coord + cellOffset * invresolution).x;
}

// sampling velocity texture factoring in boundary conditions
vec2 sampleVelocity(sampler2D velocity, vec2 coord){
    vec2 cellOffset = vec2(0.0, 0.0);
    vec2 multiplier = vec2(1.0, 1.0);

    // free-slip boundary: the average flow across the boundary is
    // restricted to 0
    #ifdef VELOCITY_BOUNDARY
    if(coord.x < 0.0){
        cellOffset.x = 1.0;
        multiplier.x = -1.0;
    }else if(coord.x > 1.0){
        cellOffset.x = -1.0;
        multiplier.x = -1.0;
    }
    if(coord.y < 0.0){
        cellOffset.y = 1.0;
        multiplier.y = -1.0;
    }else if(coord.y > 1.0){
        cellOffset.y = -1.0;
        multiplier.y = -1.0;
    }
    #endif

    return multiplier * texture2D(velocity, coord + cellOffset * invresolution).xy;
}
`

  const GEOM = `
float distanceToSegment(vec2 a, vec2 b, vec2 p, out float fp){
    vec2 d = p - a;
    vec2 x = b - a;

    fp = 0.0; // fractional projection, 0 - 1 in the length of vec2(b - a)
    float lx = length(x);

    if(lx <= 0.0001) return length(d);

    float projection = dot(d, x / lx);

    fp = projection / lx;

    if(projection < 0.0)            return length(d);
    else if(projection > length(x)) return length(p - b);
    return sqrt(abs(dot(d, d) - projection * projection));
}
`

  const ADVECT =
    FLUID_BASE +
    `
uniform sampler2D velocity;
uniform sampler2D target;
uniform float dt;
uniform float rdx; // reciprocal of grid scale

void main(void){
    vec2 tracedPos = p - dt * rdx * texture2D(velocity, texelCoord).xy;

    // Bilinear interpolation of the target field at tracedPos, by hand --
    // which is what lets every texture in here stay NEAREST.
    tracedPos = simToTexelSpace(tracedPos) / invresolution;

    vec4 st;
    st.xy = floor(tracedPos - .5) + .5;
    st.zw = st.xy + 1.;

    vec2 t = tracedPos - st.xy;

    st *= invresolution.xyxy;

    vec4 tex11 = texture2D(target, st.xy);
    vec4 tex21 = texture2D(target, st.zy);
    vec4 tex12 = texture2D(target, st.xw);
    vec4 tex22 = texture2D(target, st.zw);

    gl_FragColor = mix(mix(tex11, tex21, t.x), mix(tex12, tex22, t.x), t.y);
}
`

  const DIVERGENCE =
    FLUID_BASE +
    `
uniform sampler2D velocity;
uniform float halfrdx;

void main(void){
    vec2 L = sampleVelocity(velocity, texelCoord - vec2(invresolution.x, 0));
    vec2 R = sampleVelocity(velocity, texelCoord + vec2(invresolution.x, 0));
    vec2 B = sampleVelocity(velocity, texelCoord - vec2(0, invresolution.y));
    vec2 T = sampleVelocity(velocity, texelCoord + vec2(0, invresolution.y));

    gl_FragColor = vec4(halfrdx * ((R.x - L.x) + (T.y - B.y)), 0, 0, 1);
}
`

  const PRESSURE_SOLVE =
    FLUID_BASE +
    `
uniform sampler2D pressure;
uniform sampler2D divergence;
uniform float alpha; // -(dx)^2

void main(void){
    float L = samplePressue(pressure, texelCoord - vec2(invresolution.x, 0));
    float R = samplePressue(pressure, texelCoord + vec2(invresolution.x, 0));
    float B = samplePressue(pressure, texelCoord - vec2(0, invresolution.y));
    float T = samplePressue(pressure, texelCoord + vec2(0, invresolution.y));

    float bC = texture2D(divergence, texelCoord).x;

    gl_FragColor = vec4((L + R + B + T + alpha * bC) * .25, 0, 0, 1);
}
`

  const PRESSURE_GRADIENT =
    FLUID_BASE +
    `
uniform sampler2D pressure;
uniform sampler2D velocity;
uniform float halfrdx;

void main(void){
    float L = samplePressue(pressure, texelCoord - vec2(invresolution.x, 0));
    float R = samplePressue(pressure, texelCoord + vec2(invresolution.x, 0));
    float B = samplePressue(pressure, texelCoord - vec2(0, invresolution.y));
    float T = samplePressue(pressure, texelCoord + vec2(0, invresolution.y));

    vec2 v = texture2D(velocity, texelCoord).xy;

    gl_FragColor = vec4(v - halfrdx * vec2(R - L, T - B), 0, 1);
}
`

  const MOUSE_FORCE =
    FLUID_BASE +
    GEOM +
    `
uniform sampler2D velocity;
uniform float dt;
uniform float dx;
uniform float uDecay;
uniform float uStrength;

uniform float isMouseDown;
uniform vec2 mouseClipSpace;
uniform vec2 lastMouseClipSpace;

void main(){
    vec2 v = texture2D(velocity, texelCoord).xy;

    v.xy *= uDecay;

    if(isMouseDown > 0.5){
        vec2 mouse = clipToSimSpace(mouseClipSpace);
        vec2 lastMouse = clipToSimSpace(lastMouseClipSpace);
        vec2 mouseVelocity = -(lastMouse - mouse) / dt;

        // tapered distance to the segment the pointer travelled
        float fp;
        float l = distanceToSegment(mouse, lastMouse, p, fp);
        float taperFactor = 0.6;
        float projectedFraction = 1.0 - clamp(fp, 0.0, 1.0) * taperFactor;

        float R = 0.015;
        float m = exp(-l / R); // drag coefficient
        m *= projectedFraction * projectedFraction;

        vec2 targetVelocity = mouseVelocity * dx * uStrength;
        v += (targetVelocity - v) * m;
    }

    gl_FragColor = vec4(v, 0, 1.);
}
`

  const MOUSE_DYE =
    FLUID_BASE +
    GEOM +
    `
uniform sampler2D dye;
uniform float dt;
uniform float dx;
uniform vec3 uDecay;
uniform vec3 uLow;
uniform vec3 uHigh;
uniform vec3 uGlint;

uniform float isMouseDown;
uniform vec2 mouseClipSpace;
uniform vec2 lastMouseClipSpace;

void main(){
    vec4 color = texture2D(dye, texelCoord);

    color.rgb *= uDecay;

    if(isMouseDown > 0.5){
        vec2 mouse = clipToSimSpace(mouseClipSpace);
        vec2 lastMouse = clipToSimSpace(lastMouseClipSpace);
        vec2 mouseVelocity = -(lastMouse - mouse) / dt;

        float fp;
        float l = distanceToSegment(mouse, lastMouse, p, fp);
        float taperFactor = 0.6;
        float projectedFraction = 1.0 - clamp(fp, 0.0, 1.0) * taperFactor;

        float R = 0.025;
        float m = exp(-l / R);

        float speed = length(mouseVelocity);
        float x = clamp((speed * speed * 0.02 - l * 5.0) * projectedFraction, 0., 1.);
        color.rgb += m * (mix(uLow, uHigh, x) + uGlint * pow(x, 9.));
    }

    gl_FragColor = vec4(color.rgb, 1.0);
}
`

  const PARTICLE_INIT = `
varying vec2 texelCoord;

uniform float cellSize;

float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

void main(){
    vec2 jitter = vec2(hash21(texelCoord), hash21(texelCoord + 7.31)) * cellSize;
    vec2 ip = vec2((texelCoord.x), (texelCoord.y)) * 2.0 - 1.0 + jitter * 2.0;
    vec2 iv = vec2(0, 0);
    gl_FragColor = vec4(ip, iv);
}
`

  const PARTICLE_STEP = `
varying vec2 texelCoord;

uniform float dt;
uniform sampler2D particleData;
uniform float dragCoefficient;
uniform vec2 flowScale;
uniform sampler2D flowVelocityField;

void main(){
    vec2 p = texture2D(particleData, texelCoord).xy;
    vec2 v = texture2D(particleData, texelCoord).zw;

    // (converts clip-space p to texel coordinates)
    vec2 vf = texture2D(flowVelocityField, (p + 1.) * .5).xy * flowScale;
    v += (vf - v) * dragCoefficient;

    p += dt * v;
    gl_FragColor = vec4(p, v);
}
`

  const PARTICLE_VERT = `
precision highp float;
precision highp sampler2D;

uniform sampler2D particleData;
uniform float uPointSize;
uniform vec3 uSlow;
uniform vec3 uFast;
uniform vec3 uGlint;

attribute vec2 particleUV;
varying vec4 color;

void main(){
    vec2 p = texture2D(particleData, particleUV).xy;
    vec2 v = texture2D(particleData, particleUV).zw;
    gl_PointSize = uPointSize;
    gl_Position = vec4(p, 0.0, 1.0);
    float speed = length(v);
    float x = clamp(speed * 4.0, 0., 1.);
    color.rgb = (mix(uSlow, uFast, x) + uGlint * x * x * x * ${GLINT_SCALE.toFixed(2)});
    color.a = 1.0;
}
`

  const PARTICLE_FRAG = `
varying vec4 color;

void main(){
    gl_FragColor = vec4(color);
}
`

  const QUAD_TEXTURE = `
uniform sampler2D texture;
varying vec2 texelCoord;

void main(void){
    gl_FragColor = abs(texture2D(texture, texelCoord));
}
`

  /* ------------------------------------------------------------- helpers */

  let parseCtx;

  function toRGB(css) {
    if (!css) return [0, 0, 0];
    const s = css.trim();

    const hex = /^#([0-9a-f]{3,8})$/i.exec(s);
    if (hex) {
      let h = hex[1];
      if (h.length === 3 || h.length === 4) {
        h = h
          .split('')
          .map((c) => c + c)
          .join('');
      }
      const n = parseInt(h.slice(0, 6), 16);
      return [
        ((n >> 16) & 255) / 255,
        ((n >> 8) & 255) / 255,
        (n & 255) / 255,
      ];
    }

    const fn = /^rgba?\(([^)]+)\)$/i.exec(s);
    if (fn) {
      const parts = fn[1]
        .split(/[\s,/]+/)
        .filter(Boolean)
        .slice(0, 3);
      const v = parts.map((x) =>
        x.indexOf('%') >= 0 ? parseFloat(x) * 2.55 : parseFloat(x)
      );
      return [(v[0] || 0) / 255, (v[1] || 0) / 255, (v[2] || 0) / 255];
    }

    if (typeof document !== 'undefined') {
      if (parseCtx === undefined) {
        parseCtx = document.createElement('canvas').getContext('2d');
      }
      if (parseCtx) {
        parseCtx.fillStyle = '#000000';
        parseCtx.fillStyle = s;
        const out = parseCtx.fillStyle;
        if (typeof out === 'string' && out.charAt(0) === '#' && out !== s) {
          return toRGB(out);
        }
      }
    }
    return [0, 0, 0];
  }

  function particleSide(count) {
    const t = Math.min(10, Math.max(0, count)) / 10;
    const exp = PARTICLE_EXP_MIN + t * (PARTICLE_EXP_MAX - PARTICLE_EXP_MIN);
    return Math.max(16, Math.round(Math.pow(2, exp) / 16) * 16);
  }

  function fluidScale(detail) {
    const t = Math.min(10, Math.max(0, detail)) / 10;
    return (
      1 / (FLUID_DIVISOR_MAX - t * (FLUID_DIVISOR_MAX - FLUID_DIVISOR_MIN))
    );
  }

  const effectiveParticleCount = () =>
    QUALITY.particleCount == null ? CONFIG.particles.count : QUALITY.particleCount;
  const effectiveDetail = () =>
    QUALITY.detail == null ? CONFIG.detail : QUALITY.detail;
  const effectiveIterations = () =>
    QUALITY.iterations == null ? CONFIG.iterations : QUALITY.iterations;

  function decayFor(perFrame, dt, scale) {
    return Math.pow(perFrame, scale * dt * 60);
  }

  const RGBA16F = 0x881a;
  const RGBA32F = 0x8814;
  const HALF_FLOAT = 0x140b;

  function compile(gl, type, src) {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  function makeProgram(gl, vert, frag, prelude, attrib) {
    const vs = compile(gl, gl.VERTEX_SHADER, vert);
    const fs = compile(gl, gl.FRAGMENT_SHADER, prelude + frag);
    if (!vs || !fs) return null;

    const prog = gl.createProgram();
    if (!prog) return null;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, attrib);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return null;
    }

    const uni = {};
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(prog, i);
      if (!info) continue;
      const loc = gl.getUniformLocation(prog, info.name);
      uni[info.name] = loc;
      uni[info.name.replace(/\[0\]$/, '')] = loc;
    }
    return { prog, uni };
  }

  function makeFBO(gl, w, h, fmt, linear) {
    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!tex || !fbo) return null;

    const filter = linear && fmt.linear ? gl.LINEAR : gl.NEAREST;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      fmt.internal,
      w,
      h,
      0,
      gl.RGBA,
      fmt.type,
      null
    );

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0
    );
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      gl.deleteTexture(tex);
      gl.deleteFramebuffer(fbo);
      return null;
    }

    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fbo, w, h };
  }

  function pickFormat(gl, gl2) {
    const tries = [];
    if (gl2) {
      const cbf = gl.getExtension('EXT_color_buffer_float');
      const cbh = gl.getExtension('EXT_color_buffer_half_float');
      const fl = gl.getExtension('OES_texture_float_linear');
      if (cbf && fl) tries.push({ internal: RGBA32F, type: gl.FLOAT, linear: true });
      if (cbf) tries.push({ internal: RGBA32F, type: gl.FLOAT, linear: false });
      if (cbf || cbh) tries.push({ internal: RGBA16F, type: HALF_FLOAT, linear: true });
    } else {
      const f = gl.getExtension('OES_texture_float');
      const fl = gl.getExtension('OES_texture_float_linear');
      const hf = gl.getExtension('OES_texture_half_float');
      const hfl = gl.getExtension('OES_texture_half_float_linear');
      if (f && fl) tries.push({ internal: gl.RGBA, type: gl.FLOAT, linear: true });
      if (f) tries.push({ internal: gl.RGBA, type: gl.FLOAT, linear: false });
      if (hf && hfl) {
        tries.push({
          internal: gl.RGBA,
          type: hf.HALF_FLOAT_OES,
          linear: true,
        });
      }
      if (hf) {
        tries.push({
          internal: gl.RGBA,
          type: hf.HALF_FLOAT_OES,
          linear: false,
        });
      }
    }

    for (const fmt of tries) {
      const probe = makeFBO(gl, 4, 4, fmt);
      if (probe) {
        gl.deleteTexture(probe.tex);
        gl.deleteFramebuffer(probe.fbo);
        return fmt;
      }
    }
    return null;
  }

  /* ------------------------------------------------------------- mount */

  function start() {
    const canvas = document.getElementById('nebulaCanvas');
    if (!canvas) return;
    const host = canvas.parentElement || canvas;

    const cfg = CONFIG;

    let disposed = false;
    let raf = 0;
    let gl = null;
    let fmt = null;

    let progs = {};
    let quad = null;
    let particleUVs = null;

    let velocity = null;
    let pressure = null;
    let dyeRT = null;
    let particleData = null;
    let divergence = null;

    let gridW = 0;
    let gridH = 0;
    let aspect = 1;
    let partSide = 0;
    let partCount = 0;
    let maxPoint = 1;
    let dpr = 1;

    let pageVisible = document.visibilityState !== 'hidden';
    let reduceMotion = false;
    let warmed = false;
    let ptrDrove = false;

    let elapsed = 0;
    let lastNow = 0;
    let warmupRemaining = 0;
    let pendingGridW = 0;
    let pendingGridH = 0;
    let debounceGridW = 0;
    let debounceGridH = 0;
    let gridRebuildAt = 0;

    const pointer = {
      x: 0,
      y: 0,
      lastX: 0,
      lastY: 0,
      over: false,
      moveAt: 0,
      known: false,
    };

    const stroke = {
      fromX: 0,
      fromY: 0,
      toX: 0,
      toY: 0,
      start: 0,
      end: 0,
      next: 0,
      live: false,
    };

    /* ------------------------------------------------ gl scaffolding */

    function use(p) {
      gl.useProgram(p.prog);
    }
    function u1f(p, n, v) {
      const l = p.uni[n];
      if (l) gl.uniform1f(l, v);
    }
    function u2f(p, n, a, b) {
      const l = p.uni[n];
      if (l) gl.uniform2f(l, a, b);
    }
    function u3f(p, n, v) {
      const l = p.uni[n];
      if (l) gl.uniform3f(l, v[0], v[1], v[2]);
    }
    function bindTex(p, n, t, unit) {
      const l = p.uni[n];
      if (!l) return;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.uniform1i(l, unit);
    }

    function fluidUniforms(p) {
      u2f(p, 'invresolution', 1 / gridW, 1 / gridH);
      u1f(p, 'aspectRatio', aspect);
    }

    function mouseUniforms(p, down) {
      const ptr = pointer;
      u1f(p, 'isMouseDown', down ? 1 : 0);
      u2f(p, 'mouseClipSpace', ptr.x, ptr.y);
      u2f(p, 'lastMouseClipSpace', ptr.lastX, ptr.lastY);
    }

    function bindQuad() {
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    }

    function bindParticleUVs() {
      gl.bindBuffer(gl.ARRAY_BUFFER, particleUVs);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    }

    function target(t) {
      if (t) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
        gl.viewport(0, 0, t.w, t.h);
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
      }
    }

    function blit(t) {
      target(t);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    function swap(p) {
      const t = p.read;
      p.read = p.write;
      p.write = t;
    }

    function dropFBO(f) {
      if (!f || !gl) return;
      gl.deleteTexture(f.tex);
      gl.deleteFramebuffer(f.fbo);
    }

    function dropPair(p) {
      if (!p) return;
      dropFBO(p.read);
      dropFBO(p.write);
    }

    function dropFluid() {
      dropPair(velocity);
      dropPair(pressure);
      dropPair(dyeRT);
      dropFBO(divergence);
      velocity = pressure = dyeRT = null;
      divergence = null;
      gridW = gridH = 0;
    }

    function dropParticles() {
      dropPair(particleData);
      particleData = null;
      if (gl && particleUVs) gl.deleteBuffer(particleUVs);
      particleUVs = null;
      partSide = partCount = 0;
    }

    /* -------------------------------------------------------- setup */

    function init() {
      const opts = {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: 'high-performance',
      };
      let gl2 = true;
      let ctx = canvas.getContext('webgl2', opts);
      if (!ctx) {
        gl2 = false;
        ctx =
          canvas.getContext('webgl', opts) ||
          canvas.getContext('experimental-webgl');
      }
      if (!ctx) return false;
      gl = ctx;

      const vtf = gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS);
      if (!vtf || vtf < 1) return false;

      fmt = pickFormat(gl, gl2);
      if (!fmt) return false;

      const range = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE);
      maxPoint = range && range.length > 1 ? range[1] : 1;

      const hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
      const prelude =
        'precision ' + (hp && hp.precision > 0 ? 'highp' : 'mediump') + ' float;\n';

      const fluidPasses = {
        advect: ADVECT,
        divergence: DIVERGENCE,
        pressureSolve: PRESSURE_SOLVE,
        pressureGradient: PRESSURE_GRADIENT,
        mouseForce: MOUSE_FORCE,
        mouseDye: MOUSE_DYE,
      };
      progs = {};
      for (const key in fluidPasses) {
        const p = makeProgram(gl, FLUID_VERT, fluidPasses[key], prelude, 'vertexPosition');
        if (!p) return false;
        progs[key] = p;
      }

      const planePasses = {
        particleInit: PARTICLE_INIT,
        particleStep: PARTICLE_STEP,
        screenTexture: QUAD_TEXTURE,
      };
      for (const key in planePasses) {
        const p = makeProgram(gl, PLANE_VERT, planePasses[key], prelude, 'vertexPosition');
        if (!p) return false;
        progs[key] = p;
      }

      const pt = makeProgram(gl, PARTICLE_VERT, PARTICLE_FRAG, prelude, 'particleUV');
      if (!pt) return false;
      progs.particleRender = pt;

      quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
        gl.STATIC_DRAW
      );
      gl.enableVertexAttribArray(0);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.disable(gl.DITHER);
      return true;
    }

    function buildFluid(w, h) {
      if (!gl || !fmt) return;
      dropFluid();
      gridW = w;
      gridH = h;

      const mk = () => makeFBO(gl, w, h, fmt);
      const va = mk();
      const vb = mk();
      const pa = mk();
      const pb = mk();
      const da = makeFBO(gl, w, h, fmt, true);
      const db = makeFBO(gl, w, h, fmt, true);
      divergence = mk();
      if (!va || !vb || !pa || !pb || !da || !db || !divergence) {
        host.classList.add('nebula-failed');
        return;
      }
      velocity = { read: va, write: vb };
      pressure = { read: pa, write: pb };
      dyeRT = { read: da, write: db };
      warmed = false;
      warmupRemaining = 0;
    }

    function buildParticles(side) {
      if (!gl || !fmt) return;
      dropParticles();
      partSide = side;
      partCount = side * side;

      const pa = makeFBO(gl, side, side, fmt);
      const pb = makeFBO(gl, side, side, fmt);
      if (!pa || !pb) {
        host.classList.add('nebula-failed');
        return;
      }
      particleData = { read: pa, write: pb };

      const uvs = new Float32Array(partCount * 2);
      for (let i = 0; i < side; i++) {
        for (let j = 0; j < side; j++) {
          const k = (i * side + j) * 2;
          uvs[k] = i / side;
          uvs[k + 1] = j / side;
        }
      }
      particleUVs = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, particleUVs);
      gl.bufferData(gl.ARRAY_BUFFER, uvs, gl.STATIC_DRAW);

      bindQuad();
      use(progs.particleInit);
      u1f(progs.particleInit, 'cellSize', 1 / side);
      blit(particleData.write);
      swap(particleData);
      warmed = false;
      warmupRemaining = 0;
    }

    /* --------------------------------------------------------- stir */

    function stirPointer() {
      const ptr = pointer;
      if (!stroke.live && elapsed >= stroke.next) {
        const r = () => Math.random() * 1.2 - 0.6;
        stroke.fromX = r();
        stroke.fromY = r();
        stroke.toX = r();
        stroke.toY = r();
        stroke.start = elapsed;
        stroke.end = elapsed + STIR_STROKE;
        stroke.live = true;
        ptr.x = stroke.fromX;
        ptr.y = stroke.fromY;
        ptr.lastX = ptr.x;
        ptr.lastY = ptr.y;
        return false;
      }
      if (!stroke.live) return false;

      const t = (elapsed - stroke.start) / (stroke.end - stroke.start);
      if (t >= 1) {
        stroke.live = false;
        stroke.next =
          elapsed + STIR_PAUSE_MIN + Math.random() * (STIR_PAUSE_MAX - STIR_PAUSE_MIN);
        return false;
      }
      const e = t * t * (3 - 2 * t);
      ptr.x = stroke.fromX + (stroke.toX - stroke.fromX) * e;
      ptr.y = stroke.fromY + (stroke.toY - stroke.fromY) * e;
      return true;
    }

    /* --------------------------------------------------------- step */

    function stepFluid(dt, down) {
      if (!gl || !velocity || !pressure || !dyeRT || !divergence) return;
      bindQuad();

      const rdx = 1 / CELL_SIZE;
      const halfrdx = 0.5 * rdx;

      const ad = progs.advect;
      use(ad);
      fluidUniforms(ad);
      u1f(ad, 'dt', dt);
      u1f(ad, 'rdx', rdx);
      bindTex(ad, 'target', velocity.read.tex, 0);
      bindTex(ad, 'velocity', velocity.read.tex, 1);
      blit(velocity.write);
      swap(velocity);

      const mf = progs.mouseForce;
      use(mf);
      fluidUniforms(mf);
      u1f(mf, 'dt', dt);
      u1f(mf, 'dx', CELL_SIZE);
      u1f(mf, 'uDecay', decayFor(VELOCITY_DECAY, dt, 1));
      u1f(mf, 'uStrength', cfg.strength / 5);
      mouseUniforms(mf, down);
      bindTex(mf, 'velocity', velocity.read.tex, 0);
      blit(velocity.write);
      swap(velocity);

      const dv = progs.divergence;
      use(dv);
      fluidUniforms(dv);
      u1f(dv, 'halfrdx', halfrdx);
      bindTex(dv, 'velocity', velocity.read.tex, 0);
      blit(divergence);

      const ps = progs.pressureSolve;
      use(ps);
      fluidUniforms(ps);
      u1f(ps, 'alpha', -CELL_SIZE * CELL_SIZE);
      bindTex(ps, 'divergence', divergence.tex, 1);
      const iters = Math.max(1, Math.round(effectiveIterations()));
      for (let i = 0; i < iters; i++) {
        bindTex(ps, 'pressure', pressure.read.tex, 0);
        blit(pressure.write);
        swap(pressure);
      }

      const pg = progs.pressureGradient;
      use(pg);
      fluidUniforms(pg);
      u1f(pg, 'halfrdx', halfrdx);
      bindTex(pg, 'pressure', pressure.read.tex, 0);
      bindTex(pg, 'velocity', velocity.read.tex, 1);
      blit(velocity.write);
      swap(velocity);

      const low = toRGB(cfg.colors.slow);
      const high = toRGB(cfg.colors.fast);
      const glint = toRGB(cfg.colors.glint);
      const k = cfg.dye.fade / 5;
      const md = progs.mouseDye;
      use(md);
      fluidUniforms(md);
      u1f(md, 'dt', dt);
      u1f(md, 'dx', CELL_SIZE);
      u3f(md, 'uDecay', [
        decayFor(DYE_DECAY[0], dt, k),
        decayFor(DYE_DECAY[1], dt, k),
        decayFor(DYE_DECAY[2], dt, k),
      ]);
      u3f(md, 'uLow', [
        low[0] * DYE_LOW_SCALE,
        low[1] * DYE_LOW_SCALE,
        low[2] * DYE_LOW_SCALE,
      ]);
      u3f(md, 'uHigh', [
        high[0] * DYE_HIGH_SCALE,
        high[1] * DYE_HIGH_SCALE,
        high[2] * DYE_HIGH_SCALE,
      ]);
      u3f(md, 'uGlint', glint);
      mouseUniforms(md, down);
      bindTex(md, 'dye', dyeRT.read.tex, 0);
      blit(dyeRT.write);
      swap(dyeRT);

      use(ad);
      fluidUniforms(ad);
      u1f(ad, 'dt', dt);
      u1f(ad, 'rdx', rdx);
      bindTex(ad, 'target', dyeRT.read.tex, 0);
      bindTex(ad, 'velocity', velocity.read.tex, 1);
      blit(dyeRT.write);
      swap(dyeRT);
    }

    function stepParticles(dt) {
      if (!gl || !particleData || !velocity) return;
      bindQuad();

      const sp = progs.particleStep;
      use(sp);
      u1f(sp, 'dt', dt);
      const inertia = cfg.particles.inertia;
      u1f(
        sp,
        'dragCoefficient',
        inertia <= 0 ? 1 : 1 - Math.exp(-dt / (inertia * 0.05))
      );
      u2f(sp, 'flowScale', 1 / (CELL_SIZE * aspect), 1 / CELL_SIZE);
      bindTex(sp, 'particleData', particleData.read.tex, 0);
      bindTex(sp, 'flowVelocityField', velocity.read.tex, 1);
      blit(particleData.write);
      swap(particleData);
    }

    /* ------------------------------------------------------- render */

    function render() {
      if (!gl || !particleData || !dyeRT) return;

      const bg = toRGB(cfg.background);
      target(null);
      gl.clearColor(bg[0], bg[1], bg[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.SRC_ALPHA);
      gl.blendEquation(gl.FUNC_ADD);

      const pr = progs.particleRender;
      use(pr);
      u1f(
        pr,
        'uPointSize',
        Math.min(maxPoint, Math.max(1, cfg.particles.size * dpr))
      );
      u3f(pr, 'uSlow', toRGB(cfg.colors.slow));
      u3f(pr, 'uFast', toRGB(cfg.colors.fast));
      u3f(pr, 'uGlint', toRGB(cfg.colors.glint));
      bindTex(pr, 'particleData', particleData.read.tex, 0);
      bindParticleUVs();
      target(null);
      gl.drawArrays(gl.POINTS, 0, partCount);

      if (cfg.dye.show) {
        const st = progs.screenTexture;
        use(st);
        bindTex(st, 'texture', dyeRT.read.tex, 0);
        bindQuad();
        target(null);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      gl.disable(gl.BLEND);
    }

    /* ------------------------------------------------------- resize */

    function resize() {
      if (!gl || disposed) return;
      dpr = Math.min(window.devicePixelRatio || 1, QUALITY.dprCap);
      const cssW = Math.max(1, host.clientWidth || window.innerWidth);
      const cssH = Math.max(1, host.clientHeight || window.innerHeight);
      const cw = Math.max(1, Math.round(cssW * dpr));
      const ch = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }

      // Keep the pointer/simulation aspect current even while a grid
      // rebuild is debounced. The grid is a sampling density, not the
      // source of truth for the clip-space aspect transform.
      aspect = cssW / cssH;

      const s = fluidScale(effectiveDetail());
      const w = Math.max(8, Math.min(GRID_MAX, Math.round(cssW * s)));
      const h = Math.max(8, Math.min(GRID_MAX, Math.round(cssH * s)));
      pendingGridW = w;
      pendingGridH = h;

      if (!gridW || !gridH || !velocity || !pressure || !dyeRT) {
        gridRebuildAt = 0;
        buildFluid(w, h);
      } else {
        const changed =
          Math.abs(w - gridW) / Math.max(1, gridW) > QUALITY.gridChange ||
          Math.abs(h - gridH) / Math.max(1, gridH) > QUALITY.gridChange;

        if (changed) {
          if (
            gridRebuildAt === 0 ||
            debounceGridW !== w ||
            debounceGridH !== h
          ) {
            debounceGridW = w;
            debounceGridH = h;
            gridRebuildAt = nowMs() + QUALITY.rebuildDelay;
          }
        } else {
          gridRebuildAt = 0;
          debounceGridW = w;
          debounceGridH = h;
        }
      }

      const side = particleSide(effectiveParticleCount());
      if (side !== partSide) buildParticles(side);
    }

    /* --------------------------------------------------------- loop */

    function loop(now) {
      if (disposed) return;
      raf = requestAnimationFrame(loop);
      if (!pageVisible) {
        lastNow = now;
        return;
      }
      const dt = lastNow ? Math.min((now - lastNow) / 1000, 0.05) : 0;
      lastNow = now;
      resize();

      if (gridRebuildAt && now >= gridRebuildAt) {
        gridRebuildAt = 0;
        if (pendingGridW && pendingGridH) buildFluid(pendingGridW, pendingGridH);
      }

      const ptr = pointer;

      if (!warmed && velocity && particleData) {
        if (!cfg.stir) {
          warmed = true;
          warmupRemaining = 0;
        } else {
          if (warmupRemaining <= 0) {
            warmupRemaining = reduceMotion ? QUALITY.stillWarmup : QUALITY.warmup;
          }

          // Chunk the pre-roll so a phone does not spend hundreds of
          // milliseconds inside one first-frame task.
          const warmStart = nowMs();
          let warmSteps = 0;
          while (
            warmupRemaining > 0 &&
            warmSteps < QUALITY.warmupStepsPerFrame &&
            nowMs() - warmStart < 12
          ) {
            elapsed += STEP;
            const down = stirPointer();
            stepFluid(STEP, down);
            stepParticles(STEP);
            ptr.lastX = ptr.x;
            ptr.lastY = ptr.y;
            warmupRemaining--;
            warmSteps++;
          }

          if (warmupRemaining <= 0) warmed = true;
        }
      }

      if (!reduceMotion && dt > 0 && warmed) {
        elapsed += dt;
        const hovering = ptr.over && ptr.known && now - ptr.moveAt < HOVER_HOLD;
        if (hovering) {
          if (!ptrDrove) {
            ptr.lastX = ptr.x;
            ptr.lastY = ptr.y;
          }
          if (stroke.live) {
            stroke.live = false;
            stroke.next = elapsed + STIR_PAUSE_MIN;
          }
        }
        ptrDrove = hovering;
        const down = hovering || (cfg.stir ? stirPointer() : false);
        stepFluid(dt, down);
        stepParticles(dt);
        ptr.lastX = ptr.x;
        ptr.lastY = ptr.y;
      }
      render();
    }

    /* ---------------------------------------------------- listeners */

    if (!init()) {
      host.classList.add('nebula-failed');
      return;
    }

    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
    if (ro) ro.observe(host);
    window.addEventListener('resize', resize);

    const onVisibility = () => {
      pageVisible = document.visibilityState !== 'hidden';
      lastNow = 0;
    };
    document.addEventListener('visibilitychange', onVisibility);

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reduceMotion = mq.matches;
    const onMQ = (e) => {
      reduceMotion = e.matches;
      gridW = gridH = 0;
      resize();
    };
    if (mq.addEventListener) mq.addEventListener('change', onMQ);
    else if (mq.addListener) mq.addListener(onMQ);

    function updatePointerFromClient(clientX, clientY) {
      const rect = host.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = ((rect.height - (clientY - rect.top)) / rect.height) * 2 - 1;
      if (!pointer.known) {
        pointer.lastX = pointer.x;
        pointer.lastY = pointer.y;
      }
      pointer.known = true;
    }

    function track(e) {
      updatePointerFromClient(e.clientX, e.clientY);
    }

    let activePointerId = null;

    const onPointerDown = (e) => {
      if (e.pointerType === 'touch') {
        if (activePointerId !== null && e.pointerId !== activePointerId) return;
        activePointerId = e.pointerId;
      }
      track(e);
      pointer.over = true;
      pointer.moveAt = nowMs();
    };

    const onPointerMove = (e) => {
      if (
        e.pointerType === 'touch' &&
        activePointerId !== null &&
        e.pointerId !== activePointerId
      ) {
        return;
      }
      track(e);
      pointer.over = true;
      pointer.moveAt = nowMs();
    };

    const onPointerEnd = (e) => {
      if (e.pointerType !== 'touch') return;
      if (activePointerId !== null && e.pointerId !== activePointerId) return;
      activePointerId = null;
      pointer.over = false;
      pointer.known = false;
    };

    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerEnd, { passive: true });
    window.addEventListener('pointercancel', onPointerEnd, { passive: true });

    /* Touch Events remain useful while the browser owns a scroll gesture
       and has cancelled the corresponding Pointer Events. All listeners
       are passive, so page scrolling is never blocked. */
    let activeTouchId = null;

    function activeTouchFromEvent(e) {
      const touches = e.changedTouches;
      for (let i = 0; i < touches.length; i++) {
        const touch = touches[i];
        if (activeTouchId === null || touch.identifier === activeTouchId) {
          return touch;
        }
      }
      return null;
    }

    const onTouchStart = (e) => {
      if (activeTouchId === null && e.changedTouches.length) {
        activeTouchId = e.changedTouches[0].identifier;
      }
      const touch = activeTouchFromEvent(e);
      if (!touch) return;
      updatePointerFromClient(touch.clientX, touch.clientY);
      pointer.over = true;
      pointer.moveAt = nowMs();
    };

    const onTouchMove = (e) => {
      const touch = activeTouchFromEvent(e);
      if (!touch) return;
      updatePointerFromClient(touch.clientX, touch.clientY);
      pointer.over = true;
      pointer.moveAt = nowMs();
    };

    const onTouchEnd = (e) => {
      let endedActiveTouch = activeTouchId === null;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === activeTouchId) {
          endedActiveTouch = true;
          break;
        }
      }
      if (!endedActiveTouch) return;
      activeTouchId = null;
      pointer.over = false;
      pointer.known = false;
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });

    const onLeave = () => {
      pointer.over = false;
      pointer.known = false;
      activePointerId = null;
    };

    document.documentElement.addEventListener('mouseleave', onLeave);
    window.addEventListener('blur', onLeave);

    const onLost = (e) => {
      e.preventDefault();
      cancelAnimationFrame(raf);
    };
    const onRestored = () => {
      if (disposed) return;
      lastNow = 0;
      gridW = gridH = 0;
      partSide = 0;
      warmupRemaining = 0;
      host.classList.remove('nebula-failed');
      if (init()) {
        resize();
        raf = requestAnimationFrame(loop);
      } else {
        host.classList.add('nebula-failed');
      }
    };
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);

    resize();
    raf = requestAnimationFrame(loop);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
