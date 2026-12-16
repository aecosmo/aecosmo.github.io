// With JavaScript disabled the section links remain visible at all widths.
const menu = document.querySelector(".menu-toggle");
const nav = document.querySelector("#main-nav");
function setMenu(open) {
  menu.setAttribute("aria-expanded", String(open));
  menu.textContent = open ? "Close" : "Menu";
}
menu.hidden = false;
menu.addEventListener("click", () => setMenu(menu.getAttribute("aria-expanded") !== "true"));
nav.addEventListener("click", () => setMenu(false));
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
    setMenu(false);
    menu.focus();
  }
});

// SVGs are visual companions to the HTML table. Size labels in CSS pixels so
// the graphs stay legible across phone and desktop widths.
function svgElement(tag, attrs, text) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

function drawChart(box, rows, indices) {
  const width = box.clientWidth;
  if (!width) return;
  const left = 33, top = 32, bottom = 171;
  const svg = svgElement("svg", { viewBox: "0 0 " + width + " 205", "text-anchor": "middle" });
  const step = (width - left - 4) / rows.length;
  const x = i => left + (i + .5) * step;
  const maximum = Math.max(...rows.map(r => indices ? Math.max(r.h, r.i10 ?? 0) : r.citations));
  const unit = maximum > 200 ? 10 : maximum > 40 ? 5 : 1;
  const tick = Math.max(1, Math.ceil(maximum / (4 * unit)) * unit);
  const levels = Math.max(1, Math.ceil(maximum / tick));
  const y = value => bottom - value * (bottom - top) / (tick * levels);
  for (let i = 0; i <= levels; i++) {
    const n = i * tick;
    svg.append(svgElement("line", { x1: left, x2: width - 4, y1: y(n), y2: y(n), class: "grid" }),
               svgElement("text", { x: left - 8, y: y(n) + 4, "text-anchor": "end" }, n));
  }

  // Never interpolate across missing measurements. Older snapshots only
  // contain the i10-index on the date of retrieval.
  if (indices) {
    for (const key of ["h", "i10"]) {
      const points = rows.map((row, i) => {
        if (row[key] == null) return "";
        const command = i && rows[i - 1][key] != null ? "L" : "M";
        return command + x(i) + " " + y(row[key]);
      });
      svg.append(svgElement("path", { d: points.join(" "), fill: "none", class: key + "-line" }));
    }
  }

  const stride = Math.ceil(43 / step);
  rows.forEach(({ year, citations, h, i10 }, i) => {
    if ((rows.length - 1 - i) % stride === 0) {
      svg.append(svgElement("text", { x: x(i), y: 196 }, year));
    }
    if (indices) {
      // When both values coincide the h-index dot sits inside the i10 ring.
      if (i10 != null) svg.append(svgElement("circle", { cx: x(i), cy: y(i10), r: 7.5, class: "i10-point" }));
      svg.append(svgElement("circle", { cx: x(i), cy: y(h), r: 5.5, class: "h-point" }));
    } else {
      const barWidth = Math.min(40, step * .45);
      svg.append(svgElement("rect", { x: x(i) - barWidth / 2, y: y(citations), width: barWidth,
                                     height: bottom - y(citations), class: "bar" }));
      if (step > 34 || i === rows.length - 1) {
        svg.append(svgElement("text", { x: x(i), y: y(citations) - 8, class: "value" }, citations));
      }
    }
    const target = svgElement("rect", { x: x(i) - step / 2, y: 0, width: step, height: 205, fill: "transparent" });
    const label = indices ? "h-index " + h + ", i10-index " + (i10 ?? "unavailable") : citations + " citations";
    target.append(svgElement("title", {}, year + " · " + label));
    svg.append(target);
  });
  box.replaceChildren(svg);
}

function showMetrics(m) {
  const box = document.getElementById("citation-metrics");
  const time = box.querySelector("time");
  time.dateTime = m.date;
  time.textContent = new Date(m.date + "T12:00:00").toLocaleDateString("en-GB",
    { day: "numeric", month: "short", year: "numeric" });
  for (const el of box.querySelectorAll("dd")) {
    el.textContent = m[el.dataset.metric].toLocaleString("en");
  }
  const current = m.date.slice(0, 4);
  const history = m.i10_index_by_year ?? { [current]: m.i10_index };
  const rows = Object.entries(m.citations_per_year).map(([year, citations]) =>
    ({ year, citations, h: m.h_index_by_year[year], i10: history[year] }));
  // Start at the first citation. Keep subsequent years, including zero values.
  while (rows.length > 1 && rows[0].citations === 0) rows.shift();
  const tbody = box.querySelector("tbody");
  for (const { year, citations, h, i10 } of rows) {
    const tr = tbody.insertRow();
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = year === current ? year + " to date" : year;
    tr.append(th);
    for (const n of [citations, h, i10]) tr.insertCell().textContent = n ?? "N/A";
  }
  box.hidden = false;
  const bars = document.getElementById("citations-chart");
  const curves = document.getElementById("indices-chart");
  function draw() {
    drawChart(bars, rows, false);
    drawChart(curves, rows, true);
  }
  draw();
  new ResizeObserver(draw).observe(bars);
}

async function loadMetrics() {
  const reply = await fetch("assets/citations/metrics.json", { cache: "no-cache" });
  if (reply.ok) showMetrics(await reply.json());
}

// A failed snapshot request must not hide the selected papers or navigation.
loadMetrics().catch(error => console.warn("ADS metrics unavailable", error));
