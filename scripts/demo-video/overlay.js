/* Wird nur bei der Videoaufnahme in jede Seite eingefügt (addInitScript) – nicht Teil der App.
 * Zeichnet einen gut sichtbaren Mauszeiger mit Klick-Ring, eine Untertitel-Leiste und Titelkarten.
 * Alles mit pointer-events: none, damit die App nichts davon merkt. */
(() => {
  if (window.__demo) return;
  const css = `
  #demo-cursor{position:fixed;left:0;top:0;width:28px;height:28px;z-index:2147483646;pointer-events:none;
    transform:translate(-100px,-100px);transition:transform 0s;filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}
  #demo-cursor svg{width:28px;height:28px;transform-origin:4px 3px;transition:transform .12s ease}
  #demo-cursor.down svg{transform:scale(.86)}
  .demo-ring{position:fixed;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;z-index:2147483645;pointer-events:none;
    border:3px solid #f5b700;background:rgba(245,183,0,.18);animation:demo-ring .55s ease-out forwards}
  @keyframes demo-ring{from{transform:scale(.3);opacity:1}to{transform:scale(1.35);opacity:0}}
  #demo-caption{position:fixed;left:50%;bottom:44px;transform:translate(-50%,12px);max-width:min(1100px,86vw);z-index:2147483644;
    pointer-events:none;opacity:0;transition:opacity .35s ease,transform .35s ease;
    font:500 26px/1.35 "Archivo Variable",system-ui,-apple-system,"Segoe UI",sans-serif;color:#fff;text-align:center;
    background:rgba(24,25,28,.84);padding:14px 26px;border-radius:14px;box-shadow:0 8px 30px rgba(0,0,0,.25);
    -webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
  #demo-caption.on{opacity:1;transform:translate(-50%,0)}
  #demo-card{position:fixed;inset:0;z-index:2147483643;pointer-events:none;display:grid;place-items:center;opacity:0;
    transition:opacity .5s ease;background:#fbfaf6;padding-bottom:150px;box-sizing:border-box;font-family:"Archivo Variable",system-ui,-apple-system,"Segoe UI",sans-serif;color:#18191c}
  #demo-card.on{opacity:1}
  #demo-card .t{font-size:64px;font-weight:700;letter-spacing:-.02em;text-align:center}
  #demo-card .s{margin-top:14px;font-size:28px;color:#55585f;text-align:center}
  #demo-card .bar{width:88px;height:8px;border-radius:4px;background:#f5b700;margin:0 auto 26px}
  `;
  const ns = "http://www.w3.org/2000/svg";
  let cursor;
  let caption;
  let card;
  const mount = () => {
    if (document.getElementById("demo-cursor") || !document.body) return;
    const style = document.createElement("style");
    style.textContent = css;
    document.head.appendChild(style);
    cursor = document.createElement("div");
    cursor.id = "demo-cursor";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 28 28");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", "M4 3 L4 23 L9.5 17.8 L13.2 26 L17 24.3 L13.4 16.3 L21 16.3 Z");
    path.setAttribute("fill", "#18191c");
    path.setAttribute("stroke", "#fff");
    path.setAttribute("stroke-width", "1.8");
    path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path);
    cursor.appendChild(svg);
    caption = document.createElement("div");
    caption.id = "demo-caption";
    card = document.createElement("div");
    card.id = "demo-card";
    document.body.append(card, caption, cursor);
  };
  const move = (x, y) => {
    mount();
    if (cursor) cursor.style.transform = `translate(${x - 4}px,${y - 3}px)`;
  };
  window.addEventListener("mousemove", (e) => move(e.clientX, e.clientY), true);
  window.addEventListener("pointermove", (e) => move(e.clientX, e.clientY), true);
  window.addEventListener(
    "pointerdown",
    (e) => {
      mount();
      cursor?.classList.add("down");
      const ring = document.createElement("div");
      ring.className = "demo-ring";
      ring.style.left = `${e.clientX}px`;
      ring.style.top = `${e.clientY}px`;
      document.body.appendChild(ring);
      setTimeout(() => ring.remove(), 700);
    },
    true,
  );
  window.addEventListener("pointerup", () => cursor?.classList.remove("down"), true);
  document.addEventListener("DOMContentLoaded", mount);

  window.__demo = {
    move,
    caption(text) {
      mount();
      if (!caption) return;
      if (text) caption.textContent = text;
      caption.classList.toggle("on", Boolean(text));
    },
    card(title, subtitle) {
      mount();
      if (!card) return;
      if (title) {
        card.innerHTML = "";
        const box = document.createElement("div");
        const bar = document.createElement("div");
        bar.className = "bar";
        const t = document.createElement("div");
        t.className = "t";
        t.textContent = title;
        box.append(bar, t);
        if (subtitle) {
          const s = document.createElement("div");
          s.className = "s";
          s.textContent = subtitle;
          box.appendChild(s);
        }
        card.appendChild(box);
      }
      card.classList.toggle("on", Boolean(title));
    },
    hideCursor(hidden) {
      mount();
      if (cursor) cursor.style.visibility = hidden ? "hidden" : "visible";
    },
  };
})();
