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

  const TABS = [
    { id: "stay", label: "Stay", icon: "home" },
    { id: "day", label: "Day", icon: "sun" },
    { id: "eat", label: "Eat", icon: "utensils" },
    { id: "night", label: "Night", icon: "music" },
  ];

  const TRAY_SLOTS = [
    { id: "thu_night", label: "Thu Night (Arrival Dinner / Drinks)" },
    { id: "fri_day", label: "Fri Day (Activity / Lunch)" },
    { id: "fri_dinner", label: "Fri Dinner" },
    { id: "fri_night", label: "Fri Night" },
    { id: "sat_day", label: "Sat Day (Main Activity)" },
    { id: "sat_dinner", label: "Sat Dinner (Flagship)" },
    { id: "sat_night", label: "Sat Night" },
    { id: "sun_brunch", label: "Sun Brunch / Send-Off" },
  ];

  const STORAGE_KEY = "nola_scout_state_v1";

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
    fltShort: false,
    cluster: "all",
    sort: "score",
    q: "",
    showAllPins: false,
    triage: {}, // placeId -> "in" | "maybe" | "out"
    tray: {},   // slotId -> placeId
    weights: defaultWeights(),
    reelIdx: {}, // placeId -> active photo index on card
    activeDossierId: null,
    activeSheet: null, // "dossier" | "weights" | "tray"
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
    if ([12, 15, 18].includes(Number(loaded.hc))) state.hc = Number(loaded.hc);
    if (TABS.some((t) => t.id === loaded.tab)) state.tab = loaded.tab;
    if (loaded.triage && typeof loaded.triage === "object") state.triage = loaded.triage;
    if (loaded.tray && typeof loaded.tray === "object") state.tray = loaded.tray;
    if (loaded.weights && typeof loaded.weights === "object") {
      for (const tab of Object.keys(RUBRICS)) {
        if (loaded.weights[tab]) {
          state.weights[tab] = { ...state.weights[tab], ...loaded.weights[tab] };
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

  // Deterministic Rubric Score (Astra 6.3 fix: never drops missing observations from denominator)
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
    return Math.round(sum / totalW);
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

  function getFit(place, hc = state.hc) {
    return place.fit[String(hc)] || { status: "conditional", label: "Verify", detail: "" };
  }

  function getPrice(place, hc = state.hc) {
    const val = place.price_pp[String(hc)];
    if (!val && val !== 0) return "—";
    if (val === 0 && getFit(place, hc).status === "breaks") return "N/A";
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
  let map = null;
  let markersLayer = null;
  let ringsLayer = null;
  const markerById = {};

  function initMap() {
    map = L.map("map", { zoomControl: false, scrollWheelZoom: true }).setView([29.951, -90.068], 14);
    L.control.zoom({ position: "bottomright" }).addTo(map);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);
    ringsLayer = L.layerGroup().addTo(map);
    markersLayer = L.layerGroup().addTo(map);
  }

  function tabIconName(tab) {
    if (tab === "stay") return "home";
    if (tab === "day") return "sun";
    if (tab === "eat") return "utensils";
    return "music";
  }

  function renderMap(visiblePlaces, focusId = null) {
    if (!map) return;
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
        <button type="button" class="pop-btn" data-open-dossier="${esc(p.id)}">Open Dossier →</button>
      `;
      const m = L.marker([p.lat, p.lon], { icon, zIndexOffset: isBase ? 1000 : inCurrent ? 500 : 100 })
        .addTo(markersLayer)
        .bindPopup(popHtml, { maxWidth: 260 });
      markerById[p.id] = m;
    }
  }

  function flyToPlace(id) {
    const p = BY_ID[id];
    if (!p || !map) return;
    if (window.innerWidth < 1024) {
      openMobileMap(true);
    }
    setTimeout(() => {
      map.invalidateSize();
      map.flyTo([p.lat, p.lon], p.cluster.includes("Outside") ? 12 : 15, { duration: 0.45 });
      const m = markerById[id];
      if (m) m.openPopup();
    }, 60);
  }

  function recenterOnBase() {
    const b = BY_ID[state.baseId];
    if (!b || !map) return;
    const sz = map.getSize();
    if (sz.x > 0 && sz.y > 0) {
      map.flyTo([b.lat, b.lon], 14, { duration: 0.45 });
    } else {
      map.setView([b.lat, b.lon], 14, { animate: false });
    }
  }

  // ---- RENDER TOPBAR & CARDS ----
  function renderTopbar() {
    const baseSelect = document.getElementById("baseSelect");
    const stays = PLACES.filter((p) => p.tab === "stay");
    if (!baseSelect.options.length) {
      baseSelect.innerHTML = stays.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("");
    }
    baseSelect.value = state.baseId;

    document.querySelectorAll(".hc-btn").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.hc) === state.hc);
    });

    document.getElementById("fltFitsNum").textContent = String(state.hc);
    document.getElementById("fltFits").classList.toggle("active", state.fltFits);
    document.getElementById("fltWalk").classList.toggle("active", state.fltWalk);
    document.getElementById("fltWalk").style.display = state.tab === "stay" ? "none" : "";
    document.getElementById("fltShort").classList.toggle("active", state.fltShort);

    const tabBar = document.getElementById("tabBar");
    tabBar.innerHTML = TABS.map((t) => {
      const cnt = PLACES.filter((p) => p.tab === t.id).length;
      return `<button type="button" role="tab" aria-selected="${state.tab === t.id}" class="tab-btn ${state.tab === t.id ? "active" : ""}" data-tab="${t.id}">
        ${svgIcon(t.icon, 14)} ${t.label} <span class="cnt num">${cnt}</span>
      </button>`;
    }).join("");

    // Populate cluster filter dynamically for active tab
    const clusters = ["all", ...new Set(PLACES.filter((p) => p.tab === state.tab).map((p) => p.cluster))];
    const clusterSel = document.getElementById("clusterSelect");
    if (!clusters.includes(state.cluster)) state.cluster = "all";
    clusterSel.innerHTML = clusters.map((c) => `<option value="${esc(c)}">${c === "all" ? "All Areas" : esc(c)}</option>`).join("");
    clusterSel.value = state.cluster;

    // Tray count
    const trayCount = Object.values(state.tray).filter(Boolean).length;
    document.getElementById("trayBadge").textContent = String(trayCount);

    // Sync sticky map top offset with actual header height
    const tb = document.getElementById("topbar");
    if (tb) {
      document.documentElement.style.setProperty("--topbar-h", `${tb.offsetHeight}px`);
    }
  }

  function renderCards(places) {
    const base = BY_ID[state.baseId];
    const fitsCnt = places.filter((p) => getFit(p).status === "works").length;
    document.getElementById("listSummary").innerHTML =
      `Showing <strong>${places.length}</strong> ${state.tab === "stay" ? "legal housing bases" : "verified spots"} · <strong>${fitsCnt}</strong> fit ${state.hc} guys cleanly`;
    document.getElementById("baseBanner").innerHTML =
      `${svgIcon("home", 13)} Distances from ${esc(base ? base.name : "")}`;

    const grid = document.getElementById("cardGrid");
    if (!places.length) {
      grid.innerHTML = `<div style="grid-column:1/-1;padding:34px;text-align:center;background:#fff;border:1px solid var(--line);border-radius:14px;color:var(--mut)">
        No spots match these filters. Try clearing <strong>Fits ${state.hc}</strong>, <strong>Walkable</strong>, or your search query.
      </div>`;
      return;
    }

    grid.innerHTML = places.map((p) => {
      const photos = p.photos && p.photos.length ? p.photos : [];
      const pIdx = Math.min(state.reelIdx[p.id] || 0, Math.max(0, photos.length - 1));
      const heroSrc = photos[pIdx] || "";
      const score = computeScore(p);
      const fit = getFit(p);
      const dist = formatDistBadge(p);
      const tr = state.triage[p.id] || "";
      const isBase = p.id === state.baseId;
      const topCatch = p.catches && p.catches[0] ? p.catches[0].text : "";
      const pulse = p.social_pulse?.consensus || "";
      const pulseCls = pulse.includes("Watch") ? "pulse-warn" : pulse.includes("Gold") ? "pulse-gold" : "";

      return `<article class="card ${isBase ? "is-base" : ""} ${tr ? "triage-" + tr : ""}" data-id="${esc(p.id)}">
        <div class="reel" data-open-dossier="${esc(p.id)}">
          ${heroSrc ? `<img src="${esc(heroSrc)}" alt="${esc(p.name)}" loading="lazy" />` : ""}
          <div class="reel-top">
            <span class="score-pill num">${score} / 100</span>
            <span class="fit-pill fit-${fit.status}">${state.hc}p · ${esc(fit.label)}</span>
          </div>
          ${photos.length > 1 ? `
            <button type="button" class="reel-nav reel-prev" data-reel="-1" data-pid="${esc(p.id)}" aria-label="Previous photo">${svgIcon("chevL", 15)}</button>
            <button type="button" class="reel-nav reel-next" data-reel="1" data-pid="${esc(p.id)}" aria-label="Next photo">${svgIcon("chevR", 15)}</button>
          ` : ""}
          <div class="reel-bottom">
            <span class="photo-count num">${photos.length ? `${pIdx + 1} / ${photos.length} photos` : "No photo"}</span>
            ${p.also_works && p.also_works.length ? `<span class="also-chip">Also: ${esc(p.also_works.join(" · "))}</span>` : ""}
          </div>
        </div>

        <div class="card-body">
          <div class="card-head" data-open-dossier="${esc(p.id)}">
            <div>
              <h3 class="card-title">${esc(p.name)}</h3>
              <div class="card-hood">${esc(p.neighborhood)}</div>
            </div>
          </div>
          <p class="card-sub">${esc(p.subtitle)}</p>

          <div class="fact-strip">
            <span class="fchip num">${esc(getPrice(p))}</span>
            <span class="fchip ${dist.cls} num">${svgIcon(dist.icon, 13)} ${esc(dist.text)}</span>
            ${pulse ? `<span class="fchip ${pulseCls}">${esc(pulse)}</span>` : ""}
          </div>

          ${topCatch ? `<div class="catch-line"><strong>Catch:</strong>${esc(topCatch)}</div>` : ""}

          <div class="card-foot">
            <div class="triage-grp" role="group" aria-label="Shortlist triage">
              <button type="button" class="tbtn ${tr === "in" ? "on-in" : ""}" data-triage="in" data-pid="${esc(p.id)}">In</button>
              <button type="button" class="tbtn ${tr === "maybe" ? "on-maybe" : ""}" data-triage="maybe" data-pid="${esc(p.id)}">Maybe</button>
              <button type="button" class="tbtn ${tr === "out" ? "on-out" : ""}" data-triage="out" data-pid="${esc(p.id)}">Out</button>
            </div>
            <div class="card-acts">
              ${p.tab === "stay" ? `
                <button type="button" class="act-btn ${isBase ? "is-active-base" : "primary"}" data-set-base="${esc(p.id)}">
                  ${isBase ? `${svgIcon("check", 13)} Base` : "Set Base"}
                </button>
              ` : ""}
              <button type="button" class="act-btn" data-locate="${esc(p.id)}" title="Show on map" aria-label="Show ${esc(p.name)} on map">
                ${svgIcon("pin", 13)}
              </button>
              <button type="button" class="act-btn" data-open-dossier="${esc(p.id)}">Dossier →</button>
            </div>
          </div>
        </div>
      </article>`;
    }).join("");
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

  function openDossier(id) {
    const p = BY_ID[id];
    if (!p) return;
    state.activeDossierId = id;
    document.getElementById("dossierTitle").textContent = p.name;
    document.getElementById("dossierSub").textContent = `${p.neighborhood} · ${p.address} · Verified ${p.verified_date}`;

    const photos = p.photos || [];
    const activeIdx = Math.min(state.reelIdx[id] || 0, Math.max(0, photos.length - 1));
    const r = getRoute(p);
    const base = BY_ID[state.baseId];
    const rubric = RUBRICS[p.tab] || [];
    const score = computeScore(p);

    // Current slot assignment if any
    const assignedSlot = Object.entries(state.tray).find(([, pid]) => pid === p.id)?.[0] || "";

    const body = document.getElementById("dossierBody");
    body.innerHTML = `
      ${photos.length ? `
        <div>
          <div class="gal-main" id="galMain">
            <img id="galHero" src="${esc(photos[activeIdx])}" alt="${esc(p.name)}" />
            <div class="reel-bottom">
              <span class="photo-count num" id="galCounter">${activeIdx + 1} / ${photos.length} real photos (tap to zoom)</span>
            </div>
          </div>
          ${photos.length > 1 ? `
            <div class="gal-thumbs">
              ${photos.map((src, i) => `<button type="button" class="gal-thumb ${i === activeIdx ? "active" : ""}" data-gal-idx="${i}">
                <img src="${esc(src)}" alt="${esc(p.name)} photo ${i + 1}" loading="lazy" />
              </button>`).join("")}
            </div>
          ` : ""}
        </div>
      ` : ""}

      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
        <div style="display:flex;gap:7px;flex-wrap:wrap;align-items:center">
          <span class="score-pill num">Rubric: ${score} / 100</span>
          ${p.tab === "stay" ? `
            <button type="button" class="act-btn ${p.id === state.baseId ? "is-active-base" : "primary"}" data-set-base="${esc(p.id)}">
              ${p.id === state.baseId ? "Active Home Base" : "Set as Home Base"}
            </button>
          ` : `
            <select id="assignSlotSelect" class="filter-select" aria-label="Assign to Weekend Tray">
              <option value="">+ Assign to Weekend Tray...</option>
              ${TRAY_SLOTS.map((sl) => `<option value="${sl.id}" ${assignedSlot === sl.id ? "selected" : ""}>${esc(sl.label)}</option>`).join("")}
            </select>
          `}
        </div>
        <div class="triage-grp">
          ${["in", "maybe", "out"].map((st) => `
            <button type="button" class="tbtn ${state.triage[p.id] === st ? "on-" + st : ""}" data-triage="${st}" data-pid="${esc(p.id)}">${st[0].toUpperCase() + st.slice(1)}</button>
          `).join("")}
        </div>
      </div>

      ${r ? `
        <div class="fact-box" style="background:var(--pine-soft);border-color:rgba(23,74,58,0.2)">
          <div class="fact-k" style="color:var(--pine)">Transit from ${esc(base?.name || "Home Base")}</div>
          <div class="fact-v num">${r.walk_min} min walk (${r.walk_mi} mi) · ~${r.ride_min} min Uber XL${r.late_note ? ` · ${esc(r.late_note)}` : ""}</div>
        </div>
      ` : ""}

      <div>
        <div class="sec-lbl">Headcount Reality (12 vs 15 vs 18 Guys) · ${esc(p.price_pp.basis)}</div>
        <div class="hc-matrix">
          ${[12, 15, 18].map((n) => {
            const f = getFit(p, n);
            return `<div class="hc-cell ${state.hc === n ? "active-hc" : ""}">
              <div class="hc-cell-top"><span>${n} Guys</span><span class="num">${esc(getPrice(p, n))}</span></div>
              <span class="hc-cell-status fit-${f.status}">${esc(f.label)}</span>
              <div class="hc-cell-desc">${esc(f.detail)}</div>
            </div>`;
          }).join("")}
        </div>
      </div>

      <div>
        <div class="sec-lbl">Catches & Real Tradeoffs (Read First)</div>
        <div class="notes-list">
          ${(p.catches || []).map((c) => `<div class="note-row catch">
            ${esc(c.text)}
            <a class="src-tag" href="${esc(c.source_url)}" target="_blank" rel="noopener noreferrer">${esc(c.source_label)} ${svgIcon("ext", 10)}</a>
          </div>`).join("")}
        </div>
      </div>

      <div>
        <div class="sec-lbl">Why It Made the Cut (${esc(p.social_pulse?.consensus || "Verified")})</div>
        <p style="font-size:13px;color:var(--ink-2);margin-bottom:8px">${esc(p.social_pulse?.summary || "")}</p>
        <div class="notes-list">
          ${(p.pros || []).map((pr) => `<div class="note-row pro">
            ${esc(pr.text)}
            <a class="src-tag" href="${esc(pr.source_url)}" target="_blank" rel="noopener noreferrer">${esc(pr.source_label)} ${svgIcon("ext", 10)}</a>
          </div>`).join("")}
        </div>
      </div>

      <div>
        <div class="sec-lbl">Standardized Facts · Hours & Next Action</div>
        <div class="facts-grid">
          <div class="fact-box"><div class="fact-k">Hours</div><div class="fact-v">${esc(p.hours)}</div></div>
          <div class="fact-box"><div class="fact-k">Next Concrete Step</div><div class="fact-v">${esc(p.next_step)}</div></div>
          ${Object.entries(p.facts || {}).map(([k, v]) => `
            <div class="fact-box"><div class="fact-k">${esc(formatFactLabel(k))}</div><div class="fact-v">${esc(v)}</div></div>
          `).join("")}
        </div>
      </div>

      <div>
        <div class="sec-lbl">Deterministic Score Breakdown</div>
        <div class="score-rows">
          ${rubric.map((item) => {
            const val = p.scores?.[item.key] ?? 0;
            return `<div class="score-row">
              <span>${esc(item.label)}</span>
              <div class="score-track"><div class="score-fill" style="width:${val}%"></div></div>
              <strong class="num" style="text-align:right">${val}</strong>
            </div>`;
          }).join("")}
        </div>
      </div>

      <div>
        <div class="sec-lbl">Research Sources (Click to Verify)</div>
        <div class="sources-row">
          ${(p.sources || []).map((s) => `<a class="source-pill" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">
            ${esc(s.label)} ${svgIcon("ext", 12)}
          </a>`).join("")}
        </div>
      </div>
    `;

    // Wire gallery thumbs & lightbox inside dossier
    let curGalIdx = activeIdx;
    body.querySelectorAll(".gal-thumb").forEach((btn) => {
      btn.addEventListener("click", () => {
        curGalIdx = Number(btn.dataset.galIdx);
        document.getElementById("galHero").src = photos[curGalIdx];
        document.getElementById("galCounter").textContent = `${curGalIdx + 1} / ${photos.length} real photos (tap to zoom)`;
        body.querySelectorAll(".gal-thumb").forEach((b, i) => b.classList.toggle("active", i === curGalIdx));
      });
    });
    const galMain = document.getElementById("galMain");
    if (galMain) {
      galMain.addEventListener("click", () => openLightbox(photos, curGalIdx, p.name));
    }

    const slotSel = document.getElementById("assignSlotSelect");
    if (slotSel) {
      slotSel.addEventListener("change", () => {
        // remove existing slot for this place
        for (const [k, v] of Object.entries(state.tray)) {
          if (v === p.id) delete state.tray[k];
        }
        if (slotSel.value) {
          state.tray[slotSel.value] = p.id;
          state.triage[p.id] = "in";
          showToast(`Assigned to ${TRAY_SLOTS.find((s) => s.id === slotSel.value)?.label}`);
        }
        saveState();
        renderAll();
      });
    }

    openSheet("dossier");
  }

  // ---- WEIGHTS DRAWER (Collapsed by default) ----
  function renderWeightsDrawer() {
    const tabMeta = TABS.find((t) => t.id === state.tab);
    document.getElementById("weightsTitle").textContent = `${tabMeta?.label || ""} Rubric Weights`;
    const rubric = RUBRICS[state.tab] || [];
    const wMap = state.weights[state.tab] || {};
    const body = document.getElementById("weightsBody");
    body.innerHTML = `
      <p style="font-size:13px;color:var(--ink-2)">Slide to emphasize what matters most for <strong>${esc(tabMeta?.label)}</strong>. Underlying facts never change — only the deterministic ranking updates live.</p>
      ${rubric.map((item) => {
        const val = wMap[item.key] ?? item.default;
        return `<div class="weight-item">
          <div class="weight-head"><span>${esc(item.label)}</span><span class="num" id="wval_${item.key}">${val}%</span></div>
          <input type="range" min="0" max="60" step="5" value="${val}" data-wkey="${item.key}" />
        </div>`;
      }).join("")}
      <button type="button" class="act-btn" id="btnResetWeights" style="align-self:flex-start">Reset ${esc(tabMeta?.label)} Defaults</button>
    `;

    body.querySelectorAll('input[type="range"]').forEach((inp) => {
      inp.addEventListener("input", () => {
        const k = inp.dataset.wkey;
        state.weights[state.tab][k] = Number(inp.value);
        document.getElementById(`wval_${k}`).textContent = `${inp.value}%`;
        saveState();
        renderAll(false);
      });
    });

    document.getElementById("btnResetWeights").addEventListener("click", () => {
      const def = defaultWeights();
      state.weights[state.tab] = def[state.tab];
      saveState();
      renderWeightsDrawer();
      renderAll(false);
      showToast("Weights reset to defaults");
    });
  }

  // ---- WEEKEND TRAY DRAWER ----
  function renderTrayDrawer() {
    const base = BY_ID[state.baseId];
    const baseCost = base ? base.price_pp[String(state.hc)] || 0 : 0;
    let slotCost = 0;
    let maxRide = 0;
    const warnings = [];

    if (base && getFit(base).status !== "works") {
      warnings.push(`${base.name}: ${getFit(base).label} at ${state.hc} guys`);
    }

    const slotRows = TRAY_SLOTS.map((sl) => {
      const pid = state.tray[sl.id];
      const p = pid ? BY_ID[pid] : null;
      if (p) {
        slotCost += p.price_pp[String(state.hc)] || 0;
        const rt = getRoute(p);
        if (rt && rt.ride_min > maxRide) maxRide = rt.ride_min;
        const fit = getFit(p);
        if (fit.status !== "works") {
          warnings.push(`${sl.label.split(" ")[0]} — ${p.name}: ${fit.label}`);
        }
      }
      // Options for quick picker: prioritize "in" & "maybe" venues matching non-stay
      const cands = PLACES.filter((x) => x.tab !== "stay");
      return `<div class="tray-slot">
        <div class="tray-slot-head">
          <span>${esc(sl.label)}</span>
          ${p ? `<span class="num">${esc(getPrice(p))}</span>` : ""}
        </div>
        ${p ? `
          <div class="tray-pick">
            <div>
              <div style="font-weight:700;font-size:13px">${esc(p.name)}</div>
              <div style="font-size:11.5px;color:var(--mut)">${esc(formatDistBadge(p).text)} · <span style="font-weight:700;color:${getFit(p).status === "works" ? "#13553c" : getFit(p).status === "breaks" ? "#9c2322" : "#8c510a"}">${esc(getFit(p).label)}</span></div>
            </div>
            <button type="button" class="act-btn" data-clear-slot="${sl.id}">Remove</button>
          </div>
        ` : `
          <select class="filter-select" data-pick-slot="${sl.id}" style="width:100%">
            <option value="">Choose a venue...</option>
            ${cands.map((c) => {
              const tr = state.triage[c.id];
              const prefix = tr === "in" ? "[IN] " : tr === "maybe" ? "[MAYBE] " : "";
              return `<option value="${esc(c.id)}">${prefix}${esc(c.name)} (${esc(c.tab.toUpperCase())} · ${esc(getPrice(c))})</option>`;
            }).join("")}
          </select>
        `}
      </div>`;
    }).join("");

    const total = baseCost + slotCost;
    const body = document.getElementById("trayBody");
    body.innerHTML = `
      <div class="tray-totals">
        <div>
          <div class="tray-stat-k">Est. Total / Person (${state.hc} guys)</div>
          <div class="tray-stat-v num">$${total.toLocaleString()}</div>
        </div>
        <div>
          <div class="tray-stat-k">Longest Transfer</div>
          <div class="tray-stat-v num">${maxRide ? `~${maxRide} min` : "Walkable"}</div>
        </div>
        <div style="grid-column:1/-1;font-size:12px;opacity:0.9">
          Base: <strong>${esc(base?.name || "")}</strong> ($${baseCost}/pp) + Planned Slots ($${slotCost}/pp) · Excludes flights & extra Ubers
        </div>
      </div>

      ${warnings.length ? `
        <div class="note-row catch">
          <strong>Check at ${state.hc} guys:</strong><br/>
          ${warnings.map((w) => `• ${esc(w)}`).join("<br/>")}
        </div>
      ` : `<div class="note-row pro">All selected housing & slots fit cleanly at <strong>${state.hc} guys</strong>.</div>`}

      ${slotRows}

      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="act-btn primary" id="trayShareBtn">Copy Shareable Board Link</button>
        <button type="button" class="act-btn" id="trayClearAll">Clear Tray</button>
      </div>
    `;

    body.querySelectorAll("[data-clear-slot]").forEach((b) => {
      b.addEventListener("click", () => {
        delete state.tray[b.dataset.clearSlot];
        saveState();
        renderTrayDrawer();
        renderTopbar();
      });
    });
    body.querySelectorAll("[data-pick-slot]").forEach((sel) => {
      sel.addEventListener("change", () => {
        if (sel.value) {
          state.tray[sel.dataset.pickSlot] = sel.value;
          state.triage[sel.value] = "in";
          saveState();
          renderTrayDrawer();
          renderAll(false);
        }
      });
    });
    document.getElementById("trayShareBtn").addEventListener("click", copyShareLink);
    document.getElementById("trayClearAll").addEventListener("click", () => {
      state.tray = {};
      saveState();
      renderTrayDrawer();
      renderTopbar();
      showToast("Weekend Tray cleared");
    });
  }

  // ---- SHEETS & LIGHTBOX ----
  function openSheet(which) {
    closeSheets(false);
    state.activeSheet = which;
    document.getElementById("backdrop").classList.add("open");
    const mapIds = { dossier: "dossierSheet", weights: "weightsSheet", tray: "traySheet" };
    document.getElementById(mapIds[which]).classList.add("open");
    document.getElementById("btnWeights").classList.toggle("active", which === "weights");
    document.getElementById("btnTray").classList.toggle("active", which === "tray");
  }

  function closeSheets(clearState = true) {
    document.getElementById("backdrop").classList.remove("open");
    ["dossierSheet", "weightsSheet", "traySheet"].forEach((id) => {
      document.getElementById(id).classList.remove("open");
    });
    document.getElementById("btnWeights").classList.remove("active");
    document.getElementById("btnTray").classList.remove("active");
    if (clearState) state.activeSheet = null;
  }

  function openLightbox(photos, idx, title) {
    state.lbPhotos = photos;
    state.lbIdx = idx;
    const lb = document.getElementById("lightbox");
    document.getElementById("lbImg").src = photos[idx];
    document.getElementById("lbImg").alt = title;
    document.getElementById("lbCount").textContent = `${idx + 1} / ${photos.length}`;
    lb.classList.add("open");
  }

  function stepLightbox(dir) {
    if (!state.lbPhotos.length) return;
    state.lbIdx = (state.lbIdx + dir + state.lbPhotos.length) % state.lbPhotos.length;
    document.getElementById("lbImg").src = state.lbPhotos[state.lbIdx];
    document.getElementById("lbCount").textContent = `${state.lbIdx + 1} / ${state.lbPhotos.length}`;
  }

  function closeLightbox() {
    document.getElementById("lightbox").classList.remove("open");
  }

  function openMobileMap(open) {
    const mp = document.getElementById("mapPane");
    mp.classList.toggle("open", open);
    document.getElementById("mapFabLbl").textContent = open ? "List" : "Map";
    if (open && map) {
      setTimeout(() => {
        map.invalidateSize();
        const b = BY_ID[state.baseId];
        if (b) map.setView([b.lat, b.lon], 14, { animate: false });
      }, 60);
    }
  }

  async function copyShareLink() {
    const url = encodeShareUrl();
    history.replaceState(null, "", url);
    try {
      await navigator.clipboard.writeText(url);
      showToast("Shareable board link copied to clipboard");
    } catch (_) {
      showToast("URL updated in address bar — copy to share");
    }
  }

  function renderAll(updateMapView = true) {
    renderTopbar();
    const visible = getFilteredPlaces();
    renderCards(visible);
    renderMap(visible);
    if (updateMapView && state.activeSheet === "dossier" && state.activeDossierId) {
      openDossier(state.activeDossierId);
    }
    if (state.activeSheet === "tray") renderTrayDrawer();
  }

  // ---- EVENT WIRING ----
  function wireEvents() {
    document.getElementById("baseSelect").addEventListener("change", (e) => {
      state.baseId = e.target.value;
      saveState();
      renderAll();
      recenterOnBase();
      showToast(`Home Base set to ${BY_ID[state.baseId]?.name}`);
    });

    document.querySelectorAll(".hc-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.hc = Number(btn.dataset.hc);
        saveState();
        renderAll();
        showToast(`Recalculated for ${state.hc} guys`);
      });
    });

    document.getElementById("tabBar").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-tab]");
      if (!btn) return;
      state.tab = btn.dataset.tab;
      state.cluster = "all";
      if (state.tab === "stay") state.fltWalk = false;
      saveState();
      renderAll();
      if (state.activeSheet === "weights") renderWeightsDrawer();
    });

    document.getElementById("fltFits").addEventListener("click", () => {
      state.fltFits = !state.fltFits;
      renderAll();
    });
    document.getElementById("fltWalk").addEventListener("click", () => {
      state.fltWalk = !state.fltWalk;
      renderAll();
    });
    document.getElementById("fltShort").addEventListener("click", () => {
      state.fltShort = !state.fltShort;
      renderAll();
    });
    document.getElementById("clusterSelect").addEventListener("change", (e) => {
      state.cluster = e.target.value;
      renderAll();
    });
    document.getElementById("sortSelect").addEventListener("change", (e) => {
      state.sort = e.target.value;
      renderAll();
    });
    document.getElementById("searchInput").addEventListener("input", (e) => {
      state.q = e.target.value;
      renderAll();
    });
    document.getElementById("chkAllPins").addEventListener("change", (e) => {
      state.showAllPins = e.target.checked;
      renderAll(false);
    });
    document.getElementById("btnRecenter").addEventListener("click", recenterOnBase);

    document.getElementById("btnWeights").addEventListener("click", () => {
      if (state.activeSheet === "weights") closeSheets();
      else {
        renderWeightsDrawer();
        openSheet("weights");
      }
    });
    document.getElementById("btnTray").addEventListener("click", () => {
      if (state.activeSheet === "tray") closeSheets();
      else {
        renderTrayDrawer();
        openSheet("tray");
      }
    });
    document.getElementById("btnShare").addEventListener("click", copyShareLink);

    document.getElementById("mapFab").addEventListener("click", () => {
      const isOpen = document.getElementById("mapPane").classList.contains("open");
      openMobileMap(!isOpen);
    });
    document.getElementById("mapClose").addEventListener("click", () => openMobileMap(false));

    document.getElementById("backdrop").addEventListener("click", () => closeSheets());
    document.querySelectorAll("[data-close-sheet]").forEach((b) => b.addEventListener("click", () => closeSheets()));

    // Delegated clicks on cards, map popups & dossier buttons
    document.body.addEventListener("click", (e) => {
      const reelBtn = e.target.closest("[data-reel]");
      if (reelBtn) {
        e.stopPropagation();
        const pid = reelBtn.dataset.pid;
        const p = BY_ID[pid];
        if (!p || !p.photos?.length) return;
        const cur = state.reelIdx[pid] || 0;
        state.reelIdx[pid] = (cur + Number(reelBtn.dataset.reel) + p.photos.length) % p.photos.length;
        renderAll(false);
        return;
      }

      const triageBtn = e.target.closest("[data-triage]");
      if (triageBtn) {
        e.stopPropagation();
        const pid = triageBtn.dataset.pid;
        const val = triageBtn.dataset.triage;
        if (state.triage[pid] === val) delete state.triage[pid];
        else state.triage[pid] = val;
        saveState();
        renderAll();
        return;
      }

      const baseBtn = e.target.closest("[data-set-base]");
      if (baseBtn) {
        e.stopPropagation();
        state.baseId = baseBtn.dataset.setBase;
        saveState();
        renderAll();
        recenterOnBase();
        showToast(`Home Base set to ${BY_ID[state.baseId]?.name}`);
        return;
      }

      const locBtn = e.target.closest("[data-locate]");
      if (locBtn) {
        e.stopPropagation();
        flyToPlace(locBtn.dataset.locate);
        return;
      }

      const dosBtn = e.target.closest("[data-open-dossier]");
      if (dosBtn) {
        openDossier(dosBtn.dataset.openDossier);
        return;
      }
    });

    // Lightbox controls
    document.getElementById("lbPrev").addEventListener("click", () => stepLightbox(-1));
    document.getElementById("lbNext").addEventListener("click", () => stepLightbox(1));
    document.getElementById("lbClose").addEventListener("click", closeLightbox);
    document.getElementById("lightbox").addEventListener("click", (e) => {
      if (e.target.id === "lightbox") closeLightbox();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (document.getElementById("lightbox").classList.contains("open")) closeLightbox();
        else if (state.activeSheet) closeSheets();
        else if (document.getElementById("mapPane").classList.contains("open")) openMobileMap(false);
      } else if (document.getElementById("lightbox").classList.contains("open")) {
        if (e.key === "ArrowLeft") stepLightbox(-1);
        if (e.key === "ArrowRight") stepLightbox(1);
      }
    });

    window.addEventListener("resize", () => {
      const tb = document.getElementById("topbar");
      if (tb) document.documentElement.style.setProperty("--topbar-h", `${tb.offsetHeight}px`);
      if (map) map.invalidateSize();
    });
  }

  loadState();
  initMap();
  wireEvents();
  renderAll();
  recenterOnBase();
})();
