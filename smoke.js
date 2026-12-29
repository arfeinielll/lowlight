// Live smoke behind the page, five looks for the themes, see themes.js. It drifts and is lit by itself and does not react to the mouse: the owner did not like that.
// "Veils" are pieces of the same picture laid over the list: under the top bar cards dissolve into the smoke, with no dark strip.
const smoke = (() => {
  // The smoke must stay a background and not pull the eyes from the films: keep it slow, dark and soft.
  const VERT = `#version 300 es
out vec2 uv; void main() { vec2 a = vec2(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1); uv = a * .5 + .5; gl_Position = vec4(a, 0, 1); }`;
  const TOOLS = `#version 300 es
precision highp float;
uniform float aspect, time, bright; uniform vec2 size;
float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p, int n) { float s = 0., a = .5; for (int i = 0; i < n; i++) { s += a * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.1; a *= .5; } return s + a * .5; }
float lamp(vec2 p, vec2 at, float size) { p -= at; return exp(-dot(p, p) * size); }
`;
  const START = `
in vec2 uv; out vec4 o;
`, END = `
void main() { float t = time; vec2 p = uv * vec2(aspect, 1.);
  o = vec4(look(p, t) + (h(gl_FragCoord.xy + fract(t) * 91.) - .5) / 160., 1); }`;
  // "extra" is what is drawn as separate small things: threads or grains. before: into a texture that look() then reads, after: over the picture.
  // Every look: speed, brightness and vec3 look(place, time). The first colour in each is the background, the same as --b in themes.css.
  const LOOKS = {
    // Soft clouds, two lamps wander slowly behind them.
    clouds: { speed: .045, bright: .52, code: `
vec3 look(vec2 p, float t) {
  vec2 q = p - vec2(t * .30, t * .42) + 20.;
  vec2 w = vec2(fbm(q * 1.5 + vec2(0, t * .5), 4), fbm(q * 1.5 + vec2(5.2 - t * .4, 1.3), 4));
  vec2 v = vec2(fbm(q * 1.7 + 1.7 * w + vec2(1.7 + t * .7, 9.2), 5), fbm(q * 1.7 + 1.7 * w + vec2(8.3, 2.8 - t * .6), 5));
  float s = fbm(q * 1.4 + 1.6 * v, 6);
  float light = .09
    + .25 * lamp(p, vec2(aspect * (.72 + .15 * sin(t * 1.9)), .78 + .12 * cos(t * 1.4)), 1.9)
    + .15 * lamp(p, vec2(aspect * (.40 + .20 * sin(t * 1.2 + 2.)), .28 + .16 * sin(t * 1.6)), 2.6);
  float c = smoothstep(.20, .92, s) * light * bright;
  return vec3(.030, .042, .050) + mix(vec3(.50, .64, .66), vec3(.98, .95, .82), smoothstep(.05, .22, c)) * c;
}` },
    // Cigarette smoke: hundreds of separate fine threads rise and fold, where they lie close together it is brighter.
    silk: { speed: .05, bright: .43, code: `
uniform sampler2D threads;
vec3 look(vec2 p, float t) {
  vec2 sum = texelFetch(threads, ivec2(gl_FragCoord.xy), 0).rg;
  float a = 1. - exp(-sum.x * .30), b = 1. - exp(-sum.y * .26);
  float c = a * (.18 + .82 * a) * (.55 + .45 * smoothstep(1.2, .2, p.y)) + b * (.18 + .82 * b) * .42 * smoothstep(1.25, .1, p.y);
  c += .045 * fbm(p * 1.3 - vec2(0, t), 3);
  return vec3(.024, .026, .031) + mix(vec3(.50, .57, .72), vec3(.97, .97, .99), smoothstep(.05, .75, c)) * c * bright;
}`,
      before: { strips: true, count: 1000, steps: 240, vert: `
uniform int count, steps; out float side; out vec2 glow;
vec2 at(float s, float v, float seed, float base, float wide) {
  float t = time, y = v * 1.5 - .18, g = smoothstep(-.15, 1.15, y);
  vec2 p = vec2(base + s * wide * (.10 + g), y);
  p.x += (vn(vec2(y * 1.1 - t * 1.6, seed)) - .5) * .55 * (.30 + g);
  p.x += (vn(vec2(s * 2.2 + seed, y * 1.7 - t * 2.3)) - .5) * (.08 + .62 * g);
  p.x += (vn(vec2(s * 5.0 + seed * 2.3, y * 3.4 - t * 3.2)) - .5) * (.02 + .24 * g);
  p.x += (vn(vec2(s * 13. + seed * 3.1, y * 6.0 - t * 4.5)) - .5) * .09 * g * g;
  p.y += (vn(vec2(s * 3.0 + seed * 1.7, y * 3.2 - t * 2.8)) - .5) * .42 * g * g;
  p.x += (vn(vec2(s * 70. + seed, y * 1.6 - t * 1.2)) - .5) * .016 * (.2 + g); // single fibres leave the sheet
  return p;
}
void main() {
  int half_ = count / 2; bool second = gl_InstanceID >= half_;
  float i = float(second ? gl_InstanceID - half_ : gl_InstanceID), luck = h(vec2(i, second ? 5. : 9.));
  float s = (i + h(vec2(i, 2.))) / float(half_) - .5, v = float(gl_VertexID / 2) / float(steps);
  float seed = second ? 11.3 : 3.7, base = aspect * (second ? .47 : .80), wide = second ? .26 : .20;
  vec2 a = at(s, v, seed, base, wide), b = at(s, v + .004, seed, base, wide), d = normalize(b - a + vec2(0, 1e-6));
  side = float(gl_VertexID % 2) * 2. - 1.;
  vec2 pos = a + vec2(-d.y, d.x) * side * 1.6 / size.y; // the thread is a little over a pixel wide, with soft sides
  float lum = (.12 + 2.2 * luck * luck * luck) * (.35 + 1.3 * vn(vec2(s * 26. + seed, v * 2. - time))) * smoothstep(.5, .42, abs(s)) * size.y / float(count) * 1.25 * smoothstep(-.35, .95, a.y); // thin at the bottom, where all the threads are together
  glow = second ? vec2(0, lum) : vec2(lum, 0);
  gl_Position = vec4(pos / vec2(aspect, 1.) * 2. - 1., 0, 1);
}`, frag: `
in float side; in vec2 glow;
void main() { float k = 1. - side * side; o = vec4(glow * k * k, 0, 1); }` } },
    // The beam of a film projector in a hall full of smoke.
    beam: { speed: .05, bright: .34, code: `
vec3 look(vec2 p, float t) {
  vec2 from = vec2(aspect * 1.03, 1.16), to = vec2(aspect * .30, .0), d = p - from, k = normalize(to - from);
  float along = dot(d, k), side = dot(d, vec2(-k.y, k.x)) / (along * .27 + .035);
  // light and dark places of the frame make long rays
  float rays = .6 * smoothstep(.25, .8, vn(vec2(side * 2.6 + 9., t * 2.2))) + .4 * smoothstep(.2, .85, vn(vec2(side * 8. + 3., t * 3.1 + 5.)));
  float cone = exp(-pow(abs(side), 2.6) * 1.1) * smoothstep(-.1, .35, along);
  vec2 q = p * vec2(1.25, 1.6) - vec2(-t * .55, t * .20) + 12.;
  vec2 w = vec2(fbm(q + vec2(0, t * .6), 4), fbm(q + vec2(5.2, 1.3 - t * .5), 4));
  float s = smoothstep(.22, .86, fbm(q * 1.3 + 1.9 * w, 6));
  float c = cone * (.30 + .95 * rays) * (.34 + .72 * s) * (1.0 / (.55 + along)) * bright + .016 * s;
  return vec3(.031, .031, .036) + mix(vec3(.62, .66, .78), vec3(1., .93, .78), smoothstep(.02, .20, c)) * c;
}` },
    // The beetle of the logo lies in the dark, made of grains, and slowly falls into ash that the wind carries away.
    ash: { speed: .045, bright: .36, code: `
vec3 look(vec2 p, float t) {
  float s = fbm(p * vec2(1.2, 1.7) - vec2(t * .5, t * .3) + 1.4 * fbm(p * 1.5 + t * .2, 3), 4);
  return vec3(.031, .035, .043) + vec3(.36, .40, .46) * smoothstep(.45, .95, s) * .09;
}`,
      after: { grains: true, vert: `
in vec3 grain; out vec4 ink; out float half_;
uniform vec2 shape; // the beetle in grains
void main() {
  float t = time, r = h(grain.xy + 3.7), r2 = h(grain.yx * 1.7 + 9.1);
  float cell = .84 * size.y / shape.y; if (cell >= 1.) cell = floor(cell + .5); // whole pixels: the grains stay sharp
  // in a narrow window the beetle lies under the text, so it is darker there, see the end
  vec2 mid = floor(size * vec2(aspect > 1. ? .695 : .60, .49));
  vec2 home = mid + (grain.xy - floor(shape * .5) + .5) * cell, q = grain.xy / shape;
  // the right and the upper side crumble more, the middle holds
  float loose = smoothstep(.15, 1.1, q.x * .75 + q.y * .45 + (vn(q * 5. + 2.) - .5) * .5);
  float flown = 0., alpha = 1.;
  if (r < .06 + .74 * loose) {
    float turn = fract(t * .34 + vn(q * 2.6 + 7.) * 1.1 + r2 * .42), rest = .42;
    alpha = smoothstep(0., .10, turn);
    flown = max(0., (turn - rest) / (1. - rest));
  }
  vec2 go = vec2(.62, .40) * pow(flown, 1.6) * (.55 + .75 * r2);
  vec2 f = q * vec2(shape.x / shape.y, 1.);
  go += (vec2(vn(f * 3.2 + vec2(flown * 1.6 - t * .5, 4.)), vn(f * 3.2 + vec2(8., flown * 1.6 - t * .4))) - .5) * .55 * flown;
  go += (vec2(vn(f * 11. + flown * 3.), vn(f * 11. + 5. - flown * 3.)) - .5) * .12 * flown;
  vec2 pos = home + go * size.y;
  alpha *= pow(1. - flown, .8);
  float big = cell * mix(1., .55 + .5 * r2, smoothstep(0., .3, flown));
  half_ = max(big, 1.) * .5;
  gl_PointSize = half_ * 2. + 2.;
  ink = vec4((grain.z > 1.5 ? vec3(.93, .92, .90) : vec3(.40, .45, .54)) * bright * (.72 + .28 * r2) * mix(.55, 1., smoothstep(1.2, 1.9, aspect)), alpha * min(1., cell));
  gl_Position = vec4(pos / size * 2. - 1., 0, 1);
}`, frag: `
in vec4 ink; in float half_;
void main() {
  vec2 d = abs(gl_PointCoord - .5) * (half_ * 2. + 2.);
  vec2 k = clamp(half_ + .5 - d, 0., 1.); // soft edges only for the flying ones, the rest lie exactly on pixels
  o = vec4(ink.rgb, ink.a * k.x * k.y);
}` } },
    // A far fire: heavy smoke lies at the bottom and is lit red from below, the top is dark.
    glow: { speed: .05, bright: .60, code: `
vec3 look(vec2 p, float t) {
  float sum = 0., heat = 0.;
  for (int i = 0; i < 3; i++) {
    float f = float(i); vec2 q = p * vec2(.85 + f * .35, 1.9 + f * .5) + vec2((f - 1.4) * t * .55 + f * 7.3, -t * .30 + f * 3.1) + 10.;
    float n = fbm(q + 1.5 * vec2(fbm(q * 1.2 + t * .3, 4), fbm(q * 1.2 + 4.7 - t * .25, 4)), 5);
    float top = .30 + .30 * f + (vn(vec2(p.x * 1.1 + f * 5. - t * .4, t * .5 + f)) - .5) * .5;
    float d = smoothstep(.30, .84, n) * smoothstep(top + .34, top - .40, p.y);
    sum += d * (.75 - .18 * f); heat += d * exp(-p.y * (3.2 - f * .4));
  }
  float place = .45 + .55 * lamp(vec2(p.x, 0), vec2(aspect * (.66 + .10 * sin(t * 1.1)), 0), 1.1);
  sum *= place; heat *= place;
  return vec3(.036, .024, .026) + (vec3(.42, .070, .060) * sum * .62 + vec3(.62, .20, .07) * heat * heat * .42) * bright;
}` },
  };
  // Always the full quality, one point of the picture for one of the page. There is no lighter version on purpose: the owner found it ugly.
  // Without a video card the themes are not offered at all, see themes.js.
  const FPS = 90;
  let gl, cv, now, look, soft = null, veils = [], ready = {}, on = null, wanted = null, raf = 0, last = 0, time = 40;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  const setup = () => {
    cv = document.createElement("canvas");
    gl = cv.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance", failIfMajorPerformanceCaveat: true });
    if (!gl) return false;
    gl.getExtension("EXT_color_buffer_float");
    // The video card can restart, for example when its driver is updated. Everything made on it is gone then:
    // the page stays on its plain dark background, and the smoke is made anew when the card is back.
    cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); document.documentElement.classList.remove("live"); cancelAnimationFrame(raf); on = null; });
    cv.addEventListener("webglcontextrestored", () => { ready = {}; soft = null; gl.getExtension("EXT_color_buffer_float"); run(wanted); });
    document.querySelector(".air").append(cv);
    for (const box of [document.querySelector(".bar"), document.querySelector(".filters")]) {
      const c = document.createElement("canvas");
      c.className = "veil"; box.prepend(c);
      veils.push({ c, x: c.getContext("2d", { alpha: false }) });
    }
    addEventListener("resize", fit);
    calm.addEventListener("change", () => { if (on) start(); });
    return true;
  };
  const program = (vert, frag) => {
    const p = gl.createProgram();
    for (const [kind, text] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
      const s = gl.createShader(kind);
      gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, "grain");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error([...gl.getAttachedShaders(p)].map((s) => gl.getShaderInfoLog(s)).join(" "));
    const u = {};
    for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) { const { name } = gl.getActiveUniform(p, i); u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  };
  const small = (d) => program(TOOLS + d.vert, TOOLS + "out vec4 o;" + d.frag);
  const grains = () => {
    const { w, h, bits } = BEETLE, b = Uint8Array.from(atob(bits), (c) => c.charCodeAt(0)), list = [];
    for (let i = 0; i < w * h; i++) { const v = b[i >> 2] >> (i % 4 * 2) & 3; if (v) list.push(i % w, h - 1 - Math.floor(i / w), v); }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(list), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    return { vao, n: list.length / 3 };
  };
  const choose = (name) => {
    look = LOOKS[name];
    now = ready[name] ??= {
      main: program(VERT, TOOLS + START + look.code + END),
      before: look.before && small(look.before),
      after: look.after && { ...small(look.after), ...grains() },
    };
    if (now.before) { softTarget(4, 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); } // fails here, before the theme is shown, and not in every frame
  };
  // The threads are added up here, with room for sums above one.
  const softTarget = (w, hgt) => {
    if (!soft) { soft = { t: gl.createTexture(), f: gl.createFramebuffer() }; gl.bindTexture(gl.TEXTURE_2D, soft.t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); }
    gl.bindTexture(gl.TEXTURE_2D, soft.t);
    gl.bindFramebuffer(gl.FRAMEBUFFER, soft.f);
    if (soft.w === w && soft.h === hgt) return;
    soft.w = w; soft.h = hgt;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, hgt, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, soft.t, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("нет точных картинок");
  };
  const paint = (w, hgt) => {
    if (cv.width !== w || cv.height !== hgt) { cv.width = w; cv.height = hgt; }
    gl.viewport(0, 0, w, hgt);
    const use = ({ p, u }) => {
      gl.useProgram(p);
      gl.uniform1f(u.aspect, cv.clientWidth / cv.clientHeight || 1.8); gl.uniform1f(u.time, time); gl.uniform1f(u.bright, look.bright);
      gl.uniform2f(u.size, w, hgt);
      return u;
    };
    if (now.before) {
      const u = use(now.before), { count, steps } = look.before;
      softTarget(w, hgt);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1i(u.count, count); gl.uniform1i(u.steps, steps);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, steps * 2 + 2, count);
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    use(now.main);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (now.after) {
      const u = use(now.after);
      gl.uniform2f(u.shape, BEETLE.w, BEETLE.h);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(now.after.vao);
      gl.drawArrays(gl.POINTS, 0, now.after.n);
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
    }
  };
  const fit = () => { if (on && calm.matches) frame(); };
  const frame = () => {
    // The size on the page, not innerWidth: that one includes the scrollbar, and then the veils do not match the smoke around them.
    const W = cv.clientWidth, H = cv.clientHeight;
    if (!W) return;
    paint(W, H);
    for (const { c, x } of veils) {
      const r = c.getBoundingClientRect();
      if (!r.width || r.top >= H) continue;
      const w = Math.round(r.width), hgt = Math.round(r.height);
      if (c.width !== w || c.height !== hgt) { c.width = w; c.height = hgt; }
      x.drawImage(cv, r.left, r.top, r.width, r.height, 0, 0, w, hgt);
    }
  };
  const loop = (at) => {
    raf = requestAnimationFrame(loop);
    if (at - last < 1000 / FPS - 2) return;
    time += Math.min(.1, (at - last) / 1000) * look.speed;
    last = at;
    frame();
  };
  const start = () => { cancelAnimationFrame(raf); if (calm.matches) frame(); else raf = requestAnimationFrame(loop); };
  // want: the name of a look, or null to switch the smoke off. Answers whether it worked.
  const run = (want) => {
    wanted = want;
    if (want === on || gl?.isContextLost()) return true; // a lost card: the look starts when it is back
    cancelAnimationFrame(raf);
    on = null;
    try { if (want && (gl || setup())) { choose(want); on = want; } } catch (e) { console.warn("Дым не запустился:", e.message); }
    document.documentElement.classList.toggle("live", !!on);
    if (on) start();
    return on === want;
  };
  run.jump = (t) => { time = t; }; // for checks: how the smoke looks later, one minute is about 3
  run.state = () => gl && [cv.width, cv.height];
  return run;
})();
