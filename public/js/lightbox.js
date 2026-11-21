/* Full-screen photo viewer for links marked data-lightbox.
   Shows the on-page image immediately, then swaps in the full-resolution file
   once it has loaded. Arrow keys, swipe and the on-screen buttons move between
   photos in the same group; Esc closes. */
(() => {
  const links = [...document.querySelectorAll("a[data-lightbox]")];
  if (!links.length) return;

  const dlg = document.createElement("dialog");
  dlg.className = "lightbox";
  dlg.setAttribute("aria-label", "Photo viewer");
  dlg.innerHTML = `
    <div class="lb-stage"><img alt=""></div>
    <span class="lb-loading" hidden>Loading full resolution…</span>
    <button type="button" class="lb-nav lb-prev" aria-label="Previous photo">←</button>
    <button type="button" class="lb-nav lb-next" aria-label="Next photo">→</button>
    <button type="button" class="lb-close">Close</button>
    <div class="lb-bar"><p class="cap"></p><span class="count"></span></div>`;
  document.body.appendChild(dlg);
  const img = dlg.querySelector("img"), cap = dlg.querySelector(".cap"), count = dlg.querySelector(".count");
  const loading = dlg.querySelector(".lb-loading");
  let group = [], idx = 0, token = 0;

  function show(i) {
    idx = (i + group.length) % group.length;
    const a = group[idx], thumb = a.querySelector("img");
    const my = ++token;
    img.src = thumb ? (thumb.currentSrc || thumb.src) : a.href;   // instant preview
    img.alt = thumb ? thumb.alt : "";
    cap.textContent = a.dataset.caption || img.alt;
    if (a.dataset.place) { const s = document.createElement("span"); s.textContent = a.dataset.place; cap.appendChild(s); }
    count.textContent = group.length > 1 ? `${idx + 1} / ${group.length}` : "";
    dlg.querySelector(".lb-prev").hidden = dlg.querySelector(".lb-next").hidden = group.length < 2;
    loading.hidden = false;
    const full = new Image();
    full.onload = () => { if (my === token) { img.src = full.src; loading.hidden = true; } };
    full.onerror = () => { if (my === token) loading.hidden = true; };
    full.src = a.href;
    // warm the neighbours
    if (group.length > 1) [idx + 1, idx - 1].forEach(j => { const n = group[(j + group.length) % group.length]; if (n) new Image().src = n.href; });
  }

  links.forEach(a => a.addEventListener("click", e => {
    e.preventDefault();
    group = links.filter(l => l.dataset.lightbox === a.dataset.lightbox);
    dlg.showModal();
    show(group.indexOf(a));
  }));
  dlg.querySelector(".lb-prev").addEventListener("click", () => show(idx - 1));
  dlg.querySelector(".lb-next").addEventListener("click", () => show(idx + 1));
  dlg.querySelector(".lb-close").addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", e => { if (e.target === dlg || e.target.classList.contains("lb-stage")) dlg.close(); });
  dlg.addEventListener("keydown", e => {
    if (e.key === "ArrowRight") show(idx + 1);
    if (e.key === "ArrowLeft") show(idx - 1);
  });
  let x0 = null;
  dlg.addEventListener("pointerdown", e => { x0 = e.clientX; });
  dlg.addEventListener("pointerup", e => {
    if (x0 == null) return;
    const dx = e.clientX - x0; x0 = null;
    if (Math.abs(dx) > 60) show(idx + (dx < 0 ? 1 : -1));
  });
})();
