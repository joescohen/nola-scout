/* NOLA Scout — Client-side interactive map, 12/15/18 headcount engine,
 * deterministic rubric scorer, photo reel & lightbox, Weekend Tray & URL state sync. */
(function () {
  "use strict";

  const DATA = window.NOLA_SCOUT_DATA;
  if (!DATA) return;

  const PLACES = DATA.places;
  const BY_ID = Object.fromEntries(PLACES.map((p) => [p.id, p]));
  const ROUTES = DATA.routes;
  const RUBRICS = DATA.rubrics;
  const HEADCOUNTS = DATA.meta.headcounts || [10, 12, 15, 18];
  const TRIP_BASICS = DATA.trip_basics || [];
  const AUDITED_OUT = DATA.audited_out || [];
  const PRIOR_MAP = DATA.prior_page_map || [];

  const TABS = [
    { id: "stay", label: "Stay", icon: "home" },
    { id: "day", label: "Day", icon: "sun" },
    { id: "eat", label: "Eat", icon: "utensils" },
    { id: "night", label: "Night", icon: "music" },
  ];

  const TRAY_SLOTS = [
    { id: "thu_night", day: "Thursday", label: "Thu Night (Arrival Dinner / Drinks)" },
    { id: "fri_day", day: "Friday", label: "Fri Day (Activity / Lunch)" },
    { id: "fri_dinner", day: "Friday", label: "Fri Dinner" },
    { id: "fri_night", day: "Friday", label: "Fri Night" },
    { id: "sat_day", day: "Saturday", label: "Sat Day (Main Activity)" },
    { id: "sat_dinner", day: "Saturday", label: "Sat Dinner (Flagship)" },
    { id: "sat_night", day: "Saturday", label: "Sat Night" },
    { id: "sun_brunch", day: "Sunday", label: "Sun Brunch / Send-Off" },
  ];

  const STORAGE_KEY = "nola_scout_state_v2";

  const ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
    utensils: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    walk: '<circle cx="12" cy="5" r="1.6"/><path d="m9 20 2-6-2-3 4-2 2 3 3 1"/><path d="m13 14 2 6"/>',
    car: '<path d="M5 17h14v-5l-2-5H7l-2 5v5Z"/><circle cx="7.5" cy="17.5" r="1.5"/><circle cx="16.5" cy="17.5" r="1.5"/>',
    chevL: '<path d="M15 18l-6-6 6-6"/>',
    chevR: '<path d="M9 18l6-6-6-6"/>',
    ext: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    map: '<polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><path d="M8 2v16M16 6v16"/>',
    tray: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    star: '<polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.8 5.8 21 7 14.1 2 9.3 8.9 8.3"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  };

  function svgIcon(name, size = 14) {
    return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;
  }

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function defaultWeights() {
    const w = {};
    for (const [tab, items] of Object.entries(RUBRICS)) {
      w[tab] = {};
      for (const it of items) w[tab][it.key] = it.default;
    }
    return w;
  }

  // Application State
  const state = {
    tab: "stay",
    baseId: DATA.meta.default_base,
    hc: DATA.meta.default_headcount,
    fltFits: false,
    fltWalk: false,
    fltCommon: false,
    fltShort: false,
    cluster: "all",
    sort: "score",
    q: "",
    showZones: true,
    showAllPins: false,
    triage: {}, // placeId -> "in" | "maybe" | "out"
    tray: {},   // slotId -> placeId
    weights: defaultWeights(),
    prefOpen: false,
    compareIds: [],
    reelIdx: {}, // placeId -> active photo index
    activeDossierId: null,
    activeSheet: null, // "context" | "filter" | "more" | "tray" | "dossier"
    mapOpen: false,
    lbPhotos: [],
    lbIdx: 0,
  };

  function loadState() {
    let loaded = null;
    try {
      if (location.hash && location.hash.startsWith("#s=")) {
        const b64 = decodeURIComponent(location.hash.slice(3));
        loaded = JSON.parse(atob(b64));
      } else {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) loaded = JSON.parse(raw);
      }
    } catch (_) {}
    if (!loaded || typeof loaded !== "object") return;
    if (loaded.baseId && BY_ID[loaded.baseId]) state.baseId = loaded.baseId;
    if (HEADCOUNTS.includes(Number(loaded.hc))) state.hc = Number(loaded.hc);
    if (TABS.some((t) => t.id === loaded.tab)) state.tab = loaded.tab;
    if (loaded.triage && typeof loaded.triage === "object") state.triage = loaded.triage;
    if (loaded.tray && typeof loaded.tray === "object") state.tray = loaded.tray;
    if (loaded.weights && typeof loaded.weights === "object") {
      for (const tab of Object.keys(RUBRICS)) {
        if (loaded.weights[tab]) {
          for (const item of RUBRICS[tab]) {
            const v = loaded.weights[tab][item.key];
            if (typeof v === "number" && v >= 0 && v <= 10) state.weights[tab][item.key] = v;
          }
        }
      }
    }
  }

  function saveState() {
    try {
      const snap = {
        baseId: state.baseId,
        hc: state.hc,
        tab: state.tab,
        triage: state.triage,
        tray: state.tray,
        weights: state.weights,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snap));
    } catch (_) {}
  }

  function encodeShareUrl() {
    const snap = {
      baseId: state.baseId,
      hc: state.hc,
      tab: state.tab,
      triage: state.triage,
      tray: state.tray,
      weights: state.weights,
    };
    const b64 = btoa(JSON.stringify(snap));
    return `${location.origin}${location.pathname}#s=${encodeURIComponent(b64)}`;
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove("show"), 2400);
  }

  // Deterministic Headcount-Aware Rubric Score (0-10 normalized weights; symmetric ties)
  function normalizedPcts(tab) {
    const rubric = RUBRICS[tab] || [];
    const wMap = state.weights[tab] || {};
    const vals = rubric.map((it) => Number(wMap[it.key] ?? it.default));
    const sum = vals.reduce((a, b) => a + b, 0);
    if (sum <= 0) return Object.fromEntries(rubric.map((it) => [it.key, Math.round(100 / rubric.length)]));
    return Object.fromEntries(rubric.map((it, i) => [it.key, Math.round((vals[i] / sum) * 100)]));
  }

  function computeScore(place) {
    const rubric = RUBRICS[place.tab] || [];
    const wMap = state.weights[place.tab] || {};
    let totalW = 0;
    let sum = 0;
    for (const item of rubric) {
      const w = Number(wMap[item.key] ?? item.default);
      const val = place.scores && typeof place.scores[item.key] === "number" ? place.scores[item.key] : 0;
      totalW += w;
      sum += w * val;
    }
    if (totalW <= 0) return 0;
    let score = sum / totalW;
    const fitStatus = getFit(place).status;
    if (fitStatus === "conditional") score -= 5;
    else if (fitStatus === "breaks") score -= 16;
    return Math.max(0, Math.min(100, Math.round(score)));
  }

  function getRoute(place) {
    if (place.tab === "stay") return null;
    const baseRoutes = ROUTES[state.baseId];
    return baseRoutes ? baseRoutes[place.id] || null : null;
  }

  function formatDistBadge(place) {
    if (place.tab === "stay") {
      if (place.id === state.baseId) {
        return { text: "Active Home Base", cls: "dist-walk", icon: "home" };
      }
      return { text: place.cluster, cls: "dist-ride", icon: "pin" };
    }
    const r = getRoute(place);
    if (!r) return { text: place.cluster, cls: "dist-ride", icon: "pin" };
    if (r.mode === "walk") {
      return { text: `${r.walk_min} min walk (${r.walk_mi} mi)`, cls: "dist-walk", icon: "walk" };
    }
    if (r.mode === "walk_or_ride") {
      return { text: `${r.walk_min}m walk / ${r.ride_min}m Uber`, cls: "dist-walk", icon: "walk" };
    }
    return { text: `~${r.ride_min} min Uber XL`, cls: "dist-ride", icon: "car" };
  }

  function getFit(place, hc = state.hc, slotId = null) {
    if (slotId && place.slot_fit_override?.[slotId]?.[String(hc)]) {
      return place.slot_fit_override[slotId][String(hc)];
    }
    return place.fit[String(hc)] || { status: "conditional", label: "Verify", detail: "" };
  }

  function getPriceNum(place, hc = state.hc, slotId = null) {
    if (slotId && place.slot_price_pp && typeof place.slot_price_pp[slotId] === "number") {
      return place.slot_price_pp[slotId];
    }
    return place.price_pp[String(hc)];
  }

  function getPrice(place, hc = state.hc, slotId = null) {
    const val = getPriceNum(place, hc, slotId);
    if (!val && val !== 0) return "—";
    if (val === 0 && getFit(place, hc, slotId).status === "breaks") return "N/A";
    if (val === 0) return "Free";
    return `$${val}/pp`;
  }

  function getFilteredPlaces() {
    const q = state.q.trim().toLowerCase();
    const list = PLACES.filter((p) => {
      if (p.tab !== state.tab) return false;
      if (state.cluster !== "all" && p.cluster !== state.cluster) return false;
      if (state.fltFits && getFit(p).status !== "works") return false;
      if (state.fltShort) {
        const tr = state.triage[p.id];
        if (tr !== "in" && tr !== "maybe") return false;
      }
      if (state.fltWalk && p.tab !== "stay") {
        const r = getRoute(p);
        if (!r || (r.mode !== "walk" && r.mode !== "walk_or_ride")) return false;
      }
      if (state.fltCommon && p.tab === "stay") {
        if (p.common_space_info?.tier !== "private_all") return false;
      }
      if (q) {
        const hay = `${p.name} ${p.subtitle} ${p.neighborhood} ${p.cluster} ${p.social_pulse?.summary || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (state.sort === "price") {
        const pa = a.price_pp[String(state.hc)] || 9999;
        const pb = b.price_pp[String(state.hc)] || 9999;
        return pa - pb;
      }
      if (state.sort === "dist" && state.tab !== "stay") {
        const ra = getRoute(a);
        const rb = getRoute(b);
        const da = ra ? ra.walk_min : 999;
        const db = rb ? rb.walk_min : 999;
        return da - db;
      }
      // Default: put "out" cards gently below unless equal, otherwise rubric score desc
      const outA = state.triage[a.id] === "out" ? 1 : 0;
      const outB = state.triage[b.id] === "out" ? 1 : 0;
      if (outA !== outB) return outA - outB;
      return computeScore(b) - computeScore(a);
    });
    return list;
  }

  // ---- LEAFLET MAP ----
  const NOLA_ZONES = [
    {
      name: "French Quarter",
      short: "French Quarter",
      cluster: "French Quarter",
      color: "#b07617",
      vibe: "Historic core · Bourbon, Royal & classic Creole dining",
      verdict: "Highest walkability for classic NOLA bars, oysters, and balconies. Hardest curb pickup for 3-4 Uber XLs — walk to Canal St or Rampart to hail rides.",
      labelPos: [29.9612, -90.0666],
      coords: [[29.9502, -90.0629], [29.9562, -90.0742], [29.9660, -90.0655], [29.9606, -90.0566]],
    },
    {
      name: "CBD / Warehouse District",
      short: "CBD / Warehouse",
      cluster: "CBD / Warehouse",
      color: "#174a3a",
      vibe: "Best group home base · big hotels, top restaurants, easy Ubers",
      verdict: "Top bachelor-group home base: legal large suites & hotel blocks, Cochon/Peche/Herbsaint dinners, 5-12 min walk across Canal to the Quarter, and effortless van pickups.",
      labelPos: [29.9476, -90.0785],
      coords: [[29.9502, -90.0629], [29.9556, -90.0748], [29.9445, -90.0785], [29.9388, -90.0672], [29.9415, -90.0615]],
    },
    {
      name: "Marigny / Frenchmen",
      short: "Marigny / Frenchmen",
      cluster: "Marigny / Bywater",
      color: "#684299",
      vibe: "Live brass & jazz corridor · less touristy than Bourbon",
      verdict: "Best late-night live music stretch in town (Spotted Cat, d.b.a., Blue Nile, Paladar 511). Walkable from the lower Quarter or a 6-8 min Uber from CBD.",
      labelPos: [29.9654, -90.0528],
      coords: [[29.9606, -90.0566], [29.9668, -90.0642], [29.9685, -90.0510], [29.9620, -90.0490]],
    },
    {
      name: "Garden District / Irish Channel",
      short: "Garden Dist. / Irish Ch.",
      cluster: "Irish Channel / Garden District",
      color: "#1e7278",
      vibe: "Daytime patios, breweries, Magazine St & Commander's",
      verdict: "Best daytime hangout zone: Tchoup Yard, Miel/Urban South breweries, Hot Tin rooftop, and Commander's Palace. 10-14 min Uber or St. Charles streetcar from CBD.",
      labelPos: [29.9278, -90.0802],
      coords: [[29.9412, -90.0740], [29.9385, -90.0652], [29.9168, -90.0958], [29.9268, -90.0985]],
    },
    {
      name: "Bywater",
      short: "Bywater",
      cluster: "Marigny / Bywater",
      color: "#a85232",
      vibe: "Chill daytime patios · Bacchanal, Parleaux & The Joint BBQ",
      verdict: "Laid-back afternoon oasis past the railroad tracks: Bacchanal Wine backyard, Parleaux Beer Lab, and The Joint BBQ. 10-12 min Uber from CBD.",
      labelPos: [29.9632, -90.0398],
      coords: [[29.9620, -90.0490], [29.9685, -90.0510], [29.9665, -90.0305], [29.9588, -90.0310]],
    },
    {
      name: "Mid-City",
      short: "Mid-City",
      cluster: "Mid-City",
      color: "#425b78",
      vibe: "Local eats & Bayou St. John · Parkway Po-Boys & Toups'",
      verdict: "Worth a daytime Uber (12-15 min from CBD) for Parkway Bakery po-boys, Toups' Meatery, or wrong-side-of-town hangover food away from Quarter crowds.",
      labelPos: [29.9720, -90.1005],
      coords: [[29.9635, -90.0880], [29.9785, -90.0880], [29.9785, -90.1060], [29.9635, -90.1180]],
    },
  ];

  const NOLA_STREETS = [
    {
      name: "Bourbon St",
      role: "Classic Quarter nightlife strip",
      color: "#b53b27",
      verdict: "Do it once for ~2 hours (Lafitte's Blacksmith Shop, Pat O's courtyard, or a private balcony), then pivot to Frenchmen or Royal before it gets repetitive.",
      labelPos: [29.9593, -90.0649],
      coords: [[29.95392, -90.06970], [29.96345, -90.06121]],
    },
    {
      name: "Royal St",
      role: "Prettiest Quarter stroll & cocktail corridor",
      color: "#9b6316",
      verdict: "One block off Bourbon with 10x the class: Hotel Monteleone Carousel Bar, Mr. B's Bistro, antique galleries, and daytime street jazz without the chaos.",
      labelPos: [29.9565, -90.0659],
      coords: [[29.95336, -90.06880], [29.96280, -90.06033]],
    },
    {
      name: "Frenchmen St",
      role: "#1 live brass, funk & jazz street",
      color: "#673c9c",
      verdict: "The undisputed live-music corridor (Spotted Cat, d.b.a., Blue Nile, Bamboula's). Best Friday or Saturday night anchor after dinner.",
      labelPos: [29.9640, -90.0578],
      coords: [[29.96165, -90.05745], [29.96459, -90.05793], [29.96685, -90.05810]],
    },
    {
      name: "Canal St",
      role: "Quarter / CBD dividing line & ride pickup",
      color: "#425157",
      dash: "7 6",
      verdict: "Separates the French Quarter from CBD/Warehouse. Wide boulevard with streetcars — the cleanest curb for meeting party vans or multiple Uber XLs.",
      labelPos: [29.9522, -90.0665],
      coords: [[29.95025, -90.06285], [29.95336, -90.06880], [29.95625, -90.07420]],
    },
    {
      name: "St. Charles Ave",
      role: "Historic streetcar spine (CBD → Garden Dist.)",
      color: "#174a3a",
      verdict: "Runs past Hotel Perle, Herbsaint, and Residence Inn straight down to the Pontchartrain Hotel (Hot Tin) and Garden District mansions.",
      labelPos: [29.9378, -90.0764],
      coords: [[29.95295, -90.06916], [29.94299, -90.07183], [29.93524, -90.07913], [29.93064, -90.08597]],
    },
    {
      name: "Magazine St",
      role: "Warehouse dining → Garden Dist. & Irish Channel bars",
      color: "#1a6e73",
      verdict: "Connects flagship Warehouse dinners (Peche, Compere Lapin, Cochon nearby on Tchoupitoulas) straight down to Lower Garden District & Irish Channel bars and breweries.",
      labelPos: [29.9396, -90.0709],
      coords: [[29.95192, -90.06728], [29.94661, -90.06863], [29.93927, -90.07107], [29.93422, -90.07231], [29.92945, -90.07681], [29.92602, -90.08251]],
    },
  ];

  let map = null;
  let overlaysLayer = null;
  let markersLayer = null;
  let ringsLayer = null;
  const markerById = {};

  function syncZoomClass() {
    if (!map) return;
    map.getContainer().classList.toggle("zoom-far", map.getZoom() < 13);
  }

  function initMap() {
    map = L.map("map", { zoomControl: false, scrollWheelZoom: true }).setView([29.951, -90.068], 14);
    L.control.zoom({ position: "bottomright" }).addTo(map);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);
    map.createPane("zonesPane").style.zIndex = 360;
    map.createPane("streetsPane").style.zIndex = 385;
    map.createPane("labelsPane").style.zIndex = 460;
    overlaysLayer = L.layerGroup().addTo(map);
    ringsLayer = L.layerGroup().addTo(map);
    markersLayer = L.layerGroup().addTo(map);
    map.on("zoomend", syncZoomClass);
    syncZoomClass();
  }

  function renderMapOverlays() {
    if (!map || !overlaysLayer) return;
    overlaysLayer.clearLayers();
    if (!state.showZones) return;

    for (const z of NOLA_ZONES) {
      const isActive = state.cluster === z.cluster;
      const popHtml = `
        <div class="pop-title" style="color:${z.color}">${esc(z.name)}</div>
        <div class="pop-meta" style="font-weight:700;color:var(--ink)">${esc(z.vibe)}</div>
        <div class="pop-meta">${esc(z.verdict)}</div>
        <div class="pop-acts">
          <button type="button" class="pop-btn ${isActive ? "sec" : ""}" data-filter-cluster="${esc(z.cluster)}">${isActive ? "Show all areas" : `Filter to ${esc(z.cluster)}`}</button>
        </div>
      `;
      L.polygon(z.coords, {
        pane: "zonesPane",
        color: z.color,
        weight: isActive ? 2.6 : 1.8,
        dashArray: isActive ? null : "5 5",
        opacity: isActive ? 0.9 : 0.65,
        fillColor: z.color,
        fillOpacity: isActive ? 0.2 : 0.115,
      }).addTo(overlaysLayer).bindPopup(popHtml, { maxWidth: 260, autoPanPaddingTopLeft: [16, 68], autoPanPaddingBottomRight: [16, 52] });

      const zIcon = L.divIcon({
        className: "ns-zone-lbl",
        html: `<span class="zone-chip ${isActive ? "active" : ""}" style="--zc:${z.color}"><i></i>${esc(z.short)}</span>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      L.marker(z.labelPos, { pane: "labelsPane", icon: zIcon, zIndexOffset: 10 })
        .addTo(overlaysLayer)
        .bindPopup(popHtml, { maxWidth: 260, autoPanPaddingTopLeft: [16, 68], autoPanPaddingBottomRight: [16, 52] });
    }

    for (const s of NOLA_STREETS) {
      const popHtml = `
        <div class="pop-title" style="color:${s.color}">${esc(s.name)}</div>
        <div class="pop-meta" style="font-weight:700;color:var(--ink)">${esc(s.role)}</div>
        <div class="pop-meta" style="margin-bottom:0">${esc(s.verdict)}</div>
      `;
      L.polyline(s.coords, {
        pane: "streetsPane",
        color: "#ffffff",
        weight: 7,
        opacity: 0.65,
        lineCap: "round",
        lineJoin: "round",
        interactive: false,
      }).addTo(overlaysLayer);

      L.polyline(s.coords, {
        pane: "streetsPane",
        color: s.color,
        weight: 4,
        opacity: 0.86,
        dashArray: s.dash || null,
        lineCap: "round",
        lineJoin: "round",
      }).addTo(overlaysLayer).bindPopup(popHtml, { maxWidth: 250, autoPanPaddingTopLeft: [16, 68], autoPanPaddingBottomRight: [16, 52] });

      const sIcon = L.divIcon({
        className: "ns-street-lbl",
        html: `<span class="street-chip" style="--sc:${s.color}">${esc(s.name)}</span>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      L.marker(s.labelPos, { pane: "labelsPane", icon: sIcon, zIndexOffset: 20 })
        .addTo(overlaysLayer)
        .bindPopup(popHtml, { maxWidth: 250, autoPanPaddingTopLeft: [16, 68], autoPanPaddingBottomRight: [16, 52] });
    }
  }

  function tabIconName(tab) {
    if (tab === "stay") return "home";
    if (tab === "day") return "sun";
    if (tab === "eat") return "utensils";
    return "music";
  }

  function renderMap(visiblePlaces, focusId = null) {
    if (!map) return;
    renderMapOverlays();
    markersLayer.clearLayers();
    ringsLayer.clearLayers();
    Object.keys(markerById).forEach((k) => delete markerById[k]);

    const base = BY_ID[state.baseId];
    if (base) {
      // 10-min (~780m) and 20-min (~1550m) walking rings around Home Base
      L.circle([base.lat, base.lon], {
        radius: 780,
        color: "#174a3a",
        weight: 1.4,
        dashArray: "5 5",
        fillColor: "#174a3a",
        fillOpacity: 0.045,
        interactive: false,
      }).addTo(ringsLayer);
      L.circle([base.lat, base.lon], {
        radius: 1550,
        color: "#174a3a",
        weight: 1,
        dashArray: "3 7",
        fillOpacity: 0,
        interactive: false,
      }).addTo(ringsLayer);
    }

    const visibleIds = new Set(visiblePlaces.map((p) => p.id));
    const toPlot = PLACES.filter((p) => {
      if (p.id === state.baseId) return true;
      if (visibleIds.has(p.id)) return true;
      if (state.showAllPins) return true;
      if (state.triage[p.id] === "in") return true;
      return false;
    });

    for (const p of toPlot) {
      const isBase = p.id === state.baseId;
      const inCurrent = visibleIds.has(p.id);
      const tr = state.triage[p.id];
      let cls = "ns-pin-dot";
      if (isBase) cls += " pin-base";
      else if (!inCurrent) cls += tr === "in" ? " pin-in pin-dim" : " pin-dim";
      else if (tr === "in") cls += " pin-in";
      else if (tr === "maybe") cls += " pin-maybe";
      else if (tr === "out") cls += " pin-out";
      if (focusId === p.id) cls += " pin-focus";

      const sz = isBase ? 36 : inCurrent ? 30 : 22;
      const icSz = isBase ? 17 : inCurrent ? 14 : 11;
      const html = `<div class="${cls}" title="${esc(p.name)}">${svgIcon(tabIconName(p.tab), icSz)}</div>`;
      const icon = L.divIcon({
        className: "ns-pin",
        html,
        iconSize: [sz, sz],
        iconAnchor: [sz / 2, sz / 2],
        popupAnchor: [0, -sz / 2 - 2],
      });

      const fit = getFit(p);
      const dist = formatDistBadge(p);
      const popHtml = `
        <div class="pop-title">${esc(p.name)}</div>
        <div class="pop-meta">${esc(p.neighborhood)} · ${esc(getPrice(p))} · ${esc(dist.text)}</div>
        <div class="pop-meta" style="color:${fit.status === "works" ? "#13553c" : fit.status === "breaks" ? "#9c2322" : "#8c510a"};font-weight:700">${state.hc} guys: ${esc(fit.label)}</div>
        <div class="pop-acts">
          <button type="button" class="pop-btn" data-open-dossier="${esc(p.id)}">View dossier</button>
          <button type="button" class="pop-btn sec" data-scroll-card="${esc(p.id)}">Show card</button>
        </div>
      `;
      const m = L.marker([p.lat, p.lon], { icon, zIndexOffset: isBase ? 1000 : inCurrent ? 500 : 100 })
        .addTo(markersLayer)
        .bindPopup(popHtml, { maxWidth: 260, autoPanPaddingTopLeft: [16, 68], autoPanPaddingBottomRight: [16, 52] });
      markerById[p.id] = m;
    }
  }

  // ---- DETAIL DOSSIER SHEET ----
  function formatFactLabel(k) {
    const map = {
      lodging_type: "Property Type",
      str_legality: "STR Legality",
      layout_12: "Setup at 12 Guys",
      layout_18: "Setup at 18 Guys",
      common_space: "Common Hangout Space",
      sunday_bag_hold: "Sunday Luggage Hold",
      cancellation_terms: "Cancellation / Block",
      duration: "Time Commitment",
      start_window: "Best Start Window",
      private_vs_shared: "Private vs Shared",
      outdoor_exposure: "Aug/Sep Heat & Sun",
      weather_backup: "Rain / Storm Backup",
      booking_lead: "Book Ahead Window",
      deposit_policy: "Deposit & Rules",
      cuisine: "Cuisine Style",
      meal_slots: "Meal Service",
      max_regular_table: "Max Regular Table",
      pdr_capacity: "Private Room Capacity",
      min_spend: "Minimum Spend",
      gratuity_tax: "Tax & Group Tip",
      booking_window: "Reservation Window",
      noise_vibe: "Room Energy & Dress",
      bar_type: "Venue Style",
      peak_window: "Peak Hours",
      entry_policy: "Entry & Cover",
      group_entry_12: "Entry at 12 Guys",
      group_entry_18: "Entry at 18 Guys",
      outdoor_vs_ac: "AC vs Outdoor",
      dress_or_age: "Age & Dress Code",
    };
    return map[k] || k.replace(/_/g, " ");
  }

  // Leaflet cannot animate inside a hidden (zero-size) container.
  function mapVisible() {
    if (!map || !map.getContainer().offsetWidth) return false;
    const sz = map.getSize();
    return sz.x > 0 && sz.y > 0;
  }

  function moveMap(latlng, zoom) {
    if (!map) return;
    if (mapVisible()) map.flyTo(latlng, zoom, { duration: 0.45 });
    else map.setView(latlng, zoom, { animate: false });
  }

  function flyToPlace(id) {
    const p = BY_ID[id];
    if (!p || !map) return;
    if (!isDesktop()) openMobileMap(true);
    clearTimeout(flyToPlace._t);
    flyToPlace._t = setTimeout(() => {
      if (!map.getContainer().offsetWidth) return;
      map.invalidateSize();
      moveMap([p.lat, p.lon], p.cluster.includes("Outside") ? 12 : 15);
      markerById[id]?.openPopup();
    }, 80);
  }

  function recenterOnBase() {
    const b = BY_ID[state.baseId];
    if (b) moveMap([b.lat, b.lon], 14);
  }

  function openMobileMap(open) {
    if (!open && map) map.stop();
    state.mapOpen = open;
    document.getElementById("mapPane").classList.toggle("open", open);
    document.body.classList.toggle("map-open", open);
    renderDock();
    if (open && map) {
      map.invalidateSize();
      const b = BY_ID[state.baseId];
      if (b) map.setView([b.lat, b.lon], 14, { animate: false });
    }
  }

  const isDesktop = () => window.matchMedia("(min-width: 1024px)").matches;

  function shortName(p) {
    return p.name.replace(/\s*\(.*\)\s*$/, "");
  }

  function fitShort(place, hc = state.hc) {
    const s = getFit(place, hc).status;
    return s === "works" ? `Fits ${hc}` : s === "breaks" ? `Breaks at ${hc}` : "Conditional";
  }

  function metaDistance(place) {
    const r = getRoute(place);
    if (!r) return "";
    return r.mode === "ride" || (r.mode !== "walk" && r.mode !== "walk_or_ride") ? `${r.ride_min}m Uber` : `${r.walk_min}m walk`;
  }

  function trayCount() {
    return Object.values(state.tray).filter(Boolean).length;
  }

  function activeFilterCount() {
    const stay = state.tab === "stay";
    return [
      state.fltFits,
      state.fltShort,
      state.fltWalk && !stay,
      state.fltCommon && stay,
      state.cluster !== "all",
      state.q.trim() !== "",
      state.sort !== "score" && !(state.sort === "dist" && stay),
    ].filter(Boolean).length;
  }

  // ---- CHROME ----
  function renderDock() {
    const item = (attr, icon, label, on, extra = "") =>
      `<button type="button" class="dock-btn ${on ? "active" : ""}" ${attr} ${on ? 'aria-current="page"' : ""}>
        <span class="dock-ic">${svgIcon(icon, 21)}${extra}</span><span class="dock-lbl">${label}</span></button>`;
    const n = trayCount();
    document.getElementById("dock").innerHTML =
      TABS.map((t) => item(`data-tab="${t.id}"`, t.icon, t.label, !state.mapOpen && state.tab === t.id)).join("") +
      item('data-map-toggle aria-pressed="' + state.mapOpen + '"', "map", "Map", state.mapOpen) +
      item("data-open-tray", "tray", "Tray", false, n ? `<span class="badge num">${n}</span>` : "");
  }

  function renderChrome(places) {
    const base = BY_ID[state.baseId];
    document.getElementById("ctxName").textContent = base ? shortName(base) : "Choose base";
    document.getElementById("ctxHc").textContent = `· ${state.hc} guys`;
    document.getElementById("btnContext").setAttribute("aria-label", `Trip setup: ${base?.name}, ${state.hc} guys`);
    document.getElementById("tabBar").innerHTML = TABS.map((t) =>
      `<button type="button" class="tab-btn ${state.tab === t.id ? "active" : ""}" data-tab="${t.id}" ${state.tab === t.id ? 'aria-current="page"' : ""}>${t.label} <span class="cnt num">${PLACES.filter((p) => p.tab === t.id).length}</span></button>`
    ).join("");

    const n = activeFilterCount();
    const badge = document.getElementById("filterBadge");
    badge.hidden = !n;
    badge.textContent = String(n);
    document.getElementById("btnFilter").setAttribute("aria-label", n ? `Filter and sort, ${n} active` : "Filter and sort");
    document.getElementById("trayCountTop").textContent = String(trayCount());

    const fits = places.filter((p) => getFit(p).status === "works").length;
    const noun = state.tab === "stay" ? "legal stay" : "spot";
    document.getElementById("listSummary").textContent =
      `${places.length} ${noun}${places.length === 1 ? "" : "s"} · ${fits} fit ${state.hc}`;

    const quick = document.getElementById("quickToggle");
    const stay = state.tab === "stay";
    const on = stay ? state.fltCommon : state.fltWalk;
    quick.textContent = stay ? "Private lounge" : "Walkable";
    quick.classList.toggle("active", on);
    quick.setAttribute("aria-pressed", on);
    document.getElementById("btnCompare").hidden = !stay;
    const outCnt = AUDITED_OUT.filter((x) => x.tab === state.tab).length;
    const btnOut = document.getElementById("btnRuledOut");
    btnOut.hidden = !outCnt;
    if (outCnt) btnOut.textContent = `Ruled out (${outCnt})`;
    renderPrefDropdown();
    renderDock();
  }

  function shortRubricLabel(label) {
    return label
      .replace("Common Hangout Space", "Common Space")
      .replace("Location & Walkability", "Location")
      .replace("Headcount Flex (10→18)", "Headcount Flex")
      .replace("Lower Cost / Person", "Lower Cost")
      .replace("Zero Logistics Drama", "Zero Drama")
      .replace("Aug/Sep Heat & Rain Proof", "Heat/Rain Proof")
      .replace("Food Quality & Consensus", "Food Quality")
      .replace("10–18 Group & PDR Fit", "Group Fit")
      .replace("10–18 Door & Space Ease", "Door Ease");
  }

  function renderPrefDropdown() {
    const tabMeta = TABS.find((t) => t.id === state.tab);
    const rubric = RUBRICS[state.tab] || [];
    const wMap = state.weights[state.tab] || {};
    const pcts = normalizedPcts(state.tab);
    const top = [...rubric].sort((a, b) => (wMap[b.key] ?? b.default) - (wMap[a.key] ?? a.default))[0];
    document.getElementById("prefLabel").textContent = `${tabMeta?.label || ""} preferences`;
    document.getElementById("prefSummary").textContent = top ? `Top: ${shortRubricLabel(top.label)} ${pcts[top.key]}%` : "";
    const drop = document.getElementById("prefDrop");
    const body = document.getElementById("prefBody");
    drop.classList.toggle("open", state.prefOpen);
    document.getElementById("prefToggle").setAttribute("aria-expanded", String(state.prefOpen));
    body.hidden = !state.prefOpen;
    if (!state.prefOpen) return;
    body.innerHTML = `
      <div class="pref-grid">
        ${rubric.map((item) => {
          const val = wMap[item.key] ?? item.default;
          return `<label class="pref-item">
            <span class="pref-head"><span>${esc(item.label)}</span><span class="pref-pct num" id="pv_${item.key}">${val}/10 · ${pcts[item.key]}%</span></span>
            <input type="range" min="0" max="10" step="1" value="${val}" data-wkey="${item.key}" />
          </label>`;
        }).join("")}
      </div>
      <div class="pref-foot">
        <span>${state.tab === "stay" ? "Hard gate: 1 separate non-sofa bed/guy · Sliders auto-normalize" : "0–10 importance, auto-normalized"}</span>
        <button type="button" class="pref-reset" id="btnResetWeights">Reset defaults</button>
      </div>`;
    body.querySelectorAll('input[type="range"]').forEach((inp) => {
      inp.addEventListener("input", () => {
        state.weights[state.tab][inp.dataset.wkey] = Number(inp.value);
        saveState();
        const np = normalizedPcts(state.tab);
        for (const it of rubric) {
          const el = document.getElementById(`pv_${it.key}`);
          if (el) el.textContent = `${state.weights[state.tab][it.key] ?? it.default}/10 · ${np[it.key]}%`;
        }
        const nt = [...rubric].sort((a, b) => (state.weights[state.tab][b.key] ?? b.default) - (state.weights[state.tab][a.key] ?? a.default))[0];
        if (nt) document.getElementById("prefSummary").textContent = `Top: ${shortRubricLabel(nt.label)} ${np[nt.key]}%`;
        const vis = getFilteredPlaces();
        renderCards(vis);
        renderMap(vis);
      });
    });
    document.getElementById("btnResetWeights").addEventListener("click", () => {
      state.weights[state.tab] = defaultWeights()[state.tab];
      saveState();
      renderAll();
      showToast(`${tabMeta?.label} preferences reset`);
    });
  }

  // ---- PHOTO REEL (native swipe + hover arrows + dots) ----
  function reelHtml(p, overlays = "", eagerFirst = false) {
    const photos = p.photos || [];
    const idx = Math.min(state.reelIdx[p.id] || 0, Math.max(0, photos.length - 1));
    return `<div class="reel" data-reel-id="${esc(p.id)}">
      <div class="reel-track">
        ${photos.map((src, i) => `<img src="${esc(src)}" alt="${esc(p.name)} photo ${i + 1} of ${photos.length}" ${eagerFirst && i === idx ? "" : 'loading="lazy"'} draggable="false" />`).join("")}
      </div>
      ${overlays}
      ${photos.length > 1 ? `
        <button type="button" class="reel-nav reel-prev" data-reel="-1" aria-label="Previous photo">${svgIcon("chevL", 16)}</button>
        <button type="button" class="reel-nav reel-next" data-reel="1" aria-label="Next photo">${svgIcon("chevR", 16)}</button>
        <div class="dots" aria-hidden="true">${photos.slice(0, 7).map((_, i) => `<i class="${i === idx ? "on" : ""}"></i>`).join("")}</div>
      ` : ""}
    </div>`;
  }

  function syncReel(reel, idx) {
    const id = reel.dataset.reelId;
    state.reelIdx[id] = idx;
    reel.querySelectorAll(".dots i").forEach((d, i) => d.classList.toggle("on", i === idx));
    const count = reel.querySelector("[data-count]");
    if (count) count.textContent = `${idx + 1}/${BY_ID[id].photos.length}`;
    const scope = reel.closest("#dossierBody");
    if (scope) scope.querySelectorAll(".gal-thumb").forEach((b, i) => {
      b.classList.toggle("active", i === idx);
      if (i === idx) b.parentElement.scrollTo({ left: b.offsetLeft - b.parentElement.clientWidth / 2 + 36, behavior: "smooth" });
    });
  }

  function mountReels(root) {
    root.querySelectorAll(".reel").forEach((reel) => {
      const track = reel.querySelector(".reel-track");
      track.scrollLeft = (state.reelIdx[reel.dataset.reelId] || 0) * track.clientWidth;
      track.addEventListener("scroll", () => {
        if (!track.clientWidth) return;
        const idx = Math.round(track.scrollLeft / track.clientWidth);
        if (idx !== (state.reelIdx[reel.dataset.reelId] || 0)) syncReel(reel, idx);
      }, { passive: true });
    });
  }

  function goToPhoto(reel, idx, smooth = true) {
    const track = reel.querySelector(".reel-track");
    track.scrollTo({ left: idx * track.clientWidth, behavior: smooth ? "smooth" : "auto" });
  }

  // ---- CARDS ----
  function triageHtml(p) {
    const tr = state.triage[p.id];
    return `<div class="triage-grp" role="group" aria-label="Shortlist ${esc(p.name)}">
      ${[["in", "In"], ["maybe", "Maybe"], ["out", "Out"]].map(([v, l]) =>
        `<button type="button" class="tbtn ${tr === v ? "on-" + v : ""}" aria-pressed="${tr === v}" data-triage="${v}" data-pid="${esc(p.id)}">${l}</button>`).join("")}
    </div>`;
  }

  function renderCards(places) {
    const grid = document.getElementById("cardGrid");
    if (!places.length) {
      grid.innerHTML = `<div class="empty">No spots match these filters.<button type="button" class="btn" data-reset-filters>Reset filters</button></div>`;
      return;
    }
    grid.innerHTML = places.map((p, i) => {
      const fit = getFit(p);
      const isBase = p.id === state.baseId;
      const stay = p.tab === "stay";
      const price = getPrice(p);
      const meta = [p.cluster, stay ? `${price} (3 nights)` : price, stay ? "" : metaDistance(p)].filter(Boolean).join(" · ");
      const topPro = p.card_pro || p.pros?.[0]?.text || "";
      const topCatch = p.card_catch || p.catches?.[0]?.text || "";
      const n = p.photos?.length || 0;
      const overlays = `
        <span class="fit-pill fit-${fit.status}">${esc(fitShort(p))}</span>
        ${isBase ? `<span class="corner-pill">Home Base</span>` : n ? `<span class="corner-pill num" data-count>${(state.reelIdx[p.id] || 0) + 1}/${n}</span>` : ""}`;
      return `<article class="card ${state.triage[p.id] === "out" ? "triage-out" : ""}" data-id="${esc(p.id)}">
        <div class="card-media" data-open-dossier="${esc(p.id)}">${reelHtml(p, overlays, i < 2)}</div>
        <div class="card-info" data-open-dossier="${esc(p.id)}" role="button" tabindex="0" aria-label="Open dossier for ${esc(p.name)}">
          <div class="card-row1">
            <h3 class="card-title"><span class="card-rank num">#${i + 1}</span>${esc(p.name)}</h3>
            <span class="card-score num" title="Preference score at ${state.hc} guys">${svgIcon("star", 12)} ${computeScore(p)}</span>
          </div>
          <p class="card-meta num">${esc(meta)}</p>
          ${topPro ? `<p class="card-pro"><strong>Pro:</strong> ${esc(topPro)}</p>` : ""}
          ${topCatch ? `<p class="card-catch"><strong>Catch:</strong> ${esc(topCatch)}</p>` : ""}
        </div>
        <div class="card-foot">
          ${triageHtml(p)}
          <div class="card-acts">
            ${stay ? `<button type="button" class="base-toggle ${isBase ? "on" : ""}" aria-pressed="${isBase}" data-set-base="${esc(p.id)}">${isBase ? "Active Base" : "Set Base"}</button>` : ""}
            <button type="button" class="pin-btn" data-locate="${esc(p.id)}" title="Locate on map" aria-label="Locate ${esc(p.name)} on map">${svgIcon("pin", 17)}</button>
          </div>
        </div>
      </article>`;
    }).join("");
    mountReels(grid);
  }

  function renderAll() {
    const visible = getFilteredPlaces();
    renderChrome(visible);
    renderCards(visible);
    renderMap(visible);
  }

  // ---- CONTEXT SHEET ----
  function renderContext() {
    document.getElementById("contextBody").innerHTML = `
      <div class="segmented" role="group" aria-label="Group size">
        ${HEADCOUNTS.map((n) => `<button type="button" class="${state.hc === n ? "active" : ""}" aria-pressed="${state.hc === n}" data-hc="${n}">${n} guys</button>`).join("")}
      </div>
      <div>
        <div class="sec-lbl">Home Base · 1 separate bed/guy gate · distances start here</div>
        <div class="base-list">
          ${PLACES.filter((p) => p.tab === "stay").map((p) => `
            <button type="button" class="base-row ${p.id === state.baseId ? "active" : ""}" aria-pressed="${p.id === state.baseId}" data-pick-base="${esc(p.id)}">
              <span class="base-main">
                <span class="base-name">${esc(shortName(p))}</span>
                <span class="base-hood num">${esc(p.cluster)} · ${esc(getPrice(p))} · 3 nights</span>
                <span class="base-fits">${HEADCOUNTS.map((n) => {
                  const s = getFit(p, n).status;
                  return `<span class="mini fit-${s} ${n === state.hc ? "cur" : ""}">${n} ${s === "works" ? "fits" : s === "breaks" ? "breaks" : "check"}</span>`;
                }).join("")}${p.common_space_info ? `<span class="mini cs-mini-${esc(p.common_space_info.tier)}">${esc(p.common_space_info.mini)}</span>` : ""}</span>
              </span>
              <span class="base-check">${p.id === state.baseId ? svgIcon("check", 18) : ""}</span>
            </button>`).join("")}
        </div>
      </div>`;
  }

  function setBase(id) {
    state.baseId = id;
    saveState();
    renderAll();
    recenterOnBase();
    showToast(`Home Base set to ${shortName(BY_ID[id])}`);
  }

  // ---- FILTER SHEET ----
  function chip(attr, label, on) {
    return `<button type="button" class="chip ${on ? "active" : ""}" aria-pressed="${on}" ${attr}>${esc(label)}</button>`;
  }

  function renderFilterFoot() {
    const n = getFilteredPlaces().length;
    document.getElementById("filterFoot").innerHTML =
      `<button type="button" class="link-btn" data-reset-filters>Reset</button>
       <button type="button" class="btn primary grow" data-close-sheet>Show ${n} spot${n === 1 ? "" : "s"}</button>`;
  }

  function renderFilterChips() {
    const stay = state.tab === "stay";
    const clusters = [...new Set(PLACES.filter((p) => p.tab === state.tab).map((p) => p.cluster))];
    const sorts = [["score", "Rubric Score"], ...(stay ? [] : [["dist", "Closest to Base"]]), ["price", "Lowest $/pp"]];
    const sort = stay && state.sort === "dist" ? "score" : state.sort;
    document.getElementById("filterChips").innerHTML = `
      <div><div class="sec-lbl">Show</div><div class="chips">
        ${chip('data-flt="fltFits"', `Fits ${state.hc}`, state.fltFits)}
        ${stay ? chip('data-flt="fltCommon"', "Private lounge", state.fltCommon) : chip('data-flt="fltWalk"', "Walkable only", state.fltWalk)}
        ${chip('data-flt="fltShort"', "In / Maybe only", state.fltShort)}
      </div></div>
      <div><div class="sec-lbl">Area</div><div class="chips">
        ${chip('data-cluster="all"', "All areas", state.cluster === "all")}
        ${clusters.map((c) => chip(`data-cluster="${esc(c)}"`, c, state.cluster === c)).join("")}
      </div></div>
      <div><div class="sec-lbl">Sort</div><div class="chips">
        ${sorts.map(([v, l]) => chip(`data-sort="${v}"`, l, sort === v)).join("")}
      </div></div>`;
    renderFilterFoot();
  }

  function renderFilter() {
    document.getElementById("filterSub").textContent = `${TABS.find((t) => t.id === state.tab).label} list`;
    document.getElementById("filterBody").innerHTML = `
      <label class="search">${svgIcon("search", 17)}<input id="searchInput" type="search" enterkeyhint="search" placeholder="Search spots" aria-label="Search spots" value="${esc(state.q)}" /></label>
      <div id="filterChips" class="stack"></div>`;
    document.getElementById("searchInput").addEventListener("input", (e) => {
      state.q = e.target.value;
      renderAll();
      renderFilterFoot();
    });
    renderFilterChips();
  }

  function resetFilters() {
    Object.assign(state, { fltFits: false, fltWalk: false, fltCommon: false, fltShort: false, cluster: "all", sort: "score", q: "" });
    renderAll();
    if (state.activeSheet === "filter") renderFilter();
  }

  // ---- TRIP INTEL, AUDITED OUT & SHARE SHEET ----
  function renderMore(focusTab = null) {
    document.getElementById("moreSub").textContent = "Audited & ruled-out log, prior-page map & Aug/Sep intel";
    const sortedOut = [...AUDITED_OUT].sort((a, b) => {
      if (focusTab) {
        const am = a.tab === focusTab ? 0 : 1;
        const bm = b.tab === focusTab ? 0 : 1;
        if (am !== bm) return am - bm;
      }
      return 0;
    });
    const jumpChips = (ids) => (ids || []).filter((id) => BY_ID[id]).map((id) =>
      `<button type="button" class="chip quick" data-open-dossier="${esc(id)}">${esc(shortName(BY_ID[id]))}</button>`
    ).join("");
    document.getElementById("moreBody").innerHTML = `
      <div class="share-card">
        <h3>Copy Shareable Board Link</h3>
        <p>Encodes your Home Base, group size, In / Maybe / Out picks, Weekend Tray, and preferences in the URL hash.</p>
        <button type="button" class="btn primary" data-share>Copy Shareable Board Link</button>
      </div>
      ${PRIOR_MAP.length ? `<div class="stack tight" id="lineageSec">
        <div class="sec-lbl">Earlier Vibe Selector (Base A / B / C) → NOLA Scout</div>
        ${PRIOR_MAP.map((m) => `
          <div class="intel-card">
            <div class="intel-top"><h3>Base ${esc(m.letter)}: ${esc(m.prior_name)}</h3><span class="intel-tag">Mapped</span></div>
            <p>${esc(m.summary)}</p>
            ${m.active_ids?.length ? `<div class="chips">${jumpChips(m.active_ids)}</div>` : ""}
          </div>
        `).join("")}
      </div>` : ""}
      ${sortedOut.length ? `<div class="stack tight" id="auditedOutSec">
        <div class="sec-lbl">Audited &amp; Ruled Out (${sortedOut.length} tracked · never silently dropped)</div>
        ${sortedOut.map((item) => `
          <div class="intel-card out-card ${focusTab && item.tab === focusTab ? "focus-tab" : ""}">
            <div class="intel-top"><h3>${esc(item.name)}</h3><span class="intel-tag out-tag">${esc(item.status)}</span></div>
            ${item.prior_ref ? `<div class="out-ref">${esc(item.prior_ref)}</div>` : ""}
            <p>${esc(item.reason)}</p>
            <div class="out-foot">
              ${item.source_url ? `<a class="src-tag" style="margin-left:0" href="${esc(item.source_url)}" target="_blank" rel="noopener noreferrer">${esc(item.source_label || "Source")} ${svgIcon("ext", 11)}</a>` : ""}
              ${item.replacement_ids?.length ? `<div class="chips"><span class="out-instead">Use instead:</span>${jumpChips(item.replacement_ids)}</div>` : ""}
            </div>
          </div>
        `).join("")}
      </div>` : ""}
      <div class="stack tight">
        <div class="sec-lbl">Aug / Sep 2027 NOLA Trip Basics</div>
        ${TRIP_BASICS.map((item) => `
          <div class="intel-card">
            <div class="intel-top"><h3>${esc(item.title)}</h3><span class="intel-tag">${esc(item.tag)}</span></div>
            <p>${esc(item.body)}</p>
            ${item.url ? `<a class="src-tag" style="align-self:flex-start;margin-left:0" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(item.url_label)} ${svgIcon("ext", 11)}</a>` : ""}
          </div>
        `).join("")}
      </div>`;
  }

  // ---- SIDE-BY-SIDE STAY COMPARE SHEET ----
  function defaultCompareIds() {
    const stays = PLACES.filter((p) => p.tab === "stay").sort((a, b) => computeScore(b) - computeScore(a));
    const short = stays.filter((p) => state.triage[p.id] === "in" || state.triage[p.id] === "maybe");
    const pick = short.length >= 2 ? short.slice(0, 3) : stays.slice(0, 3);
    return pick.map((p) => p.id);
  }

  function renderCompare() {
    const stays = PLACES.filter((p) => p.tab === "stay").sort((a, b) => computeScore(b) - computeScore(a));
    if (!state.compareIds.length) state.compareIds = defaultCompareIds();
    state.compareIds = state.compareIds.filter((id) => BY_ID[id]);
    const cols = state.compareIds.map((id) => BY_ID[id]);
    const row = (label, fn) => `<tr><th>${esc(label)}</th>${cols.map((p) => `<td>${fn(p)}</td>`).join("")}</tr>`;
    document.getElementById("compareBody").innerHTML = `
      <div>
        <div class="sec-lbl">Pick 2–4 stays to compare</div>
        <div class="chips">
          ${stays.map((s) => chip(`data-cmp-toggle="${esc(s.id)}"`, shortName(s), state.compareIds.includes(s.id))).join("")}
        </div>
      </div>
      ${cols.length ? `<div class="cmp-wrap"><table class="cmp-table">
        <thead><tr><th>Factor</th>${cols.map((p) => `<th>${esc(shortName(p))}<div style="font-size:11.5px;font-weight:500;color:var(--mut)">★ ${computeScore(p)} · ${esc(p.cluster)}</div></th>`).join("")}</tr></thead>
        <tbody>
          ${row("Common Space", (p) => esc(p.facts?.common_space || "—"))}
          ${row("10–12 Guys", (p) => `<span class="mini fit-${getFit(p, 12).status}">${esc(getFit(p, 12).label)}</span><div style="margin-top:4px">${esc(p.facts?.layout_12 || "")}</div>`)}
          ${row("15–18 Guys", (p) => `<span class="mini fit-${getFit(p, 18).status}">${esc(getFit(p, 18).label)}</span><div style="margin-top:4px">${esc(p.facts?.layout_18 || "")}</div>`)}
          ${row("3-Night $/pp", (p) => `<span class="num">10p: $${p.price_pp["10"]}<br/>12p: $${p.price_pp["12"]}<br/>15p: $${p.price_pp["15"]}<br/>18p: $${p.price_pp["18"]}</span>`)}
          ${row("Legality", (p) => esc(p.facts?.str_legality || "—"))}
          ${row("Sunday Bags", (p) => esc(p.facts?.sunday_bag_hold || "—"))}
          ${row("Cancel / Block", (p) => esc(p.facts?.cancellation_terms || "—"))}
          ${row("Key Catch", (p) => `<span style="color:var(--catch)">${esc(p.card_catch || p.catches?.[0]?.text || "")}</span>`)}
        </tbody>
      </table></div>` : `<p style="color:var(--mut)">Select at least one stay above.</p>`}`;
  }

  // ---- SCHEDULE-AWARE WEEKEND TRAY SHEET ----
  function resolveCoords(p) {
    if (p.id === "in-suite-boil-chef") {
      const b = BY_ID[state.baseId];
      if (b) return { lat: b.lat, lon: b.lon };
    }
    return { lat: p.lat, lon: p.lon };
  }

  function legEstimate(a, b) {
    if (!a || !b || a.id === b.id) return null;
    const ca = resolveCoords(a);
    const cb = resolveCoords(b);
    const R = 3958.8;
    const dLat = ((cb.lat - ca.lat) * Math.PI) / 180;
    const dLon = ((cb.lon - ca.lon) * Math.PI) / 180;
    const la1 = (ca.lat * Math.PI) / 180;
    const la2 = (cb.lat * Math.PI) / 180;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
    const mi = 2 * R * Math.asin(Math.sqrt(h)) * 1.25;
    if (mi <= 0.05) return "Same block / at your suite (~0m)";
    if (mi <= 0.65) return `~${Math.max(2, Math.round((mi / 3) * 60))}m walk between stops`;
    return `~${Math.max(5, Math.round(mi * 2.7) + 4)}m Uber between stops`;
  }

  function trayIssues(hc) {
    const out = [];
    const base = BY_ID[state.baseId];
    if (base && getFit(base, hc).status !== "works") out.push(`${shortName(base)}: ${getFit(base, hc).label}`);
    for (const sl of TRAY_SLOTS) {
      const p = BY_ID[state.tray[sl.id]];
      if (p && getFit(p, hc, sl.id).status !== "works") out.push(`${sl.label.split(" (")[0]}, ${p.name}: ${getFit(p, hc, sl.id).label}`);
    }
    const friDay = BY_ID[state.tray.fri_day];
    const thuNight = BY_ID[state.tray.thu_night];
    if (friDay?.sober_morning && thuNight?.tab === "night") {
      out.push(`Schedule conflict: ${friDay.name} requires a sober/early Friday morning after ${thuNight.name}.`);
    }
    const satDay = BY_ID[state.tray.sat_day];
    const friNight = BY_ID[state.tray.fri_night];
    if (satDay?.sober_morning && friNight?.tab === "night") {
      out.push(`Schedule conflict: ${satDay.name} requires a sober/early Saturday morning after ${friNight.name}.`);
    }
    for (const sl of TRAY_SLOTS) {
      if (state.tray[sl.id] === "in-suite-boil-chef" && base?.common_space_info?.tier !== "private_all") {
        out.push(`In-suite boil needs a Private Lounge stay (Hotel Perle or The Revelry), not ${shortName(base)}.`);
      }
    }
    return out;
  }

  function renderTray() {
    const base = BY_ID[state.baseId];
    const baseCost = base ? base.price_pp[String(state.hc)] || 0 : 0;
    let slotCost = 0;
    let maxRide = 0;
    let filled = 0;
    let lastDay = "";
    let prevPlace = null;

    const slotRows = TRAY_SLOTS.map((sl) => {
      const dayHdr = sl.day !== lastDay ? `<div class="tray-day-lbl">${esc(sl.day)}</div>` : "";
      if (sl.day !== lastDay) prevPlace = null;
      lastDay = sl.day;

      const p = BY_ID[state.tray[sl.id]];
      let legHtml = "";
      if (p) {
        filled++;
        slotCost += getPriceNum(p, state.hc, sl.id) || 0;
        const rt = getRoute(p);
        if (rt && rt.ride_min > maxRide) maxRide = rt.ride_min;
        if (prevPlace) {
          const leg = legEstimate(prevPlace, p);
          if (leg) legHtml = `<div class="tray-leg">From ${esc(shortName(prevPlace))}: ${esc(leg)}</div>`;
        }
        prevPlace = p;
      }
      const cands = PLACES.filter((x) =>
        x.tab !== "stay" &&
        state.triage[x.id] !== "out" &&
        (!x.valid_slots || x.valid_slots.includes(sl.id)) &&
        getFit(x, state.hc, sl.id).status !== "breaks"
      );
      const fitSl = p ? getFit(p, state.hc, sl.id) : null;
      return `${dayHdr}${legHtml}<div class="tray-slot">
        <div class="tray-slot-head"><span>${esc(sl.label)}</span>${p ? `<span class="num">${esc(getPrice(p, state.hc, sl.id))}</span>` : ""}</div>
        ${p ? `
          <div class="tray-pick">
            <button type="button" class="tray-name" data-open-dossier="${esc(p.id)}">
              <strong>${esc(p.name)}</strong>
              <span class="num">${esc(formatDistBadge(p).text)} · <span class="txt-${fitSl.status}">${esc(fitSl.label)}</span></span>
            </button>
            <button type="button" class="btn" data-clear-slot="${sl.id}">Remove</button>
          </div>` : `
          <select class="field" data-pick-slot="${sl.id}" aria-label="Choose a venue for ${esc(sl.label)}">
            <option value="">Choose an open spot (${cands.length} valid)...</option>
            ${cands.map((c) => {
              const tr = state.triage[c.id];
              const prefix = tr === "in" ? "[IN] " : tr === "maybe" ? "[MAYBE] " : "";
              return `<option value="${esc(c.id)}">${prefix}${esc(c.name)} (${esc(c.tab.toUpperCase())} · ${esc(getPrice(c, state.hc, sl.id))})</option>`;
            }).join("")}
          </select>`}
      </div>`;
    }).join("");

    const warnings = trayIssues(state.hc);
    document.getElementById("trayBody").innerHTML = `
      <div class="tray-totals">
        <div><div class="tray-stat-k">${filled ? "Est. Planned / Person" : "Lodging Baseline / Person"}</div><div class="tray-stat-v num">$${(baseCost + slotCost).toLocaleString()}</div></div>
        <div><div class="tray-stat-k">Longest Base Transfer</div><div class="tray-stat-v num">${!filled ? "—" : maxRide ? `~${maxRide} min` : "Walkable"}</div></div>
        <div class="tray-basis">${filled} of 8 slots filled · ${esc(base?.name || "")} ($${baseCost}/pp) + planned slots ($${slotCost}/pp) at ${state.hc} guys. Excludes flights &amp; extra Ubers.</div>
      </div>
      <div class="hc-check">
        ${HEADCOUNTS.map((n) => {
          const k = trayIssues(n).length;
          return `<span class="fit-${k ? (n === state.hc ? "breaks" : "conditional") : "works"} num ${n === state.hc ? "cur" : ""}">${n}p: ${!filled && !k ? "base fits" : k ? `${k} to check` : "all fit"}</span>`;
        }).join("")}
      </div>
      ${warnings.length
        ? `<div class="note-row catch"><strong>Check at ${state.hc} guys</strong>${warnings.map((w) => `<div>• ${esc(w)}</div>`).join("")}</div>`
        : filled
          ? `<div class="note-row pro">All ${filled} planned slots and your Home Base fit cleanly at <strong>${state.hc} guys</strong>.</div>`
          : `<div class="note-row pro">0 of 8 slots planned yet — pick slots below (each dropdown only shows spots open for that day/time).</div>`}
      ${slotRows}
      <div class="row-btns">
        <button type="button" class="btn primary grow" data-share>Copy Shareable Board Link</button>
        <button type="button" class="btn" data-clear-tray>Clear</button>
      </div>`;
  }

  // ---- DOSSIER ----
  function renderDossierFoot() {
    const p = BY_ID[state.activeDossierId];
    if (!p) return;
    const slot = Object.entries(state.tray).find(([, pid]) => pid === p.id)?.[0] || "";
    const isBase = p.id === state.baseId;
    const validSlots = p.valid_slots ? TRAY_SLOTS.filter((sl) => p.valid_slots.includes(sl.id)) : TRAY_SLOTS;
    document.getElementById("dossierFoot").innerHTML = `
      ${triageHtml(p)}
      ${p.tab === "stay"
        ? `<button type="button" class="btn grow ${isBase ? "soft" : "primary"}" data-set-base="${esc(p.id)}">${isBase ? "Active Home Base" : "Set as Home Base"}</button>`
        : `<select class="field grow ${slot ? "assigned" : ""}" data-assign="${esc(p.id)}" aria-label="Weekend Tray slot">
            <option value="">Add to Tray</option>
            ${validSlots.map((sl) => {
              const cur = state.tray[sl.id];
              const occ = cur && cur !== p.id ? ` (replaces ${shortName(BY_ID[cur])})` : "";
              return `<option value="${sl.id}" ${slot === sl.id ? "selected" : ""}>${esc(sl.label)}${esc(occ)}</option>`;
            }).join("")}
          </select>`}`;
  }

  function assignSlot(pid, slotId) {
    for (const [k, v] of Object.entries(state.tray)) if (v === pid) delete state.tray[k];
    if (slotId) {
      state.tray[slotId] = pid;
      state.triage[pid] = "in";
      showToast(`Assigned to ${TRAY_SLOTS.find((s) => s.id === slotId)?.label}`);
    }
    saveState();
    renderAll();
    renderDossierFoot();
  }

  function sourceTag(n) {
    return `<a class="src-tag" href="${esc(n.source_url)}" target="_blank" rel="noopener noreferrer">${esc(n.source_label)} ${svgIcon("ext", 11)}</a>`;
  }

  function renderDossier() {
    const p = BY_ID[state.activeDossierId];
    if (!p) return;
    document.getElementById("dossierTitle").textContent = p.name;
    document.getElementById("dossierSub").textContent = `${p.neighborhood.replace(/\s*\([^)]*\d[^)]*\)/, "")} · Verified ${p.verified_date}`;
    const photos = p.photos || [];
    const idx = Math.min(state.reelIdx[p.id] || 0, Math.max(0, photos.length - 1));
    const r = getRoute(p);
    const base = BY_ID[state.baseId];
    const fact = (k, v) => `<div class="fact-box"><div class="fact-k">${esc(k)}</div><div class="fact-v">${esc(v)}</div></div>`;
    const body = document.getElementById("dossierBody");
    body.innerHTML = `
      ${photos.length ? `
        <div class="gallery">
          ${reelHtml(p, `<span class="corner-pill num" data-count>${idx + 1}/${photos.length}</span>`, true)}
          ${photos.length > 1 ? `<div class="gal-thumbs">${photos.map((src, i) =>
            `<button type="button" class="gal-thumb ${i === idx ? "active" : ""}" data-gal-idx="${i}" aria-label="Show photo ${i + 1}"><img src="${esc(src)}" alt="" loading="lazy" /></button>`).join("")}</div>` : ""}
        </div>` : ""}

      <section>
        <div class="sec-lbl">10 / 12 / 15 / 18 guys · ${esc(p.price_pp.basis)}</div>
        <div class="hc-matrix">
          ${HEADCOUNTS.map((n) => {
            const f = getFit(p, n);
            return `<div class="hc-cell ${state.hc === n ? "active-hc" : ""}">
              <div class="hc-cell-top"><span>${n} guys</span><span class="num">${esc(getPrice(p, n))}</span></div>
              <span class="hc-cell-status fit-${f.status}">${esc(f.label)}</span>
              <div class="hc-cell-desc">${esc(f.detail)}</div>
            </div>`;
          }).join("")}
        </div>
      </section>

      ${r ? `<section>
        <div class="sec-lbl">Transit from ${esc(base?.name || "Home Base")}</div>
        <p class="transit num">${r.walk_min} min walk (${r.walk_mi} mi) · ~${r.ride_min} min Uber XL${r.late_note ? ` · ${esc(r.late_note)}` : ""}</p>
      </section>` : ""}

      <section>
        <div class="sec-lbl">Pros · ${esc(p.social_pulse?.consensus || "Verified")}</div>
        <p class="lede">${esc(p.social_pulse?.summary || "")}</p>
        <div class="notes-list">${(p.pros || []).map((pr) => `<div class="note-row pro">${esc(pr.text)} ${sourceTag(pr)}</div>`).join("")}</div>
        ${p.also_works?.length ? `<div class="chips also">${p.also_works.map((a) => `<span class="also-chip">Also works: ${esc(a)}</span>`).join("")}</div>` : ""}
      </section>

      <section>
        <div class="sec-lbl">Catches &amp; tradeoffs</div>
        <div class="notes-list">${(p.catches || []).map((c) => `<div class="note-row catch">${esc(c.text)} ${sourceTag(c)}</div>`).join("")}</div>
      </section>

      <section>
        <div class="sec-lbl">Verified facts</div>
        <div class="facts-grid">
          ${fact("Hours", p.hours)}${fact("Address", p.address)}${fact("Next Concrete Step", p.next_step)}
          ${Object.entries(p.facts || {}).map(([k, v]) => fact(formatFactLabel(k), v)).join("")}
        </div>
      </section>

      <section>
        <div class="sec-lbl">Score breakdown · ${computeScore(p)} / 100</div>
        <div class="score-rows">
          ${(RUBRICS[p.tab] || []).map((item) => {
            const val = p.scores?.[item.key] ?? 0;
            return `<div class="score-row"><span>${esc(item.label)}</span><div class="score-track"><div class="score-fill" style="width:${val}%"></div></div><strong class="num">${val}</strong></div>`;
          }).join("")}
        </div>
      </section>

      <section>
        <div class="sec-lbl">Research sources</div>
        <div class="chips">${(p.sources || []).map((s) => `<a class="source-pill" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.label)} ${svgIcon("ext", 12)}</a>`).join("")}</div>
      </section>`;
    renderDossierFoot();
  }

  function openDossier(id) {
    if (!BY_ID[id]) return;
    state.activeDossierId = id;
    renderDossier();
    openSheet("dossier");
    document.getElementById("dossierBody").scrollTop = 0;
    mountReels(document.getElementById("dossierBody"));
  }

  // ---- SHEETS & LIGHTBOX ----
  let returnFocus = null;
  function openSheet(which) {
    if (!state.activeSheet) returnFocus = document.activeElement;
    closeSheets(false);
    state.activeSheet = which;
    document.getElementById("backdrop").classList.add("open");
    document.documentElement.classList.add("locked");
    const el = document.getElementById(`${which}Sheet`);
    el.classList.add("open");
    el.querySelector(".sheet-close").focus({ preventScroll: true });
  }

  function closeSheets(final = true) {
    document.getElementById("backdrop").classList.remove("open");
    document.querySelectorAll(".sheet").forEach((s) => { s.classList.remove("open"); s.style.transform = ""; });
    if (!final) return;
    document.documentElement.classList.remove("locked");
    state.activeSheet = null;
    returnFocus?.focus?.({ preventScroll: true });
  }

  function showLightboxPhoto() {
    const img = document.getElementById("lbImg");
    img.classList.remove("zoomed");
    img.src = state.lbPhotos[state.lbIdx];
    document.getElementById("lbCount").textContent = `${state.lbIdx + 1} / ${state.lbPhotos.length}`;
  }

  function openLightbox(photos, idx, title) {
    state.lbPhotos = photos;
    state.lbIdx = idx;
    document.getElementById("lbImg").alt = title;
    showLightboxPhoto();
    document.getElementById("lightbox").classList.add("open");
  }

  function stepLightbox(dir) {
    if (!state.lbPhotos.length) return;
    state.lbIdx = (state.lbIdx + dir + state.lbPhotos.length) % state.lbPhotos.length;
    showLightboxPhoto();
  }

  function closeLightbox() {
    document.getElementById("lightbox").classList.remove("open");
  }

  async function copyShareLink() {
    const url = encodeShareUrl();
    history.replaceState(null, "", url);
    try {
      await navigator.clipboard.writeText(url);
      showToast("Shareable board link copied to clipboard");
    } catch (_) {
      showToast("URL updated in address bar. Copy it to share.");
    }
  }

  // ---- EVENT WIRING ----
  function setTab(tab) {
    const changed = state.tab !== tab;
    state.tab = tab;
    if (changed) state.cluster = "all";
    if (tab === "stay") state.fltWalk = false;
    saveState();
    if (state.mapOpen) openMobileMap(false);
    renderAll();
    if (changed) window.scrollTo({ top: 0, behavior: "instant" });
  }

  function toggleTriage(pid, val) {
    if (state.triage[pid] === val) delete state.triage[pid];
    else state.triage[pid] = val;
    saveState();
    const tr = state.triage[pid];
    // Update in place so the list never jumps; re-filter only when the filter depends on triage.
    if (state.fltShort) {
      const y = window.scrollY;
      renderAll();
      window.scrollTo({ top: y, behavior: "instant" });
    } else {
      document.querySelectorAll(`[data-triage][data-pid="${pid}"]`).forEach((b) => {
        const on = b.dataset.triage === tr;
        b.className = `tbtn ${on ? "on-" + tr : ""}`;
        b.setAttribute("aria-pressed", on);
      });
      document.querySelector(`.card[data-id="${pid}"]`)?.classList.toggle("triage-out", tr === "out");
      renderMap(getFilteredPlaces());
    }
  }

  function handleClick(e) {
    const t = (sel) => e.target.closest(sel);
    let el;
    if ((el = t("[data-reel]"))) {
      e.stopPropagation();
      const reel = el.closest(".reel");
      const n = BY_ID[reel.dataset.reelId].photos.length;
      goToPhoto(reel, ((state.reelIdx[reel.dataset.reelId] || 0) + Number(el.dataset.reel) + n) % n);
    } else if ((el = t("[data-triage]"))) toggleTriage(el.dataset.pid, el.dataset.triage);
    else if ((el = t("[data-set-base]"))) {
      const y = window.scrollY;
      setBase(el.dataset.setBase);
      window.scrollTo({ top: y, behavior: "instant" });
      if (state.activeSheet === "dossier") renderDossierFoot();
    } else if ((el = t("[data-locate]"))) flyToPlace(el.dataset.locate);
    else if ((el = t("[data-gal-idx]"))) goToPhoto(el.closest(".gallery").querySelector(".reel"), Number(el.dataset.galIdx));
    else if ((el = t("#dossierBody .reel"))) {
      const p = BY_ID[el.dataset.reelId];
      openLightbox(p.photos, state.reelIdx[p.id] || 0, p.name);
    } else if ((el = t("[data-scroll-card]"))) {
      const pid = el.dataset.scrollCard;
      const target = BY_ID[pid];
      if (!target) return;
      if (state.tab !== target.tab) { state.tab = target.tab; state.cluster = "all"; renderAll(); }
      if (state.mapOpen) openMobileMap(false);
      setTimeout(() => {
        const card = document.querySelector(`.card[data-id="${pid}"]`);
        if (card) {
          card.scrollIntoView({ behavior: "smooth", block: "center" });
          card.classList.add("flash");
          setTimeout(() => card.classList.remove("flash"), 1400);
        }
      }, 60);
    } else if (t("#prefToggle")) {
      state.prefOpen = !state.prefOpen;
      renderPrefDropdown();
    } else if (t("#btnCompare")) {
      renderCompare();
      openSheet("compare");
    } else if ((el = t("[data-cmp-toggle]"))) {
      const id = el.dataset.cmpToggle;
      if (state.compareIds.includes(id)) state.compareIds = state.compareIds.filter((x) => x !== id);
      else if (state.compareIds.length < 4) state.compareIds.push(id);
      else showToast("Compare up to 4 stays at once");
      renderCompare();
    } else if ((el = t("[data-open-dossier]"))) openDossier(el.dataset.openDossier);
    else if ((el = t("[data-tab]"))) setTab(el.dataset.tab);
    else if (t("[data-map-toggle]")) openMobileMap(!state.mapOpen);
    else if (t("#btnTray, [data-open-tray]")) { renderTray(); openSheet("tray"); }
    else if (t("#btnContext")) { renderContext(); openSheet("context"); }
    else if (t("#btnFilter")) { renderFilter(); openSheet("filter"); }
    else if (t("#btnRuledOut")) {
      renderMore(state.tab);
      openSheet("more");
      setTimeout(() => document.getElementById("auditedOutSec")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    } else if (t("#btnMore")) { renderMore(); openSheet("more"); }
    else if ((el = t("[data-hc]"))) {
      state.hc = Number(el.dataset.hc);
      saveState();
      renderAll();
      renderContext();
      showToast(`Recalculated for ${state.hc} guys`);
    } else if ((el = t("[data-pick-base]"))) {
      setBase(el.dataset.pickBase);
      closeSheets();
    } else if (t("#quickToggle")) {
      const key = state.tab === "stay" ? "fltCommon" : "fltWalk";
      state[key] = !state[key];
      renderAll();
    } else if ((el = t("[data-flt]"))) {
      state[el.dataset.flt] = !state[el.dataset.flt];
      renderAll();
      renderFilterChips();
    } else if ((el = t("[data-filter-cluster]"))) {
      const target = el.dataset.filterCluster;
      state.cluster = state.cluster === target ? "all" : target;
      if (map) map.closePopup();
      if (!isDesktop() && state.mapOpen) openMobileMap(false);
      renderAll();
      showToast(state.cluster === "all" ? "Showing all areas" : `Filtered to ${state.cluster}`);
    } else if ((el = t("[data-cluster]"))) {
      state.cluster = el.dataset.cluster;
      renderAll();
      renderFilterChips();
    } else if ((el = t("[data-sort]"))) {
      state.sort = el.dataset.sort;
      renderAll();
      renderFilterChips();
    } else if (t("[data-reset-filters]")) resetFilters();
    else if ((el = t("[data-clear-slot]"))) {
      delete state.tray[el.dataset.clearSlot];
      saveState();
      renderTray();
      renderAll();
    } else if (t("[data-clear-tray]")) {
      state.tray = {};
      saveState();
      renderTray();
      renderAll();
      showToast("Weekend Tray cleared");
    } else if (t("[data-share]")) copyShareLink();
    else if (t("[data-close-sheet]") || e.target.id === "backdrop") closeSheets();
  }

  function swipe(el, onEnd, onMove) {
    let x = 0, y = 0, on = false;
    el.addEventListener("touchstart", (e) => {
      on = e.touches.length === 1;
      if (on) ({ clientX: x, clientY: y } = e.touches[0]);
    }, { passive: true });
    el.addEventListener("touchmove", (e) => {
      if (on && onMove) onMove(e.touches[0].clientY - y);
    }, { passive: true });
    el.addEventListener("touchend", (e) => {
      if (on) onEnd(e.changedTouches[0].clientX - x, e.changedTouches[0].clientY - y);
      on = false;
    }, { passive: true });
  }

  function wireEvents() {
    document.body.addEventListener("click", handleClick);

    document.body.addEventListener("change", (e) => {
      const pick = e.target.closest("[data-pick-slot]");
      if (pick && pick.value) {
        state.tray[pick.dataset.pickSlot] = pick.value;
        state.triage[pick.value] = "in";
        saveState();
        renderTray();
        renderAll();
      }
      const assign = e.target.closest("[data-assign]");
      if (assign) assignSlot(assign.dataset.assign, assign.value);
    });

    document.getElementById("chkZones").addEventListener("change", (e) => {
      state.showZones = e.target.checked;
      renderMapOverlays();
    });
    document.getElementById("chkAllPins").addEventListener("change", (e) => {
      state.showAllPins = e.target.checked;
      renderMap(getFilteredPlaces());
    });
    document.getElementById("btnRecenter").addEventListener("click", recenterOnBase);

    // Drag the grab handle or header down to dismiss a bottom sheet.
    document.querySelectorAll(".sheet").forEach((sheet) => {
      sheet.querySelectorAll(".sheet-grab, .sheet-head").forEach((h) => swipe(h,
        (_, dy) => { sheet.style.transform = ""; if (!isDesktop() && dy > 90) closeSheets(); },
        (dy) => { if (!isDesktop() && dy > 0) sheet.style.transform = `translateY(${dy}px)`; }));
    });

    document.getElementById("lbPrev").addEventListener("click", () => stepLightbox(-1));
    document.getElementById("lbNext").addEventListener("click", () => stepLightbox(1));
    document.getElementById("lbClose").addEventListener("click", closeLightbox);
    document.getElementById("lbImg").addEventListener("click", (e) => {
      const stage = document.getElementById("lbStage");
      e.target.classList.toggle("zoomed");
      stage.scrollLeft = (stage.scrollWidth - stage.clientWidth) / 2;
      stage.scrollTop = (stage.scrollHeight - stage.clientHeight) / 2;
    });
    document.getElementById("lbStage").addEventListener("click", (e) => {
      if (e.target.id === "lbStage") closeLightbox();
    });
    swipe(document.getElementById("lbStage"), (dx) => {
      if (Math.abs(dx) > 50 && !document.getElementById("lbImg").classList.contains("zoomed")) stepLightbox(dx < 0 ? 1 : -1);
    });

    document.addEventListener("keydown", (e) => {
      const lb = document.getElementById("lightbox").classList.contains("open");
      if (e.key === "Escape") {
        if (lb) closeLightbox();
        else if (state.activeSheet) closeSheets();
        else if (state.mapOpen) openMobileMap(false);
      } else if (lb && e.key === "ArrowLeft") stepLightbox(-1);
      else if (lb && e.key === "ArrowRight") stepLightbox(1);
      else if ((e.key === "Enter" || e.key === " ") && e.target.classList?.contains("card-info")) {
        e.preventDefault();
        openDossier(e.target.dataset.openDossier);
      }
    });

    window.addEventListener("resize", () => {
      if (isDesktop() && state.mapOpen) openMobileMap(false);
      document.querySelectorAll(".reel").forEach((r) => goToPhoto(r, state.reelIdx[r.dataset.reelId] || 0, false));
      if (map && map.getContainer().offsetWidth) map.invalidateSize();
    });
  }

  loadState();
  initMap();
  wireEvents();
  renderAll();
  recenterOnBase();
})();
