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

// The menu bar turns solid once the page scrolls.
const siteBar = document.querySelector(".site-bar");
function updateBar() { siteBar.classList.toggle("at-top", window.scrollY < 8); }
updateBar();
window.addEventListener("scroll", updateBar, { passive: true });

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

// Add every source as a normalized circular Gaussian. Mirror the field at
// its edges so smoothing preserves the total flux even near a boundary.
function smoothSky(galaxies, size, fwhmPixels) {
  const sigma = fwhmPixels / Math.sqrt(8 * Math.LN2);
  const radius = Math.ceil(4 * sigma);
  const weights = Float64Array.from({ length: 2 * radius + 1 },
    (_, i) => Math.exp(-0.5 * ((i - radius) / sigma) ** 2));
  const norm = weights.reduce((sum, w) => sum + w, 0);
  for (let i = 0; i < weights.length; i++) weights[i] /= norm;

  // Fold the kernel back into the image once per axis.
  const reflect = Int32Array.from({ length: size + 2 * radius }, (_, i) => {
    const p = i - radius;
    if (p < 0) return -p - 1;
    return p < size ? p : 2 * size - 1 - p;
  });
  const brightness = new Float64Array(size * size);
  for (const { x, y, flux } of galaxies) {
    for (let j = 0; j < weights.length; j++) {
      const row = reflect[y + j] * size;
      const amount = flux * weights[j];
      for (let i = 0; i < weights.length; i++) {
        brightness[row + reflect[x + i]] += amount * weights[i];
      }
    }
  }
  return brightness;
}

// Both panels use the same simulated frequency slice. Only the galaxy
// catalogue has a detection threshold.
function showMappingDemo(figure) {
  const [sky, map] = figure.querySelectorAll("canvas");
  const dots = sky.getContext("2d"), field = map.getContext("2d");
  if (!dots || !field) return;
  const size = map.width;
  const threshold = figure.querySelector("#flux-limit");
  const scale = figure.querySelector("#smoothing-scale");
  const widthMpc = 120;
  let seed = 4328;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const scatter = () => random() + random() + random() - 1.5;
  // Place galaxies along filaments with a few compact groups and field sources.
  const nodes = [[.09,.27], [.38,.17], [.58,.42], [.86,.21], [.24,.64], [.54,.84], [.83,.71]];
  const edges = [[0,1], [1,2], [2,3], [2,4], [4,5], [5,6], [2,6], [0,4]];
  const galaxies = [];
  dots.scale(sky.width / size, sky.height / size);
  for (let i = 0; i < 490; i++) {
    let x = random(), y = random();
    if (i < 390) {
      const [a,b] = edges[Math.floor(random() * edges.length)];
      const t = i < 135 ? 0 : random();
      x = nodes[a][0] * (1 - t) + nodes[b][0] * t + .085 * scatter();
      y = nodes[a][1] * (1 - t) + nodes[b][1] * t + .085 * scatter();
    }
    const flux = .12 + random() ** 2;
    x = Math.floor(x * size);
    y = Math.floor(y * size);
    if (x < 0 || x >= size || y < 0 || y >= size) continue;
    galaxies.push({ x, y, flux });
  }
  const brightest = Math.max(...galaxies.map(g => g.flux));
  const total = galaxies.reduce((sum, g) => sum + g.flux, 0);

  function drawSurvey() {
    const limit = threshold.valueAsNumber;
    const cutoff = brightest * (limit / 100);
    threshold.setAttribute("aria-valuetext", limit + "% of the brightest galaxy’s flux");
    figure.querySelector("#flux-value").textContent = limit + "%";
    dots.clearRect(0, 0, size, size);
    let detected = 0, missedFlux = 0;
    for (const { x, y, flux } of galaxies) {
      if (flux < cutoff) {
        missedFlux += flux;
        continue;
      }
      detected++;
      dots.fillStyle = flux > .82 ? "#ffd198" : "#c0eef1";
      dots.globalAlpha = .4 + .52 * flux;
      dots.beginPath();
      dots.arc(x + .5, y + .5, .6 + 1.05 * flux, 0, 2 * Math.PI);
      dots.fill();
    }
    const fraction = 100 * missedFlux / total;
    const note = figure.querySelector(".plot-note");
    note.textContent = detected === galaxies.length
      ? `The survey detects all ${detected} galaxies. Raising the survey limit leaves their combined emission in the map.`
      : `The survey detects ${detected} of ${galaxies.length} galaxies. The fainter galaxies still supply ${fraction.toFixed(1)}% of the mapped emission.`;
  }

  const colors = [[16,40,54], [25,76,106], [28,137,150], [115,203,188], [255,209,127], [255,244,195]];
  const image = field.createImageData(size, size);
  function drawMap() {
    const fwhm = scale.valueAsNumber;
    scale.setAttribute("aria-valuetext", `${fwhm} comoving Mpc, Gaussian full width at half maximum`);
    figure.querySelector("#smoothing-value").textContent = fwhm + " Mpc";
    const brightness = smoothSky(galaxies, size, fwhm * size / widthMpc);
    let peak = 0;
    for (const value of brightness) peak = Math.max(peak, value);
    // Stretch the colour scale separately for each width to show faint emission.
    for (let i = 0; i < brightness.length; i++) {
      const c = Math.sqrt(brightness[i] / peak) * (colors.length - 1);
      const lo = Math.min(Math.floor(c), colors.length - 2);
      for (let j = 0; j < 3; j++) {
        const from = colors[lo][j], to = colors[lo + 1][j];
        image.data[4 * i + j] = from + (c - lo) * (to - from);
      }
      image.data[4 * i + 3] = 255;
    }
    field.putImageData(image, 0, 0);
  }

  // Count the first adjustment of each control per page, without recording its value.
  for (const control of [threshold, scale]) {
    control.addEventListener("input", () => {
      window.goatcounter?.count?.({
        event: true,
        path: `map-${control.id}`,
        title: `Intensity map · ${control.labels[0].textContent}`
      });
    }, { once: true });
  }

  threshold.addEventListener("input", drawSurvey);
  let frame;
  scale.addEventListener("input", () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(drawMap);
  });
  drawSurvey();
  drawMap();
  figure.hidden = false;
}

// Table 1 gives each power limit as the square of an amplitude in mK.
// Plot the squared values on logarithmic axes, with a downward arrow per bin.
function showPowerLimits(figure) {
  const box = figure.querySelector(".limit-chart");
  const limits = Array.from(figure.querySelectorAll("tbody tr"), row => ({
    k: Number(row.cells[0].textContent), amplitude: Number(row.cells[2].querySelector("span").textContent)
  }));
  function draw() {
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    const left = 45, right = w - 16, top = 35, bottom = h - 46;
    const x = k => left + (right - left) * Math.log(k / .16) / Math.log(8 / .16);
    const y = p => top + (bottom - top) * (5 - Math.log10(p)) / 4.5;
    const svg = svgElement("svg", { viewBox: "0 0 " + w + " " + h, "text-anchor": "middle" });
    const label = (x, y, value, anchor = "middle") =>
      svg.append(svgElement("text", { x, y, "text-anchor": anchor }, value));
    label(left, 20, "Δ²(k)  [mK²]", "start");
    label(right, 20, "2σ upper limits", "end");
    for (const [i, tick] of ["10", "10²", "10³", "10⁴", "10⁵"].entries()) {
      const row = y(10 ** (i + 1));
      svg.append(svgElement("line", { x1: left, x2: right, y1: row, y2: row, class: "limit-line" }));
      label(left - 8, row + 4, tick, "end");
    }
    svg.append(svgElement("line", { x1: left, x2: right, y1: bottom, y2: bottom, class: "limit-line" }));
    for (const k of [.2, .5, 1, 2, 5]) label(x(k), bottom + 17, k);
    label((left + right) / 2, h - 8, "Wavenumber k  [Mpc⁻¹]");
    const length = Math.min(17, (bottom - top) / 7);
    for (const { k, amplitude } of limits) {
      const mark = svgElement("path", {
        transform: "translate(" + x(k) + " " + y(amplitude ** 2) + ")",
        d: "M-6 0H6 M0 0V" + length + "l-4 -4m4 4l4 -4", class: "limit-mark"
      });
      mark.append(svgElement("title", {}, k + " Mpc⁻¹ · limit (" + amplitude.toFixed(2) + " mK)²"));
      svg.append(mark);
    }
    box.replaceChildren(svg);
  }
  box.hidden = false;
  draw();
  new ResizeObserver(draw).observe(box);
}

showPowerLimits(document.getElementById("power-limits"));
showMappingDemo(document.getElementById("mapping-demo"));
