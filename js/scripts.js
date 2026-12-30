/* =========================================================
   Drive View — view.js (solo lectura)
   Lee el listado desde tu Apps Script WebApp (Sheets)
   ========================================================= */

// 1) CONFIG — pegá tu endpoint:
const SHEETS_ENDPOINT =
  "https://script.google.com/macros/s/AKfycbwmWHPB1JszHHIsh9qM25J1Hv-rBfpeK2iRijZUBv4BzVawDA48JmD82jbLvBq7FDsn5w/exec";

// === STATE ===
let ALL = [];
let VIEW = [];

const el = (id) => document.getElementById(id);

const ui = {
  q: el("q"),
  type: el("type"),
  category: el("category"),
  series: el("series"),
  season: el("season"),
  sort: el("sort"),
  view: el("view"),
  list: el("list"),
  grid: el("grid"),
  status: el("status"),
  countPill: el("countPill"),
  btnRefresh: el("btnRefresh"),
  btnCopyGroup: el("btnCopyGroup"),
};

function toast(msg, ms = 2800) {
  const t = el("toast");
  t.textContent = msg;
  t.style.display = "block";
  t.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    t.classList.remove("show");
    t.style.display = "none";
  }, ms);
}

// === HELPERS ===
function norm(s) { return String(s || "").trim(); }
function lower(s) { return norm(s).toLowerCase(); }

function guessType(mime) {
  const m = String(mime || "");
  if (m.startsWith("video/")) return "video";
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("audio/")) return "audio";
  if (m === "application/pdf") return "pdf";
  if (m === "application/vnd.google-apps.document") return "doc";
  if (m === "application/vnd.google-apps.spreadsheet") return "sheet";
  if (m === "application/vnd.google-apps.presentation") return "slide";
  return "other";
}

function fmtBytes(x) {
  const n = Number(x);
  if (!Number.isFinite(n) || n <= 0) return "";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let v = n, i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(2)} ${u[i]}`;
}

function fecha(iso) {
  const d = new Date(iso);
  return iso && !isNaN(d) ? d.toLocaleDateString("es-AR") : "";
}

function iconEmoji(mime) {
  const t = guessType(mime);
  if (t === "video") return "🎬";
  if (t === "image") return "🖼️";
  if (t === "audio") return "🎵";
  if (t === "pdf") return "📄";
  if (t === "doc") return "📝";
  if (t === "sheet") return "📊";
  if (t === "slide") return "📽️";
  return "📦";
}

// Solo direcciones https: lo demás no se abre ni se copia
function getBestLink(row) {
  return [row.publicLink, row.webViewLink].map(norm).find(x => /^https:\/\//i.test(x)) || "";
}

// === LOAD ===
async function load() {
  ui.status.textContent = "Cargando…";
  ui.btnRefresh.disabled = true;
  try {
    const url = `${SHEETS_ENDPOINT}?mode=list&limit=20000`;
    const r = await fetch(url, { cache: "no-store" });
    const data = await r.json();
    if (!data?.ok) throw new Error(data?.error || "No se pudo leer la planilla");

    ALL = (data.rows || []).filter(x => x.fileId).map(x => ({
      ...x,
      _name: lower(x.displayName || x.name),
      _display: norm(x.displayName || x.name),
      _qname: lower(`${x.displayName || x.name} ${x.tags || ""}`),
      _type: guessType(x.mimeType),
      _category: norm(x.category || x.library),
      _series: norm(x.series || x.saga), // si no hay series, usamos saga
      _season: norm(x.season),
      _date: String(x.modifiedTime || x.uploadedAt || ""),
      _size: Number(x.size || 0),
      _link: getBestLink(x)
    }));

    buildFacetOptions();
    apply();
  } catch (e) {
    console.warn(e);
    ui.status.textContent = ALL.length ? "No se pudo actualizar" : "No se pudo cargar la lista. Tocá Refrescar.";
    toast("No se pudo leer la lista. Probá de nuevo.");
  } finally {
    ui.btnRefresh.disabled = false;
  }
}

// "Temporada 2" antes que "Temporada 10", y sin separar los acentos
const comparar = new Intl.Collator("es", { sensitivity: "base", numeric: true }).compare;

function uniqSorted(arr) {
  return Array.from(new Set(arr.filter(Boolean))).sort(comparar);
}

function buildFacetOptions() {
  const antes = [ui.category.value, ui.series.value, ui.season.value];
  // Categorías
  const cats = uniqSorted(ALL.map(x => x._category));
  ui.category.innerHTML = `<option value="">Todas</option>` + cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");

  // Series/Sagas
  const series = uniqSorted(ALL.map(x => x._series));
  ui.series.innerHTML = `<option value="">Todas</option>` + series.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");

  // Temporadas: se llenan según serie seleccionada
  ui.category.value = antes[0];
  ui.series.value = antes[1];
  if (ui.category.selectedIndex < 0) ui.category.value = "";
  if (ui.series.selectedIndex < 0) ui.series.value = "";
  refreshSeasons();
  ui.season.value = antes[2];
  if (ui.season.selectedIndex < 0) ui.season.value = "";
}

function refreshSeasons() {
  const selSeries = norm(ui.series.value);
  if (!selSeries) {
    ui.season.disabled = true;
    ui.season.innerHTML = `<option value="">Todas</option>`;
    return;
  }

  const seasons = uniqSorted(
    ALL.filter(x => x._series === selSeries).map(x => x._season)
  );

  ui.season.disabled = false;
  ui.season.innerHTML = `<option value="">Todas</option>` + seasons.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
}

// === FILTER + SORT ===
function apply() {
  const q = lower(ui.q.value);
  const type = ui.type.value;
  const category = norm(ui.category.value);
  const series = norm(ui.series.value);
  const season = norm(ui.season.value);

  VIEW = ALL.filter(x => {
    if (q && !x._qname.includes(q)) return false;
    if (type !== "all" && x._type !== type) return false;
    if (category && x._category !== category) return false;
    if (series && x._series !== series) return false;
    if (season && x._season !== season) return false;
    return true;
  });

  sortView();
  render();
}

function sortView() {
  const s = ui.sort.value;
  const str = (x) => String(x || "");
  const num = (x) => Number(x || 0);

  if (s === "date_desc") VIEW.sort((a, b) => str(b._date).localeCompare(str(a._date)));
  else if (s === "date_asc") VIEW.sort((a, b) => str(a._date).localeCompare(str(b._date)));
  else if (s === "name_asc") VIEW.sort((a, b) => comparar(str(a._display), str(b._display)));
  else if (s === "name_desc") VIEW.sort((a, b) => comparar(str(b._display), str(a._display)));
  else if (s === "size_desc") VIEW.sort((a, b) => num(b._size) - num(a._size));
  else if (s === "size_asc") VIEW.sort((a, b) => num(a._size) - num(b._size));
}


// === RENDER ===
function render() {
  ui.countPill.textContent = `${VIEW.length} items`;
  ui.status.textContent = `Mostrando: ${VIEW.length}`;

  const mode = ui.view.value;
  ui.list.style.display = (mode === "list") ? "" : "none";
  ui.grid.style.display = (mode === "grid") ? "" : "none";

  if (mode === "list") renderList();
  else renderGrid();
}

function renderList() {
  if (!VIEW.length) {
    ui.list.innerHTML = `<div class="muted" style="padding:14px;">No hay resultados.</div>`;
    return;
  }

  ui.list.innerHTML = VIEW.map(row => {
    const link = row._link;
    const extra = [
      row.mimeType ? row.mimeType : "",
      row._category ? `Cat: ${row._category}` : "",
      row._series ? `Serie/Saga: ${row._series}` : "",
      row._season ? `Temp: ${row._season}` : "",
      row.size ? fmtBytes(row.size) : "",
      fecha(row._date)
    ].filter(Boolean).join(" • ");

    return `
      <div class="row">
        <div class="left">
          <div class="icon">${iconEmoji(row.mimeType)}</div>
          <div class="meta">
            <div class="name" title="${escapeHtml(row._display)}">${escapeHtml(row._display)}</div>
            <div class="info" title="${escapeHtml(extra)}">${escapeHtml(extra)}</div>
          </div>
        </div>

        <div class="btns">
          <button class="btnSmall" data-abrir="${escapeHtml(link)}">Abrir</button>
          <button class="btnSmall" data-copiar="${escapeHtml(link)}">Copiar link</button>
          <button class="btnSmall" data-copiar="${escapeHtml(row.fileId)}">Copiar ID</button>
        </div>
      </div>
    `;
  }).join("");
}

function renderGrid() {
  if (!VIEW.length) {
    ui.grid.innerHTML = `<div class="muted" style="padding:14px;">No hay resultados.</div>`;
    return;
  }

  ui.grid.innerHTML = VIEW.map(row => {
    const link = row._link;
    const sub = [
      row._category || "",
      row._series ? `${row._series}${row._season ? " · T" + row._season : ""}` : "",
      row.size ? fmtBytes(row.size) : ""
    ].filter(Boolean).join(" · ");

    return `
      <div class="cardItem">
        <div class="thumb">${iconEmoji(row.mimeType)}</div>
        <div class="body">
          <div style="font-weight:900; margin-bottom:6px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"
               title="${escapeHtml(row._display)}">${escapeHtml(row._display)}</div>
          <div class="small" title="${escapeHtml(sub)}">${escapeHtml(sub || row.mimeType || "")}</div>
        </div>
        <div class="cardBtns">
          <button class="btnSmall" data-abrir="${escapeHtml(link)}">Abrir</button>
          <button class="btnSmall" data-copiar="${escapeHtml(link)}">Copiar link</button>
        </div>
      </div>
    `;
  }).join("");
}

// === ACTIONS ===
function openLink(url) {
  if (!url) { toast("No hay link"); return; }
  window.open(url, "_blank", "noopener");
}

async function copyText(t, aviso = "Copiado") {
  if (!t) { toast("No hay link"); return; }
  try {
    await navigator.clipboard.writeText(t);
    toast(aviso);
  } catch {
    toast("No se pudo copiar");
  }
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-abrir], [data-copiar]");
  if (!b) return;
  if ("abrir" in b.dataset) openLink(b.dataset.abrir);
  else copyText(b.dataset.copiar);
});

ui.btnCopyGroup.addEventListener("click", async () => {
  const links = VIEW.map(x => x._link).filter(Boolean);
  if (!links.length) { toast("No hay links"); return; }
  await copyText(links.join("\n"), `Copiados ${links.length} links`);
});

// === SAFE HTML helpers ===
function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

// === EVENTS ===
ui.btnRefresh.addEventListener("click", load);
ui.q.addEventListener("input", apply);
ui.type.addEventListener("change", apply);
ui.category.addEventListener("change", apply);
ui.series.addEventListener("change", () => { refreshSeasons(); apply(); });
ui.season.addEventListener("change", apply);
ui.sort.addEventListener("change", apply);
ui.view.addEventListener("change", render);

// === BOOT ===
load();
