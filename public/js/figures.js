/* Small illustrative figures, drawn into <svg data-fig="..."> elements.
   They are schematic illustrations of each project's idea, not real data, and every
   one is captioned as such on the page. A seeded random generator keeps them stable. */
(() => {
  const NS = "http://www.w3.org/2000/svg";
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const r = (a, b) => a + rnd() * (b - a);
  const el = (parent, tag, attrs, text) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    parent.appendChild(e); return e;
  };
  const path = pts => pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");

  const figs = {
    // spike raster: denser firing inside a stimulus window
    raster(svg) {
      svg.setAttribute("viewBox", "0 0 220 110");
      el(svg, "rect", { class: "fill-acc", x: 80, y: 0, width: 70, height: 96, rx: 4, opacity: 0.14 });
      for (let row = 0; row < 8; row++)
        for (let x = 4; x < 216; x += r(3, 14))
          if (rnd() < (x > 80 && x < 150 ? 0.85 : 0.22))
            el(svg, "line", { class: "ink", x1: x.toFixed(1), x2: x.toFixed(1), y1: 4 + row * 11.5, y2: 12 + row * 11.5, "stroke-width": 1.4, "stroke-linecap": "round", opacity: 0.75 });
      el(svg, "text", { x: 82, y: 107 }, "stimulus");
      el(svg, "text", { x: 4, y: 107 }, "trials ×8");
    },

    // a response that drifts slowly over a long recording; a static model misses it, a drift layer tracks it
    drift(svg) {
      svg.setAttribute("viewBox", "0 0 300 156");
      const X0 = 28, X1 = 292, Y0 = 12, Y1 = 118, N = 70;
      el(svg, "line", { class: "soft", x1: X0, y1: Y1, x2: X1, y2: Y1, "stroke-width": 1 });
      el(svg, "line", { class: "soft", x1: X0, y1: Y0, x2: X0, y2: Y1, "stroke-width": 1 });
      const drift = t => 64 + 30 * Math.sin(t * 5.2 + 0.5) - 16 * t;
      const ys = [];
      for (let i = 0; i < N; i++) {
        const t = i / (N - 1), x = X0 + 6 + t * (X1 - X0 - 12), y = drift(t) + r(-11, 11);
        ys.push(y);
        el(svg, "circle", { class: "fill-soft", cx: x.toFixed(1), cy: y.toFixed(1), r: 1.8, opacity: 0.6 });
      }
      const mean = ys.reduce((a, b) => a + b, 0) / N;
      el(svg, "line", { class: "soft", x1: X0 + 4, y1: mean, x2: X1, y2: mean, "stroke-width": 1.5, "stroke-dasharray": "5 4" });
      const pts = []; for (let i = 0; i <= 60; i++) { const t = i / 60; pts.push([X0 + 6 + t * (X1 - X0 - 12), drift(t)]); }
      el(svg, "path", { class: "acc", d: path(pts), fill: "none", "stroke-width": 2.4, "stroke-linecap": "round" });
      el(svg, "text", { x: X0, y: 132 }, "trial →  (hours of recording)");
      el(svg, "text", { x: 4, y: Y0 + 4, transform: `rotate(-90 10 ${Y0 + 40})` }, "response");
      el(svg, "line", { class: "acc", x1: 120, y1: 147, x2: 136, y2: 147, "stroke-width": 2.4 });
      el(svg, "text", { x: 140, y: 150 }, "with drift layer");
      el(svg, "line", { class: "soft", x1: 226, y1: 147, x2: 242, y2: 147, "stroke-width": 1.5, "stroke-dasharray": "5 4" });
      el(svg, "text", { x: 246, y: 150 }, "static model");
    },

    // directed effective connectivity between regions; edge width ~ channel capacity
    network(svg) {
      svg.setAttribute("viewBox", "0 0 300 170");
      const names = ["LGN", "V1", "HVA", "SC", "PFC", "HPC"];
      const cx = 150, cy = 84, R = 64;
      const nodes = names.map((n, i) => {
        const a = -Math.PI / 2 + i * (Math.PI * 2 / names.length);
        return { n, x: cx + Math.cos(a) * R * 1.45, y: cy + Math.sin(a) * R };
      });
      const edges = [[0, 1, 3.2], [1, 2, 2.6], [1, 3, 1.4], [2, 4, 1.8], [4, 1, 1.1], [2, 5, 1.2], [5, 4, 2.0], [3, 0, 0.8], [0, 3, 1.0]];
      const defs = el(svg, "defs", {});
      const m = el(defs, "marker", { id: "arw", viewBox: "0 0 8 8", refX: 7, refY: 4, markerWidth: 5, markerHeight: 5, orient: "auto-start-reverse" });
      el(m, "path", { d: "M0 0 L8 4 L0 8 z", class: "fill-acc" });
      for (const [a, b, w] of edges) {
        const A = nodes[a], B = nodes[b];
        const dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy);
        const ux = dx / len, uy = dy / len, sx = A.x + ux * 17, sy = A.y + uy * 17, ex = B.x - ux * 19, ey = B.y - uy * 19;
        const mx = (sx + ex) / 2 - uy * 14, my = (sy + ey) / 2 + ux * 14;
        el(svg, "path", { class: "acc", d: `M${sx} ${sy} Q${mx} ${my} ${ex} ${ey}`, fill: "none", "stroke-width": w, opacity: 0.35 + w * 0.18, "marker-end": "url(#arw)", "stroke-linecap": "round" });
        el(svg, "path", { class: "ink flow-dash", d: `M${sx} ${sy} Q${mx} ${my} ${ex} ${ey}`, fill: "none", "stroke-width": 1, opacity: 0.45 });
      }
      for (const nd of nodes) {
        el(svg, "circle", { class: "fill-chip ink", cx: nd.x, cy: nd.y, r: 15, "stroke-width": 1.2 });
        el(svg, "text", { x: nd.x, y: nd.y + 3, "text-anchor": "middle", style: "font-size:8.5px" }, nd.n);
      }
    },

    // a tracked animal's path in a tank, coloured by behaviour
    track(svg) {
      svg.setAttribute("viewBox", "0 0 300 160");
      el(svg, "rect", { class: "soft", x: 10, y: 8, width: 280, height: 136, rx: 18, fill: "none", "stroke-width": 1.2 });
      let x = 150, y = 76, a = 0.3;
      let seg = [[x, y]], mode = "walk";
      const flush = cls => { if (seg.length > 1) el(svg, "path", { class: cls, d: path(seg), fill: "none", "stroke-width": cls === "acc" ? 2.2 : 1.4, "stroke-linecap": "round", "stroke-linejoin": "round", opacity: cls === "acc" ? 1 : 0.7 }); };
      for (let i = 0; i < 260; i++) {
        if (mode === "walk" && rnd() < 0.018) { flush("ink"); seg = [[x, y]]; mode = "flip"; var flipLeft = 4; a += Math.PI + r(-0.5, 0.5); }
        const step = mode === "flip" ? 11 : 3.4;
        a += mode === "flip" ? r(-0.1, 0.1) : r(-0.32, 0.32);
        if (mode === "walk") { let dc = Math.atan2(76 - y, 150 - x) - a; dc = Math.atan2(Math.sin(dc), Math.cos(dc)); a += dc * 0.05; }   // drift back toward the middle of the tank
        let nx = x + Math.cos(a) * step, ny = y + Math.sin(a) * step;
        if (nx < 22 || nx > 278) { a = Math.PI - a; nx = Math.min(278, Math.max(22, nx)); }
        if (ny < 20 || ny > 132) { a = -a; ny = Math.min(132, Math.max(20, ny)); }
        x = nx; y = ny; seg.push([x, y]);
        if (mode === "flip" && --flipLeft <= 0) { flush("acc"); seg = [[x, y]]; mode = "walk"; }
      }
      flush(mode === "flip" ? "acc" : "ink");
      el(svg, "line", { class: "ink", x1: 14, y1: 155, x2: 30, y2: 155, "stroke-width": 1.4 });
      el(svg, "text", { x: 34, y: 158 }, "walking");
      el(svg, "line", { class: "acc", x1: 92, y1: 155, x2: 108, y2: 155, "stroke-width": 2.2 });
      el(svg, "text", { x: 112, y: 158 }, "tail-flip escape");
    },

    // GPS fixes from a drifter looping with the tide along a shoreline
    drifter(svg) {
      svg.setAttribute("viewBox", "0 0 300 152");
      const shore = []; for (let x = 0; x <= 300; x += 10) shore.push([x, 22 + 8 * Math.sin(x / 34) + r(-2, 2)]);
      el(svg, "path", { class: "soft", d: path(shore), fill: "none", "stroke-width": 1.4 });
      const shore2 = []; for (let x = 0; x <= 300; x += 10) shore2.push([x, 122 + 6 * Math.sin(x / 41 + 1) + r(-2, 2)]);
      el(svg, "path", { class: "soft", d: path(shore2), fill: "none", "stroke-width": 1.4 });
      const pts = [];
      for (let i = 0; i <= 120; i++) {
        const t = i / 120;
        pts.push([24 + t * 250 + 16 * Math.sin(t * Math.PI * 7), 92 - t * 26 + 13 * Math.cos(t * Math.PI * 7) + 6 * Math.sin(t * 9)]);
      }
      el(svg, "path", { class: "acc", d: path(pts), fill: "none", "stroke-width": 1.6, opacity: 0.8 });
      pts.forEach((p, i) => { if (i % 6 === 0) el(svg, "circle", { class: "fill-acc", cx: p[0].toFixed(1), cy: p[1].toFixed(1), r: 2.2 }); });
      el(svg, "text", { x: 20, y: 148 }, "● GPS fix every 30 min  ·  loops = tidal excursions");
    }
  };

  document.querySelectorAll("svg[data-fig]").forEach(svg => {
    const f = figs[svg.dataset.fig];
    if (f) { seed = 7 + svg.dataset.fig.length * 131; f(svg); }
  });
})();
