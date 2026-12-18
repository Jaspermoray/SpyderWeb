/* Jasper Coles Hood: shared background for every page.
   Caustic light (WebGL) over a spiking neural network (2D canvas), plus the
   water & neuron controls, depth gauge, copy buttons and tile bubbles. */
(() => {
  const root = document.documentElement;
  const reduceMQ = matchMedia("(prefers-reduced-motion: reduce)");
  const state = { ripple: true, neurons: true, paused: reduceMQ.matches, play: false, radius: 140, conn: 0.3, spont: 0.6 };
  // background layers are created here so pages only need to include this script
  const ensure = (id, tag, cls) => {
    let el = document.getElementById(id);
    if (!el) { el = document.createElement(tag); el.id = id; if (cls) el.className = cls; el.setAttribute("aria-hidden", "true"); document.body.prepend(el); }
    return el;
  };
  if (!document.querySelector(".sea")) { const s = document.createElement("div"); s.className = "sea"; s.setAttribute("aria-hidden", "true"); document.body.prepend(s); }
  const css = () => getComputedStyle(root);
  let colors = {};
  function readColors() {
    const s = css();
    colors = {
      dendrite: s.getPropertyValue("--dendrite").trim(),
      soma: s.getPropertyValue("--soma").trim(),
      spike: s.getPropertyValue("--spike").trim(),
      halo: s.getPropertyValue("--spike-halo").trim(),
      inh: s.getPropertyValue("--inh").trim(),
      inhHalo: s.getPropertyValue("--inh-halo").trim(),
      inhSoma: s.getPropertyValue("--inh-soma").trim(),
      caustic: s.getPropertyValue("--caustic").trim().split(",").map(v => parseFloat(v) / 255),
      causticStrength: parseFloat(s.getPropertyValue("--caustic-strength")) || 0.4,
      dark: s.colorScheme === "dark" || s.getPropertyValue("color-scheme").includes("dark")
    };
  }

  /* ---------------- caustic light (WebGL) ---------------- */
  const water = ensure("water", "canvas");
  const gl = water.getContext("webgl", { premultipliedAlpha: true, antialias: false, alpha: true });
  let glProg = null, uRes, uTime, uCol, uStr;
  if (gl) {
    const vs = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
    // Caustic pattern adapted from the well-known "tileable water caustic" shader (joltz0r / Dave Hoskins)
    const fs = `#ifdef GL_FRAGMENT_PRECISION_HIGH
      precision highp float;
      #else
      precision mediump float;
      #endif
      uniform vec2 res; uniform float time; uniform vec3 col; uniform float str;
      float caust(vec2 uv, float time) {
        vec2 p = uv * 6.28318 - 250.0;
        vec2 i = p; float c = 1.0; const float inten = 0.005;
        for (int n = 0; n < 5; n++) {
          float t = time * (1.0 - (3.5 / float(n + 1)));
          i = p + vec2(cos(t - i.x) + sin(t + i.y), sin(t - i.y) + cos(t + i.x));
          c += 1.0 / length(vec2(p.x / (sin(i.x + t) / inten), p.y / (cos(i.y + t) / inten)));
        }
        c /= 5.0;
        c = 1.17 - pow(c, 1.4);
        return pow(abs(c), 8.0);
      }
      void main(){
        vec2 uv = gl_FragCoord.xy / res.y;
        // two layers at different scales and angles hide the pattern's repetition
        mat2 rot = mat2(0.799, -0.602, 0.602, 0.799);
        float v = caust(uv * 0.8, time) * 0.65 + caust(rot * uv * 1.3 + vec2(0.37, 0.11), time * 0.83 + 5.0) * 0.5;
        float depth = gl_FragCoord.y / res.y;          // 1 at the surface (top), 0 at the bottom
        float a = clamp(v * str * mix(0.3, 1.0, depth * depth), 0.0, 0.9);
        gl_FragColor = vec4(col * a, a);   // premultiplied alpha
      }`;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null; };
    const v = sh(gl.VERTEX_SHADER, vs), f = sh(gl.FRAGMENT_SHADER, fs);
    if (v && f) {
      glProg = gl.createProgram(); gl.attachShader(glProg, v); gl.attachShader(glProg, f); gl.linkProgram(glProg);
      if (!gl.getProgramParameter(glProg, gl.LINK_STATUS)) glProg = null;
    }
    if (glProg) {
      gl.useProgram(glProg);
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, -1,1, 1,-1, 1,1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(glProg, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      uRes = gl.getUniformLocation(glProg, "res"); uTime = gl.getUniformLocation(glProg, "time");
      uCol = gl.getUniformLocation(glProg, "col"); uStr = gl.getUniformLocation(glProg, "str");
      gl.disable(gl.BLEND); gl.clearColor(0, 0, 0, 0);
    }
  }
  if (!glProg) water.style.display = "none";
  function drawWater(t) {
    if (!glProg) return;
    gl.viewport(0, 0, water.width, water.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!state.ripple) return;
    gl.uniform2f(uRes, water.width, water.height);
    gl.uniform1f(uTime, t * 0.00032 + 23.0);
    gl.uniform3f(uCol, colors.caustic[0], colors.caustic[1], colors.caustic[2]);
    gl.uniform1f(uStr, colors.causticStrength);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  /* ---------------- spiking network with morphology (2D canvas) ----------------
     Each neuron has a dendritic tree and an axon that branches into terminal boutons.
     Synapses exist only where a bouton sits close to another neuron's dendrite.
     AP: soma -> down the axon (splitting at branch points) -> boutons release onto synapses.
     PSP: synapse -> travels along the dendrite to the soma, attenuating with distance.
     Integration: each dendrite branch has a fast local potential (clustered, coincident
     input triggers a dendritic spike); the soma integrates PSPs with a ~350 ms time
     constant and fires when it crosses threshold. About one neuron in five is an inhibitory
     interneuron: compact, fast-spiking, with a dense local axon whose synapses push dendrites
     and somas below rest. Recurrent excitation recruits them, and they keep cascades in check.
     Background firing is a low, steady spontaneous rate; a click fires only the neurons under it. */
  const nc = ensure("neurons", "canvas");
  const ctx = nc.getContext("2d");
  const layer = document.createElement("canvas");
  const lctx = layer.getContext("2d");
  let W = 0, H = 0, dpr = 1;
  let neurons = [], branches = [], axonSegs = [], aps = [], psps = [], flashes = [], rings = [];
  const SPONT = 0.012;                              // spontaneous firings per neuron per second at 100%
  // excitation/inhibition balance (window.__P lets a test page override these)
  const P = Object.assign({ eW: 1.05, iW: 3.5, shunt: 3, gTau: 0.4 }, window.__P || {});
  const MAX_TRAVELERS = 750;
  const AP_SPEED = 240, PSP_SPEED = 95, DSPIKE_SPEED = 190;
  let rng = Math.random;                             // swapped for a seeded generator while growing
  const rand = (a, b) => a + rng() * (b - a);
  const seeded = seed => () => {                    // mulberry32
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let baseBranches = [], baseAxonSegs = [], synTotal = 0;

  // polyline helpers
  function mkPoly(pts) {
    const cum = [0];
    for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    return { pts, cum, len: cum[cum.length - 1] };
  }
  function at(poly, d) {
    const { pts, cum } = poly;
    if (d <= 0) return pts[0];
    if (d >= poly.len) return pts[pts.length - 1];
    let k = 1; while (cum[k] < d) k++;
    const f = (d - cum[k - 1]) / (cum[k] - cum[k - 1] || 1);
    return [pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f];
  }
  function walk(x, y, ang, len, step, wiggle) {
    const pts = [[x, y]];
    for (let s = 0; s < len; s += step) { ang += rand(-wiggle, wiggle); x += Math.cos(ang) * step; y += Math.sin(ang) * step; pts.push([x, y]); }
    return { pts, ang };
  }
  const strokePoly = (c, pts) => { c.moveTo(pts[0][0], pts[0][1]); for (let k = 1; k < pts.length; k++) c.lineTo(pts[k][0], pts[k][1]); };

  function build() {
    W = innerWidth || document.documentElement.clientWidth; H = innerHeight || document.documentElement.clientHeight;
    neurons = []; branches = []; axonSegs = []; aps = []; psps = []; flashes = [];
    if (W < 40 || H < 40) return false;               // frame not laid out yet; rebuilt once it has a size
    dpr = Math.min(devicePixelRatio || 1, 1.5);
    for (const c of [nc, layer]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    water.width = Math.round(W * 0.5); water.height = Math.round(H * 0.5);
    neurons = []; branches = []; axonSegs = []; aps = []; psps = []; flashes = [];

    const target = Math.round(Math.min(72, Math.max(18, (W * H) / 21000)));
    const cols = Math.max(3, Math.round(Math.sqrt(target * W / H))), rows = Math.max(3, Math.round(target / cols));
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = (c + 0.5 + rand(-0.4, 0.4)) * W / cols, y = (r + 0.5 + rand(-0.4, 0.4)) * H / rows;
      const inh = (c + 2 * r) % 4 === 0;              // 1 in 4, spread evenly (positions are jittered)
      const n = { id: neurons.length, seed: (Math.random() * 2 ** 31) | 0, inh, th: inh ? 0.7 : 1, x, y, r: inh ? rand(2.2, 2.8) : rand(2.6, 3.8), v: 0, refr: 0, flash: 0, touch: 0, dend: [], axon: [] };
      neurons.push(n);
      // dendrites: 4-6 primary branches, some bifurcate; each stored as a full path from the soma
      const nPrim = 4 + (Math.random() * 3 | 0);
      for (let k = 0; k < nPrim; k++) {
        const a0 = (k / nPrim) * Math.PI * 2 + rand(-0.4, 0.4);
        const main = walk(x, y, a0, rand(40, 72) * (inh ? 0.6 : 1), 6, 0.28);
        const addBranch = pts => { const b = Object.assign(mkPoly(pts), { owner: n, v: 0, refr: 0, glow: 0 }); branches.push(b); n.dend.push(b); };
        addBranch(main.pts);
        if (Math.random() < 0.6) {
          const split = 2 + (Math.random() * (main.pts.length - 3) | 0);
          const [sx, sy] = main.pts[split];
          const side = walk(sx, sy, main.ang + rand(0.5, 0.9) * (Math.random() < 0.5 ? -1 : 1), rand(18, 36), 6, 0.3);
          addBranch(main.pts.slice(0, split + 1).concat(side.pts.slice(1)));
        }
      }
      // axon: trunk -> (collateral) -> terminal twigs ending in boutons
      const ang = rand(0, Math.PI * 2);
      const seg = (pts, parent) => { const s = Object.assign(mkPoly(pts), { owner: n, children: [], boutons: [], glow: 0 }); axonSegs.push(s); n.axon.push(s); if (parent) parent.children.push(s); return s; };
      const trunkLen = inh ? rand(60, 120) : rand(110, 230);
      const t1 = walk(x, y, ang, trunkLen * 0.55, 7, 0.12);
      const s1 = seg(t1.pts, null);
      const t2 = walk(t1.pts[t1.pts.length - 1][0], t1.pts[t1.pts.length - 1][1], t1.ang, trunkLen * 0.45, 7, 0.12);
      const s2 = seg(t2.pts, s1);
      for (let q = 3; q < s2.pts.length; q += 3) s2.boutons.push({ d: s2.cum[q], x: s2.pts[q][0], y: s2.pts[q][1], synapses: [] });
      const twigs = (parent, baseAng, count, spread) => {
        const [ex, ey] = parent.pts[parent.pts.length - 1];
        for (let k = 0; k < count; k++) {
          const tw = walk(ex, ey, baseAng + (k - (count - 1) / 2) * spread + rand(-0.25, 0.25), rand(30, 62), 6, 0.22);
          const s = seg(tw.pts, parent);
          // en passant boutons along the twig, plus a terminal bouton at its tip
          for (let q = 1; q < s.pts.length; q += 1) s.boutons.push({ d: s.cum[q], x: s.pts[q][0], y: s.pts[q][1], synapses: [] });
          
        }
      };
      twigs(s2, t2.ang, inh ? 6 + (Math.random() * 3 | 0) : 3 + (Math.random() * 3 | 0), inh ? 0.75 : 0.7);   // basket-like local arbor
      {
        const c1 = walk(t1.pts[t1.pts.length - 1][0], t1.pts[t1.pts.length - 1][1], t1.ang + rand(0.6, 1.1) * (Math.random() < 0.5 ? -1 : 1), rand(45, 85), 7, 0.15);
        const cs = seg(c1.pts, s1);
        for (let q = 2; q < cs.pts.length; q += 2) cs.boutons.push({ d: cs.cum[q], x: cs.pts[q][0], y: cs.pts[q][1], synapses: [] });
        twigs(cs, c1.ang, 3, 0.7);
      }
    }

    baseBranches = branches.slice(); baseAxonSegs = axonSegs.slice();
    for (const n of neurons) { n.baseDend = n.dend.slice(); n.baseAxon = n.axon.slice(); }
    for (const sg of axonSegs) sg.baseChildren = sg.children.slice();
    wire(0, true);                                   // base wiring + guidance toward 4 targets, then frozen
    baseBranches = branches.slice(); baseAxonSegs = axonSegs.slice();
    for (const n of neurons) {
      n.baseDend = n.dend.slice(); n.baseAxon = n.axon.slice();
      const reached = new Set();
      n.axon.forEach(sg => sg.boutons.forEach(bt => bt.synapses.forEach(y => reached.add(y.branch.owner))));
      // long-range candidates for growth: the nearest neurons it doesn't reach yet
      n.far = neurons.filter(m => m !== n && !reached.has(m)).sort((a, b) => Math.hypot(a.x - n.x, a.y - n.y) - Math.hypot(b.x - n.x, b.y - n.y)).slice(0, 8)
        .filter(m => Math.hypot(m.x - n.x, m.y - n.y) < (n.inh ? 240 : 520));
    }
    for (const sg of axonSegs) sg.baseChildren = sg.children.slice();
    wire();
    return true;
  }

  /* Connectivity (slider, 0-1): grows the base trees. Dendrite tips extend and sprout side
     branches, axons send out new collaterals partway along their arbor, and the per-pair and
     per-bouton synapse limits and the axon-guidance reach all rise. Every grown part is drawn
     from the neuron's own seed and switched on above its own threshold, so turning the slider
     up only adds to the existing trees and turning it down prunes the same parts again. */
  function wire(L = state.conn, isBase = false) {
    if (!neurons.length) return;
    branches = baseBranches.slice(); axonSegs = baseAxonSegs.slice();
    for (const sg of axonSegs) { sg.children = sg.baseChildren.slice(); for (const bt of sg.boutons) bt.synapses = []; }
    for (const n of neurons) { n.dend = n.baseDend.slice(); n.axon = n.baseAxon.slice(); n.synCount = new Map(); }

    const grownBranch = (n, pts, from) => { const b = Object.assign(mkPoly(pts), { owner: n, v: 0, refr: 0, glow: 0, from }); branches.push(b); n.dend.push(b); };
    const grownSeg = (n, pts, parent, at) => {
      const sg = Object.assign(mkPoly(pts), { owner: n, children: [], boutons: [], glow: 0, at });
      axonSegs.push(sg); n.axon.push(sg); parent.children.push(sg); return sg;
    };
    const steerTo = (from, tgt) => {
      let [x0, y0] = from.pts[from.pts.length - 1];
      let ang = Math.atan2(tgt.y - y0, tgt.x - x0) + rand(-0.5, 0.5);
      const pts = [[x0, y0]], stop = rand(14, 26);
      for (let step = 0; step < 90; step++) {
        const ta = Math.atan2(tgt.y - y0, tgt.x - x0);
        let da = ta - ang; da = Math.atan2(Math.sin(da), Math.cos(da));
        ang += da * 0.22 + rand(-0.15, 0.15);
        x0 += Math.cos(ang) * 7; y0 += Math.sin(ang) * 7; pts.push([x0, y0]);
        if (Math.hypot(tgt.x - x0, tgt.y - y0) < stop) break;
      }
      return pts;
    };
    const addBoutons = (sg, from, every) => { for (let q = from; q < sg.pts.length; q += every) sg.boutons.push({ d: sg.cum[q], x: sg.pts[q][0], y: sg.pts[q][1], synapses: [] }); };
    if (!isBase) try {
      for (const n of neurons) {
        // long-range axons toward the nearest unreached neurons, nearer ones first
        n.far.forEach((m, j) => {
          if ((j + 0.5) / 8 >= L) return;
          let from = n.baseAxon[0], bd = Infinity;
          for (const sg of n.baseAxon) { const [ex, ey] = sg.pts[sg.pts.length - 1], d = Math.hypot(m.x - ex, m.y - ey); if (d < bd) { bd = d; from = sg; } }
          rng = seeded(n.seed ^ (m.id * 2654435761));
          const gs = grownSeg(n, steerTo(from, m), from);
          addBoutons(gs, Math.max(1, Math.floor(gs.pts.length * 0.55)), 1);
        });
        rng = seeded(n.seed);
        // every candidate is generated (keeping the random sequence fixed) but only kept below L
        for (const b of n.baseDend) {
          const uExt = rng(), uSide = rng();
          const tip = b.pts[b.pts.length - 1], pre = b.pts[b.pts.length - 2];
          const ext = walk(tip[0], tip[1], Math.atan2(tip[1] - pre[1], tip[0] - pre[0]), rand(24, 52), 6, 0.28);
          if (uExt < L) grownBranch(n, b.pts.concat(ext.pts.slice(1)), b.pts.length - 1);
          const k = 1 + ((rng() * Math.max(1, b.pts.length - 2)) | 0);
          const dir = Math.atan2(b.pts[k][1] - b.pts[k - 1][1], b.pts[k][0] - b.pts[k - 1][0]) + rand(0.6, 1.1) * (rng() < 0.5 ? -1 : 1);
          const side = walk(b.pts[k][0], b.pts[k][1], dir, rand(18, 42), 6, 0.3);
          if (uSide < L) grownBranch(n, b.pts.slice(0, k + 1).concat(side.pts.slice(1)), k);
        }
        for (let j = 0; j < 7; j++) {
          const u = rng();
          const src = n.baseAxon[(rng() * n.baseAxon.length) | 0];
          const q = 1 + ((rng() * (src.pts.length - 1)) | 0);
          const [x0, y0] = src.pts[q], [xp, yp] = src.pts[q - 1];
          const c = walk(x0, y0, Math.atan2(y0 - yp, x0 - xp) + rand(0.5, 1.3) * (rng() < 0.5 ? -1 : 1), rand(50, 110), 7, 0.15);
          const tw = [0, 1].map(t => walk(c.pts[c.pts.length - 1][0], c.pts[c.pts.length - 1][1], c.ang + (t ? 0.4 : -0.4) + rand(-0.25, 0.25), rand(26, 50), 6, 0.22));
          if (u >= L) continue;
          const cs = grownSeg(n, c.pts, src, src.cum[q]);
          addBoutons(cs, 2, 2);
          for (const t of tw) addBoutons(grownSeg(n, t.pts, cs), 1, 1);
        }
      }
    } finally { rng = Math.random; }

    // synapses: spatial hash of dendrite points, then match each bouton to nearby dendrites
    const pairCap = isBase ? 3 : 2 + Math.round(L * 6), perBouton = isBase ? 4 : 3 + Math.round(L * 3);
    const CELL = 24, grid = new Map();
    branches.forEach(b => b.pts.forEach((p, k) => {
      if (k === 0 || (b.from != null && k <= b.from)) return;   // grown branches share their stem with the base
      const key = ((p[0] / CELL) | 0) + "," + ((p[1] / CELL) | 0);
      (grid.get(key) || grid.set(key, []).get(key)).push([b, k]);
    }));
    const matchBouton = (sg, bt) => {
      const bx = bt.x, by = bt.y, gx = (bx / CELL) | 0, gy = (by / CELL) | 0, best = new Map();
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [b, k] of grid.get((gx + i) + "," + (gy + j)) || []) {
        if (b.owner === sg.owner) continue;
        const d = Math.hypot(b.pts[k][0] - bx, b.pts[k][1] - by);
        if (d > 32) continue;
        const prev = best.get(b.owner);
        if (!prev || d < prev.dist) best.set(b.owner, { b, k, dist: d });
      }
      const cnt = sg.owner.synCount;
      [...best.values()].filter(c => (cnt.get(c.b.owner) || 0) < pairCap).sort((p, q) => p.dist - q.dist).slice(0, perBouton).forEach(({ b, k }) => {
        cnt.set(b.owner, (cnt.get(b.owner) || 0) + 1);
        // weight fixed by place, so a synapse keeps its strength as the slider moves
        let w = 0.28 + 0.27 * seeded((Math.round(bx) * 73856093) ^ (Math.round(by) * 19349663) ^ (b.owner.id * 83492791))();
        if (sg.owner.inh) w *= P.iW;                  // inhibitory synapses are few but strong
        else w *= b.owner.inh ? 1.3 : P.eW;           // excitation onto interneurons recruits them quickly
        bt.synapses.push({ branch: b, d: b.cum[k], x: b.pts[k][0], y: b.pts[k][1], w, inh: sg.owner.inh });
      });
    };
    for (const sg of axonSegs) for (const bt of sg.boutons) matchBouton(sg, bt);

    // axon guidance (base only): an axon reaching fewer than 4 neurons grows a steered
    // collateral toward the nearest neuron it doesn't reach yet
    if (isBase) for (const n of neurons) {
      const reached = new Set();
      n.axon.forEach(sg => sg.boutons.forEach(bt => bt.synapses.forEach(y => reached.add(y.branch.owner))));
      const tried = new Set(reached);
      for (let guard = 0; reached.size < 4 && guard < 6; guard++) {
        let tgt = null, from = null, bd = Infinity;
        for (const sg of n.axon) {
          const [ex, ey] = sg.pts[sg.pts.length - 1];
          for (const m of neurons) {
            if (m === n || tried.has(m)) continue;
            const d = Math.hypot(m.x - ex, m.y - ey);
            if (d < bd) { bd = d; tgt = m; from = sg; }
          }
        }
        if (!tgt || bd > 340) break;
        tried.add(tgt);
        const gs = grownSeg(n, steerTo(from, tgt), from);
        addBoutons(gs, Math.max(1, Math.floor(gs.pts.length * 0.55)), 1);
        gs.boutons.forEach(bt => matchBouton(gs, bt));
        gs.boutons.forEach(bt => bt.synapses.forEach(y => reached.add(y.branch.owner)));
      }
    }
    synTotal = 0;
    for (const sg of axonSegs) for (const bt of sg.boutons) synTotal += bt.synapses.length;
    drawLayer();
  }

  function drawLayer() {
    lctx.clearRect(0, 0, W, H);
    lctx.lineCap = "round"; lctx.lineJoin = "round";
    lctx.strokeStyle = colors.dendrite;
    lctx.lineWidth = 1.25; lctx.beginPath();
    for (const b of branches) strokePoly(lctx, b.pts);
    lctx.stroke();
    lctx.lineWidth = 0.8;
    for (const inh of [false, true]) {
      lctx.globalAlpha = inh ? 0.55 : 0.8; lctx.strokeStyle = inh ? colors.inhSoma : colors.dendrite; lctx.beginPath();
      for (const s of axonSegs) if (s.owner.inh === inh) strokePoly(lctx, s.pts);
      lctx.stroke();
    }
    lctx.globalAlpha = 1;
    for (const s of axonSegs) for (const bt of s.boutons) if (bt.synapses.length) { lctx.fillStyle = s.owner.inh ? colors.inhSoma : colors.soma; lctx.beginPath(); lctx.arc(bt.x, bt.y, 1.4, 0, Math.PI * 2); lctx.fill(); }
    for (const n of neurons) { lctx.fillStyle = n.inh ? colors.inhSoma : colors.soma; lctx.beginPath(); lctx.arc(n.x, n.y, n.r, 0, Math.PI * 2); lctx.fill(); }
  }

  const travelers = () => aps.length + psps.length;
  function fire(n) {
    if (!n || n.refr > 0) return;
    n.flash = 1; n.refr = n.refrDur = n.inh ? rand(0.35, 0.6) : rand(1.5, 2.1); n.v = 0;   // interneurons are fast-spiking
    if (travelers() < MAX_TRAVELERS) aps.push({ seg: n.axon[0], d: 0 });
  }
  function release(bt) {
    for (const syn of bt.synapses) {
      flashes.push({ x: syn.x, y: syn.y, t: 1, inh: syn.inh });
      const b = syn.branch;
      if (b.owner.refr > 0.6) continue;               // soma still deeply refractory: input mostly lost
      const amp = syn.inh ? -syn.w : syn.w;
      b.v = Math.max(-1.5, b.v + amp);                 // inhibition holds the branch below rest, vetoing local coincidences
      if (travelers() < MAX_TRAVELERS) psps.push({ b, d: syn.d, amp, big: false, inh: syn.inh });
      if (b.v >= 1 && b.refr <= 0) {                   // clustered + coincident input: dendritic spike
        b.v = 0; b.refr = 0.4; b.glow = 1;
        if (travelers() < MAX_TRAVELERS) psps.push({ b, d: syn.d, amp: 0.85, big: true });
      }
    }
  }

  function stepNeurons(dt) {
    for (const n of neurons) {
      n.refr = Math.max(0, n.refr - dt);
      n.flash = Math.max(0, n.flash - dt * 1.4);
      n.touch = Math.max(0, n.touch - dt);
      n.v *= Math.exp(-dt / 0.35);
      n.g = (n.g || 0) * Math.exp(-dt / P.gTau);       // inhibitory conductance
      if (n.v > -0.2 && Math.random() < SPONT * state.spont * dt) fire(n);   // spontaneous background firing, silenced while inhibited
    }
    for (const b of branches) { b.v *= Math.exp(-dt / 0.15); b.refr = Math.max(0, b.refr - dt); b.glow = Math.max(0, b.glow - dt * 2); }
    for (const s of axonSegs) s.glow = Math.max(0, s.glow - dt * 1.6);
    for (let k = flashes.length - 1; k >= 0; k--) if ((flashes[k].t -= dt * 2.5) <= 0) flashes.splice(k, 1);
    for (let k = rings.length - 1; k >= 0; k--) if ((rings[k].t -= dt * 1.8) <= 0) rings.splice(k, 1);

    for (let k = aps.length - 1; k >= 0; k--) {
      const a = aps[k];
      const prev = a.d;
      a.d += AP_SPEED * dt; a.seg.glow = 1;
      for (const bt of a.seg.boutons) if (bt.d > prev && bt.d <= a.d && bt.synapses.length) release(bt);
      for (const c of a.seg.children) if (c.at != null && c.at > prev && c.at <= a.d && travelers() < MAX_TRAVELERS) aps.push({ seg: c, d: 0 });
      if (a.d >= a.seg.len) {
        aps.splice(k, 1);
        for (const c of a.seg.children) if (c.at == null && travelers() < MAX_TRAVELERS) aps.push({ seg: c, d: 0 });
      }
    }
    for (let k = psps.length - 1; k >= 0; k--) {
      const p = psps[k];
      p.d -= (p.big ? DSPIKE_SPEED : PSP_SPEED) * dt;
      if (p.d <= 0) {
        psps.splice(k, 1);
        const n = p.b.owner;
        if (n.refr > 0) continue;
        const a = p.amp * Math.exp(-p.b.len / (p.inh ? 220 : 140));   // cable attenuation (inhibition sits closer to the soma)
        if (p.inh) { n.g = (n.g || 0) - a; n.v = Math.max(-1.5, n.v + a); }
        else n.v += a / (1 + P.shunt * (n.g || 0));    // shunting: an inhibited cell divides away its excitation
        if (n.v >= n.th) fire(n);
      }
    }
  }

  function drawNeurons() {
    ctx.clearRect(0, 0, W, H);
    if (!state.neurons) return;
    ctx.drawImage(layer, 0, 0, W, H);
    ctx.globalCompositeOperation = colors.dark ? "lighter" : "source-over";
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    // axon segments that just carried an AP
    ctx.lineWidth = 1.3;
    for (const s of axonSegs) {
      if (s.glow <= 0) continue;
      ctx.strokeStyle = s.owner.inh ? colors.inhHalo : colors.halo;
      ctx.globalAlpha = s.glow * 0.5; ctx.beginPath(); strokePoly(ctx, s.pts); ctx.stroke();
    }
    // dendritic spikes light up the whole branch
    ctx.strokeStyle = colors.halo; ctx.lineWidth = 2.2;
    for (const b of branches) {
      if (b.glow <= 0) continue;
      ctx.globalAlpha = b.glow * 0.7; ctx.beginPath(); strokePoly(ctx, b.pts); ctx.stroke();
    }
    // synaptic release
    ctx.lineWidth = 1;
    for (const f of flashes) {
      ctx.strokeStyle = f.inh ? colors.inh : colors.halo;
      ctx.globalAlpha = f.t * 0.9; ctx.beginPath(); ctx.arc(f.x, f.y, 2 + (1 - f.t) * 6, 0, Math.PI * 2); ctx.stroke();
    }
    // click radius rings
    ctx.strokeStyle = colors.halo; ctx.lineWidth = 1.2;
    for (const r of rings) {
      ctx.globalAlpha = r.t * 0.45; ctx.beginPath(); ctx.arc(r.x, r.y, Math.max(3, r.r * (1 - 0.08 * r.t)), 0, Math.PI * 2); ctx.stroke();
    }
    // PSPs crawling toward the soma
    for (const p of psps) {
      const [x, y] = at(p.b, p.d);
      ctx.fillStyle = p.inh ? colors.inh : colors.halo;
      ctx.globalAlpha = p.big ? 1 : 0.45 + Math.min(0.5, Math.abs(p.amp) * 0.5);
      ctx.beginPath(); ctx.arc(x, y, p.big ? 2.4 : 1.5, 0, Math.PI * 2); ctx.fill();
    }
    // soma charge
    for (const n of neurons) {
      if (n.flash > 0) continue;
      if (n.v >= 0.06) {
        ctx.fillStyle = n.inh ? colors.inh : colors.spike;
        ctx.globalAlpha = Math.min(0.85, n.v * 0.85);
        ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 1.2, 0, Math.PI * 2); ctx.fill();
      } else if (n.v <= -0.1) {                        // held down by inhibition: a faint ring
        ctx.strokeStyle = colors.inh; ctx.lineWidth = 1;
        ctx.globalAlpha = Math.min(0.7, -n.v * 0.5);
        ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 2.5, 0, Math.PI * 2); ctx.stroke();
      }
    }
    // soma firing
    for (const n of neurons) {
      if (n.flash <= 0) continue;
      const R = n.r + 4 + n.flash * 16;
      const g = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, R);
      g.addColorStop(0, n.inh ? colors.inh : colors.spike); g.addColorStop(0.25, n.inh ? colors.inhHalo : colors.halo); g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.globalAlpha = Math.min(1, n.flash * 1.2);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(n.x, n.y, R, 0, Math.PI * 2); ctx.fill();
    }
    // action potentials with a short trail
    for (const a of aps) {
      ctx.fillStyle = a.seg.owner.inh ? colors.inh : colors.spike;
      for (let k = 4; k >= 0; k--) {
        const dd = a.d - k * 5;
        if (dd < 0) continue;
        const [x, y] = at(a.seg, dd);
        ctx.globalAlpha = k === 0 ? 1 : (1 - k / 5) * 0.5;
        ctx.beginPath(); ctx.arc(x, y, k === 0 ? 2.1 : 1.5, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
  }

  addEventListener("pointermove", ev => {
    if (!state.neurons) return;
    for (const n of neurons) {
      const d = Math.hypot(n.x - ev.clientX, n.y - ev.clientY);
      const hr = state.radius * 0.6;                     // hover charge stays well inside the click circle
      if (d < hr && n.touch <= 0) { n.touch = 0.25; n.v += 0.3 * (1 - d / hr); if (n.v >= n.th) fire(n); }
    }
  }, { passive: true });
  // a click is a strong direct stimulus: it overrides the long (visual) refractory period,
  // leaving only a brief absolute refractory window right after a spike
  const ABS_REFR = 0.3;
  const stimulate = n => { if (n.refrDur - n.refr >= ABS_REFR) n.refr = 0; fire(n); };
  addEventListener("pointerdown", ev => {
    if (!state.neurons || ev.target.closest("a, button, input, label, dialog, .controls")) return;
    if (!state.play && ev.target.closest(".tile, .bar, .foot")) return;   // clicks on content stay with the content
    const R = state.radius;
    if (R > 0) {
      // only neurons whose soma lies inside the drawn circle
      rings.push({ x: ev.clientX, y: ev.clientY, r: R, t: 1 });
      for (const n of neurons) if (Math.hypot(n.x - ev.clientX, n.y - ev.clientY) <= R) stimulate(n);
      return;
    }
    // "1 neuron": the soma you clicked on (within a small touch target); the ring marks it
    let best = null, bd = 18;
    for (const n of neurons) { const d = Math.hypot(n.x - ev.clientX, n.y - ev.clientY); if (d < bd) { bd = d; best = n; } }
    if (best) { rings.push({ x: best.x, y: best.y, r: best.r + 7, t: 1 }); stimulate(best); }
    else rings.push({ x: ev.clientX, y: ev.clientY, r: 4, t: 0.6 });
  });

  /* ---------------- loop ---------------- */
  let last = performance.now(), lastDraw = 0, clock = 0;
  function frame(now) {
    requestAnimationFrame(frame);                       // schedule first so an error can never stop the loop
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (state.paused) return;
    clock += dt * 1000;
    if (now - lastDraw < 1000 / 45) return;
    try {
      stepNeurons(Math.min(0.08, (now - lastDraw) / 1000));
      drawNeurons();
      drawWater(clock);
    } catch (err) { console.error(err); }
    lastDraw = now;
  }
  function redrawStill() { drawNeurons(); drawWater(clock); }

  let builtW = 0, builtH = 0;
  function rebuild() {
    if (!build()) return;
    builtW = W; builtH = H;
    // a few starter spikes so the first frame has life
    for (let k = 0; k < 4 && neurons.length; k++) fire(neurons[(Math.random() * neurons.length) | 0]);
    redrawStill();
  }
  readColors();
  try { rebuild(); } catch (err) { console.error(err); }
  requestAnimationFrame(frame);

  // rebuild when the viewport changes size, including the first time an embedded frame gets one
  let rt;
  const onSize = () => { clearTimeout(rt); rt = setTimeout(() => {
    const w = innerWidth || document.documentElement.clientWidth, h = innerHeight || document.documentElement.clientHeight;
    if (w !== builtW || h !== builtH) rebuild();
  }, builtW ? 150 : 0); };
  addEventListener("resize", onSize);
  if ("ResizeObserver" in window) new ResizeObserver(onSize).observe(document.documentElement);
  const onTheme = () => { readColors(); drawLayer(); redrawStill(); };
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", onTheme);
  new MutationObserver(onTheme).observe(root, { attributes: true, attributeFilter: ["data-theme"] });

  /* ---------------- controls panel (injected so every page shares it) ---------------- */
  const panel = document.createElement("div");
  panel.className = "controls";
  panel.innerHTML = `
    <button type="button" class="ctl-return">Show content</button>
    <div class="ctl-panel glass" id="ctl-panel" hidden>
      <p class="ttl">The water</p>
      <button type="button" id="theme">Theme: auto</button>
      <button type="button" id="tRipple" aria-pressed="true">Light ripples</button>
      <button type="button" id="tNeuron" aria-pressed="true">Neurons</button>
      <button type="button" id="tPause" aria-pressed="false">Pause</button>
      <label class="radius" for="radius">Click radius
        <input type="range" id="radius" min="0" max="240" step="10" value="140">
        <output id="radiusOut" for="radius">140 px</output>
      </label>
      <label class="radius" for="conn">Connectivity
        <input type="range" id="conn" min="0" max="100" step="5" value="30">
        <output id="connOut" for="conn">30%</output>
      </label>
      <label class="radius" for="spont">Background activity
        <input type="range" id="spont" min="0" max="300" step="10" value="60">
        <output id="spontOut" for="spont">60%</output>
      </label>
      <button type="button" id="tPlay" aria-pressed="false">Hide content</button>
      <p class="hint">Click open water to fire neurons; activity spreads through their synapses. Pink cells are inhibitory interneurons that keep it in check. Connectivity grows the trees; background activity sets how often neurons fire on their own.</p>
    </div>
    <button type="button" class="ctl-toggle glass" aria-expanded="false" aria-controls="ctl-panel">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 9V3M9.5 13.5 4 17M14.5 13.5 20 17M12 3l-2-1.5M12 3l2-1.5M4 17l-.5 2.5M20 17l.5 2.5"/></svg>
      <span>Neurons</span>
    </button>`;
  document.body.appendChild(panel);
  const $ = id => document.getElementById(id);
  const ctlToggle = panel.querySelector(".ctl-toggle"), ctlPanel = $("ctl-panel");
  ctlToggle.addEventListener("click", () => {
    const open = ctlPanel.hidden;
    ctlPanel.hidden = !open; ctlToggle.setAttribute("aria-expanded", String(open));
  });

  const setPlay = on => {
    state.play = on; document.body.classList.toggle("play", on);
    $("tPlay").setAttribute("aria-pressed", String(on));
  };
  const tog = (id, key, cb) => {
    const b = $(id);
    b.setAttribute("aria-pressed", String(state[key]));
    b.addEventListener("click", () => { state[key] = !state[key]; b.setAttribute("aria-pressed", String(state[key])); cb && cb(); redrawStill(); });
  };
  tog("tRipple", "ripple"); tog("tNeuron", "neurons"); tog("tPause", "paused");
  $("tPlay").addEventListener("click", () => setPlay(!state.play));
  panel.querySelector(".ctl-return").addEventListener("click", () => setPlay(false));
  document.querySelectorAll("[data-play]").forEach(b => b.addEventListener("click", () => setPlay(true)));
  addEventListener("keydown", e => { if (e.key === "Escape" && state.play) setPlay(false); });

  const radiusIn = $("radius"), radiusOut = $("radiusOut");
  radiusIn.addEventListener("input", () => {
    state.radius = +radiusIn.value;
    radiusOut.textContent = state.radius ? state.radius + " px" : "1 neuron";
    rings.push({ x: innerWidth / 2, y: innerHeight / 2, r: state.radius, t: 0.8 });   // preview the size
  });

  const connIn = $("conn"), connOut = $("connOut");
  let connPending = false;
  connIn.addEventListener("input", () => {
    state.conn = +connIn.value / 100;
    connOut.textContent = connIn.value + "%";
    if (connPending) return;
    connPending = true;
    requestAnimationFrame(() => { connPending = false; try { wire(); redrawStill(); } catch (err) { console.error(err); } });
  });

  const spontIn = $("spont"), spontOut = $("spontOut");
  spontIn.addEventListener("input", () => {
    state.spont = +spontIn.value / 100;
    spontOut.textContent = spontIn.value + "%";
  });

  // theme: auto (follows the OS), day or night; remembered between visits
  const modes = ["auto", "day", "night"];
  let stored = null; try { stored = localStorage.getItem("theme"); } catch (e) {}
  let mi = stored === "light" ? 1 : stored === "dark" ? 2 : 0;
  const themeBtn = $("theme");
  themeBtn.textContent = "Theme: " + modes[mi];
  themeBtn.addEventListener("click", () => {
    mi = (mi + 1) % 3;
    const val = mi === 1 ? "light" : mi === 2 ? "dark" : null;
    if (val) root.setAttribute("data-theme", val); else root.removeAttribute("data-theme");
    try { val ? localStorage.setItem("theme", val) : localStorage.removeItem("theme"); } catch (e) {}
    themeBtn.textContent = "Theme: " + modes[mi];
  });

  /* ---------------- page details ---------------- */
  const depthEl = $("depth");
  if (depthEl) {
    const onScroll = () => {
      const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
      depthEl.textContent = (0.5 + (scrollY / max) * 5.5).toFixed(1);
    };
    addEventListener("scroll", onScroll, { passive: true }); onScroll();
  }

  document.querySelectorAll("[data-copy]").forEach(btn => btn.addEventListener("click", () => {
    const txt = btn.getAttribute("data-copy");
    const reset = () => setTimeout(() => (btn.textContent = "Copy"), 1500);
    try { navigator.clipboard.writeText(txt).then(() => { btn.textContent = "Copied"; reset(); }, () => { btn.textContent = txt; reset(); }); }
    catch (e) { btn.textContent = txt; reset(); }
  }));

  // videos: no control bar, just a centred play button while paused; click the video to pause
  document.querySelectorAll("main video:not([data-native])").forEach(v => {
    const wrap = document.createElement("span");
    wrap.className = "vid";
    v.before(wrap); wrap.appendChild(v);
    v.controls = false;
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "vid-play";
    btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>';
    wrap.appendChild(btn);
    const fs = document.createElement("button");
    fs.type = "button"; fs.className = "vid-fs"; fs.setAttribute("aria-label", "Show video full screen");
    fs.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>';
    wrap.appendChild(fs);
    fs.addEventListener("click", () => {
      if (v.requestFullscreen) v.requestFullscreen().then(() => { v.controls = true; }).catch(() => {});
      else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
    });
    document.addEventListener("fullscreenchange", () => { if (document.fullscreenElement !== v) v.controls = false; });
    const sync = () => {
      const paused = v.paused && !(v.autoplay && v.readyState < 3 && !v.dataset.touched);
      wrap.classList.toggle("is-paused", paused);
      btn.setAttribute("aria-label", (paused ? "Play" : "Pause") + " video");
    };
    const toggle = () => { v.dataset.touched = "1"; if (v.paused) { if (v.preload === "none") v.preload = "auto"; v.play(); } else v.pause(); };
    btn.addEventListener("click", toggle);
    v.addEventListener("click", toggle);
    ["play", "playing", "pause", "canplay"].forEach(e => v.addEventListener(e, sync));
    sync();
  });

  // bubbles on tile hover
  if (!reduceMQ.matches) document.querySelectorAll(".tile").forEach(tile => {
    let cool = 0;
    tile.addEventListener("pointerenter", () => {
      const now = performance.now(); if (now - cool < 900) return; cool = now;
      for (let k = 0; k < 4; k++) {
        const b = document.createElement("span"); b.className = "bubble";
        const s = rand(5, 11);
        Object.assign(b.style, { width: s + "px", height: s + "px", left: rand(10, 90) + "%", animationDelay: k * 0.12 + "s" });
        b.style.setProperty("--dx", rand(-14, 14) + "px");
        tile.appendChild(b); b.addEventListener("animationend", () => b.remove());
      }
    });
  });
})();
