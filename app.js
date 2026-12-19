const REPO_OWNER = "cybersweets";
const REPO_NAME = "shanghai-trip-map";
const INBOX_STORAGE_KEY = "shanghai_trip_mobile_inbox_v1";
const SHARED_DB_URL = "https://textdb.dev/api/data/shanghai_trip_inbox_cybersweets_2026";
const SHARED_RES_URL = "https://textdb.dev/api/data/shanghai_trip_reservations_cybersweets_2026";
const SHARED_SCHED_URL = "https://textdb.dev/api/data/shanghai_trip_schedule_cybersweets_2026";

const CAT_COLORS = {
  shop: "#FF2D55",
  sight: "#007AFF",
  food: "#FF9500",
  cafe: "#AF52DE",
  tea: "#10B981",
  bar: "#5856D6"
};

const CAT_LABELS = {
  shop: "Shops & Fragrance",
  sight: "Landmarks & Art",
  food: "Restaurants",
  cafe: "Cafés (Sit-down)",
  tea: "Milk Tea (Takeout)",
  bar: "Bars"
};

let DATA = { hotels: [], places: [], homewares: [] };
let map = null;
let markersLayer = null;
let activeCat = "all";
let historyWhoFilter = "all";
let searchQuery = "";
let remoteIssues = [];
let sharedNtfyItems = [];
let reservationsList = [];
let scheduleMoves = {};
let detectedWho = "Elin";

function byTagHtml(by) {
  const v = by || "E";
  if (v === "AI") {
    return `<span class="by-tag by-ai" title="Recommended by AI">🤖</span>`;
  }
  if (v === "E·AI") {
    return `<span class="by-tag by-ai" title="Elin & AI">E·🤖</span>`;
  }
  const cls = v === "J" ? "by-j" : v === "E·J" ? "by-ej" : "by-e";
  return `<span class="by-tag ${cls}" title="Added by ${v === "J" ? "Jen" : v === "E·J" ? "Elin & Jen" : "Elin"}">${v}</span>`;
}

function whoBadge(who) {
  const w = who === "Jen" ? "Jen" : "Elin";
  return `<span class="who-pill ${w === "Jen" ? "jen" : "elin"}">${w === "Jen" ? "Jen 🇸🇬" : "Elin 🇰🇷"}</span>`;
}

const GUIDE_SUMMARIES = {
  "https://www.instagram.com/reel/DgMtJx8RFic/": { pid: 25, label: "#25 Hu Gong Guan · The Bund Shanghainese" },
  "https://www.instagram.com/reel/Dg07FweyYuI/": { pid: 25, label: "The Bund Night Walk · Yu Garden → Nanjing E." },
  "https://www.instagram.com/reel/DgFNvBERHUv/": { pid: 28, label: "#28 Hen Jiu Yi Qian · Lamb Skewers" },
  "https://www.instagram.com/reel/Dgcm-jESwAI/": { pid: 14, label: "Red Chamber Cream Blush · Beauty Shopping" },
  "https://www.instagram.com/reel/DgH46nygN9k/": { pid: 5, label: "Aura Atelier · Custom Niche Perfume" },
  "https://www.instagram.com/reel/DgUvDDEMRyH/": { pid: 23, label: "Crab Roe Cup Noodles · Convenience Shopping" },
  "https://www.instagram.com/reel/Dg1xVSpOe7T/": { pid: 26, label: "Food Roundup · Feidachu / Yaya's / Diandoude" },
  "https://www.instagram.com/reel/Dg2I29KzuXq/": { pid: 46, label: "No-Wait Tips · Hongkuijia / Renheguan / Sijiminfu" },
  "https://deep-fireplant-a06.notion.site/2fe06f531cf680a1bcd8da1e546a87de": { pid: 24, label: "Notion Master Guide · Shanghai Food & Amap" },
  "http://xhslink.com/o/40S8BADJaJQ": { pid: 25, label: "#25 Hu Gong Guan · The Bund (E·J Both Picked!)" },
  "https://m.dianping.com/shopinfo/G6cfiFJXUPx61kTL": { pid: 55, label: "Dianping Bar/Café Spot (Huaihai / Julu)" }
};

function resolveLinkSummary(url) {
  const base = (url || "").split("?")[0];
  const matched = DATA.places.find((p) => p.ig && p.ig.split("?")[0] === base);
  if (matched) {
    return { img: matched.img || "", label: `#${matched.id} ${matched.name} · ${matched.zhName}` };
  }
  const g = GUIDE_SUMMARIES[base];
  if (g) {
    const p = DATA.places.find((x) => x.id === g.pid);
    return { img: p?.img || "", label: g.label };
  }
  return { img: "", label: "" };
}

async function detectUserByIP() {
  try {
    const res = await fetch("https://api.country.is/", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      if (data?.country === "SG") detectedWho = "Jen";
      else if (data?.country === "KR") detectedWho = "Elin";
    }
  } catch {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    if (tz.includes("Singapore")) detectedWho = "Jen";
  }
  const sel = document.getElementById("place-who-input");
  if (sel) sel.value = detectedWho;
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function taxiEstimate(km) {
  const driveKm = km * 1.28;
  const rmb = driveKm <= 3 ? 16 : 16 + (driveKm - 3) * 2.7;
  const krw = Math.round((rmb * 195) / 100) * 100;
  const driveMin = Math.max(4, Math.round(driveKm / 0.35 + 3));
  return { km: km.toFixed(1), min: driveMin, krwText: `약 ${krw.toLocaleString()}원` };
}

function showToast(msg = "Copied!") {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => t.classList.add("hidden"), 1800);
}

async function copyText(text, label = "Copied Chinese address!") {
  try {
    await navigator.clipboard.writeText(text);
    showToast(label);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    showToast(label);
  }
}

function openTaxiModal(item) {
  document.getElementById("tm-label").textContent = item.id ? `${item.id} · TAXI CARD` : "TAXI CARD";
  document.getElementById("tm-en").textContent = item.name;
  document.getElementById("tm-zh-name").textContent = item.zhName;
  document.getElementById("tm-zh-addr").textContent = item.zhAddress;

  const h1 = DATA.hotels[0];
  const h2 = DATA.hotels[1];
  if (item.lat && h1 && h2 && !item.dates) {
    const d1 = taxiEstimate(haversineKm(h1.lat, h1.lng, item.lat, item.lng));
    const d2 = taxiEstimate(haversineKm(h2.lat, h2.lng, item.lat, item.lng));
    document.getElementById("tm-dist").textContent =
      `From H1 Intercity: ${d1.km} km (약 ${d1.min}분 · ${d1.krwText}) · From H2 Hyatt Centric: ${d2.km} km (약 ${d2.min}분 · ${d2.krwText})`;
  } else {
    document.getElementById("tm-dist").textContent = item.area || "";
  }

  document.getElementById("tm-copy").onclick = () =>
    copyText(`${item.zhName}\n${item.zhAddress}`, "Copied Chinese address!");
  document.getElementById("tm-amap").href =
    `https://uri.amap.com/search?keyword=${encodeURIComponent(item.zhName + " " + item.zhAddress)}`;

  document.getElementById("taxi-modal").classList.remove("hidden");
}

function renderHotels() {
  const el = document.getElementById("hotels-bar");
  el.innerHTML = DATA.hotels
    .map(
      (h) => `
      <div class="hotel-card">
        <div class="hotel-top">
          <span class="hotel-tag">${h.id}</span>
          <span class="hotel-dates">${h.dates}</span>
        </div>
        <div class="hotel-name">${h.name}</div>
        <div class="hotel-zh">${h.zhName} · ${h.zhAddress}</div>
        <div class="hotel-actions">
          <button class="btn-sm primary" onclick="copyHotel('${h.id}')">Copy CN</button>
          <button class="btn-sm" onclick="taxiHotel('${h.id}')">Taxi Card</button>
          <button class="btn-sm" onclick="focusHotel('${h.id}')">Pin on Map</button>
        </div>
      </div>`
    )
    .join("");
}

window.copyHotel = (id) => {
  const h = DATA.hotels.find((x) => x.id === id);
  if (h) copyText(`${h.zhName}\n${h.zhAddress}`);
};
window.taxiHotel = (id) => {
  const h = DATA.hotels.find((x) => x.id === id);
  if (h) openTaxiModal(h);
};
window.focusHotel = (id) => {
  const h = DATA.hotels.find((x) => x.id === id);
  if (!h || !map) return;
  document.querySelector('.seg-btn[data-tab="explore"]').click();
  map.setView([h.lat, h.lng], 16, { animate: true });
};
window.copyPlace = (id) => {
  const p = DATA.places.find((x) => x.id === id);
  if (p) copyText(`${p.zhName}\n${p.zhAddress}`);
};
window.taxiPlace = (id) => {
  const p = DATA.places.find((x) => x.id === id);
  if (p) openTaxiModal(p);
};

function initMap() {
  map = L.map("map", { zoomControl: true }).setView([31.2225, 121.448], 13);
  L.tileLayer("https://webrd0{s}.is.autonavi.com/appmaptile?lang=en&size=1&scale=1&style=8&x={x}&y={y}&z={z}", {
    subdomains: ["1", "2", "3", "4"],
    attribution: "&copy; AutoNavi",
    maxZoom: 18
  }).addTo(map);
  markersLayer = L.layerGroup().addTo(map);
}

function getFilteredPlaces() {
  const q = searchQuery.trim().toLowerCase();
  return DATA.places.filter((p) => {
    const matchCat =
      activeCat === "all" ||
      (activeCat === "overlap" && p.overlap) ||
      p.cat === activeCat;
    const matchQ =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.area.toLowerCase().includes(q) ||
      p.sub.toLowerCase().includes(q) ||
      p.zhName.toLowerCase().includes(q) ||
      p.zhAddress.toLowerCase().includes(q);
    return matchCat && matchQ;
  });
}

function renderMapMarkers(list) {
  if (!markersLayer) return;
  markersLayer.clearLayers();

  DATA.hotels.forEach((h) => {
    const icon = L.divIcon({
      className: "",
      html: `<div class="lf-hotel-wrap"><div class="lf-hotel">${h.id} · ${h.id === "H1" ? "Intercity (12/25–29)" : "Hyatt Centric (12/29–1/1)"}</div><div class="lf-hotel-stem"></div><div class="lf-hotel-dot"></div></div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 5]
    });
    L.marker([h.lat, h.lng], { icon, zIndexOffset: 500 })
      .bindPopup(
        `<b>${h.id} · ${h.name}</b><br>${h.dates}<br><small>${h.zhName}<br>${h.zhAddress}</small><br><button class="btn-sm primary" style="margin-top:6px" onclick="copyHotel('${h.id}')">Copy CN</button>`
      )
      .addTo(markersLayer);
  });

  list.forEach((p) => {
    const color = CAT_COLORS[p.cat];
    const icon = L.divIcon({
      className: "",
      html: `<div class="lf-pin ${p.overlap ? "overlap" : ""}" style="background:${color}">${p.id}</div>`,
      iconSize: [26, 26],
      iconAnchor: [13, 13]
    });
    const h1 = DATA.hotels[0];
    const h2 = DATA.hotels[1];
    const d1 = taxiEstimate(haversineKm(h1.lat, h1.lng, p.lat, p.lng));
    const d2 = taxiEstimate(haversineKm(h2.lat, h2.lng, p.lat, p.lng));
    L.marker([p.lat, p.lng], { icon, zIndexOffset: p.overlap ? 300 : 100 })
      .bindPopup(
        `<b>${p.id}. ${p.name}</b> (${p.area})<br><small>${p.zhName}<br>${p.zhAddress}</small><br><small>H1: ${d1.km} km (약 ${d1.min}분 · ${d1.krwText}) · H2: ${d2.km} km (약 ${d2.min}분 · ${d2.krwText})</small><div style="margin-top:6px;display:flex;gap:6px"><button class="btn-sm primary" onclick="copyPlace(${p.id})">Copy CN</button>${p.ig ? `<a class="btn-sm" href="${p.ig}" target="_blank">Link ↗</a>` : ""}</div>`
      )
      .addTo(markersLayer);
  });
}

function renderDirectory(list) {
  const h1 = DATA.hotels[0];
  const h2 = DATA.hotels[1];
  const el = document.getElementById("directory-list");
  if (!list.length) {
    el.innerHTML = `<div class="muted">No matching places found.</div>`;
    return;
  }
  el.innerHTML = list
    .map((p) => {
      const d1 = taxiEstimate(haversineKm(h1.lat, h1.lng, p.lat, p.lng));
      const d2 = taxiEstimate(haversineKm(h2.lat, h2.lng, p.lat, p.lng));
      return `
      <div class="place-card ${p.overlap ? "overlap" : ""}" data-place-id="${p.id}">
        <div class="place-thumb">${p.img ? `<img src="${p.img}" alt="${p.name}" loading="lazy" />` : `<div class="thumb-tea">${p.zhName.split("(")[0]}<br><span style="font-size:9px;opacity:0.7">Milk Tea</span></div>`}</div>
        <div class="place-body">
          <div>
            <div class="place-head">
              <span class="num-badge" style="background:${CAT_COLORS[p.cat]}">${p.id}</span>
              ${byTagHtml(p.by)}
              ${p.overlapReason ? `<span class="dup-tag">${p.overlapReason}</span>` : ""}
              <span class="place-title">${p.name}</span>
            </div>
            <div class="place-sub">${p.sub} · ${p.area}</div>
            <div class="place-dist">H1 ${d1.km} km (약 ${d1.min}분 · ${d1.krwText}) · H2 ${d2.km} km (약 ${d2.min}분 · ${d2.krwText})</div>
          </div>
          <div class="place-zh">${p.zhName}<br>${p.zhAddress}</div>
          <div class="place-actions">
            <button class="btn-sm primary" onclick="copyPlace(${p.id})">Copy CN</button>
            <button class="btn-sm" onclick="taxiPlace(${p.id})">Taxi Card</button>
            ${p.ig ? `<a class="btn-sm" href="${p.ig}" target="_blank" rel="noopener">Instagram ↗</a>` : ""}
          </div>
        </div>
      </div>`;
    })
    .join("");
}

const RECOMMENDED_ROUTE = [
  {
    day: "Day 1 · Dec 25",
    title: "Solo Arrival (Elin Only · Jen Arrives Late)",
    hotel: "H1 · Intercity Lujiazui",
    stops: [
      { id: 19, note: "Solo · Aurora Museum (near H1)" },
      { id: 23, note: "Solo Lunch · Crab roe noodles (1인 혼밥 최적)" },
      { id: 35, note: "Post-Lunch Milk Tea · CHAGEE 霸王茶姬 (차지)" },
      { id: 11, note: "Solo Browse · RENATHING showroom" },
      { id: 39, note: "Afternoon Solo Café · Remi Coffee & Lumina Bridge" },
      { id: 24, note: "Solo Light Dinner · Shengjianbao / Xiaolongbao (혼밥)" },
      { id: 42, note: "Or Solo Peking Duck · Jingyunhua (1인 단품 가능)" }
    ]
  },
  {
    day: "Day 2 · Dec 26",
    title: "Together Day · Bund, Lamb Skewers & Night Head Spa",
    hotel: "H1 · Intercity Lujiazui",
    stops: [
      { id: 20, note: "Morning · Power Station of Art" },
      { id: 25, note: "Lunch (E·J Both!) · Hu Gong Guan (The Bund)" },
      { id: 35, note: "Post-Lunch Milk Tea · CHAGEE 霸王茶姬 (차지)" },
      { id: 48, note: "Afternoon Snack · Xiandelai Pork Chop Rice Cake" },
      { id: 53, note: "Or Crab Roe Option · Chenglonghang Crab King" },
      { id: 28, note: "Dinner (Together) · Lamb skewers (헌지우이치엔 양꼬치)" },
      { id: 30, note: "Night View · Condé Terrace (North Bund)" },
      { id: 40, note: "Late Evening (예약 마지막 타임) · 1:1 Head Spa (near H1)" }
    ]
  },
  {
    day: "Day 3 · Dec 27",
    title: "Jianbing, Xintiandi & Crayfish Night",
    hotel: "H1 · Intercity Lujiazui",
    stops: [
      { id: 45, note: "Breakfast · Crispy Jianbing (07:30–15:30)" },
      { id: 3, note: "Morning Café & Fragrance · LE LABO" },
      { id: 6, note: "Floral & homeware" },
      { id: 41, note: "Lunch · Coucou Hotpot (or #49 Weixiangzhai Noodles)" },
      { id: 36, note: "Post-Lunch Milk Tea · Ah Ma Handmade 阿嬷手作 (아마수작)" },
      { id: 18, note: "Curated mall" },
      { id: 17, note: "Streetwear flagship" },
      { id: 16, note: "Leather bags" },
      { id: 49, note: "Snack · Weixiangzhai Sesame Noodles" },
      { id: 46, note: "Dinner · Hongkuijia Garlic Crayfish (마늘롱샤)" }
    ]
  },
  {
    day: "Day 4 · Dec 28",
    title: "Jing'an Heritage, Michelin & Bund Duck",
    hotel: "H1 · Intercity Lujiazui",
    stops: [
      { id: 10, note: "Historic villa" },
      { id: 7, note: "Morning Café · Prada Rong Zhai" },
      { id: 22, note: "Lunch · Ortensia Michelin 1-star" },
      { id: 37, note: "Post-Lunch Milk Tea · Molly Tea 茉莉奶白 (모리나이바이)" },
      { id: 2, note: "Jing'an Kerry fragrance" },
      { id: 13, note: "JC Plaza flagship" },
      { id: 14, note: "Department store" },
      { id: 50, note: "Dinner · Sheng Yong Xing Michelin Peking Duck (or #43)" }
    ]
  },
  {
    day: "Day 5 · Dec 29",
    title: "Move to H2 + Julu Rd Bistros & Bars",
    hotel: "H1 → H2 · Hyatt Centric (8.1 km · 약 9,000원)",
    stops: [
      { id: 27, note: "Lunch · HOXA Terrace bistro" },
      { id: 34, note: "Post-Lunch Café · ICCF Garden" },
      { id: 12, note: "Indie designer select (Julu Rd)" },
      { id: 8, note: "Fashion & home" },
      { id: 54, note: "Dinner · Banzui Shanlan Bistro (Julu Rd)" },
      { id: 55, note: "Night Bar · Crane by the Reeds (or #56 Bar Minus)" },
      { id: 38, note: "Late Milk Tea · CHAGEE 霸王茶姬 (near H2)" }
    ]
  },
  {
    day: "Day 6 · Dec 30",
    title: "French Concession, Fu 1088 & Charlie Town",
    hotel: "H2 · Hyatt Centric (5–10 min taxi)",
    stops: [
      { id: 15, note: "Anfu Rd knitwear" },
      { id: 5, note: "Hunan Rd woody fragrance" },
      { id: 51, note: "Afternoon Milk Tea · Charlie Town" },
      { id: 9, note: "Wukang Rd flagship" },
      { id: 4, note: "Souvenir perfume" },
      { id: 1, note: "Taiyuan Rd niche fragrance" },
      { id: 21, note: "Vintage furnishings" },
      { id: 52, note: "Dinner · Fu 1088 Shanghainese Villa (near H2)" },
      { id: 57, note: "Late-Night Option · Jing'an Temple Night Eats" }
    ]
  },
  {
    day: "Day 7 · Dec 31",
    title: "Water Town, Xinhua Rd Cafés & NYE Bund",
    hotel: "H2 · Hyatt Centric",
    stops: [
      { id: 44, note: "Morning · Water Town (Panlong / Zhujiajiao)" },
      { id: 33, note: "Afternoon Café · KAINOS Park Dimanche" },
      { id: 32, note: "Espresso · Pincle Coffee" },
      { id: 31, note: "Garden Café · Hudec Garden" },
      { id: 47, note: "NYE Dinner · Shanghai Tang Bund-View Peking Duck" },
      { id: 38, note: "Night Milk Tea · CHAGEE 霸王茶姬 (near H2)" }
    ]
  },
  {
    day: "Day 8 · Jan 1",
    title: "Check-out & Departure",
    hotel: "H2 · Hyatt Centric",
    stops: []
  }
];

function legEstimate(a, b) {
  const km = haversineKm(a.lat, a.lng, b.lat, b.lng);
  const driveKm = km * 1.28;
  const est = taxiEstimate(km);
  const driveMin = Math.max(4, Math.round(driveKm / 0.35 + 3));
  if (driveKm <= 1.1) {
    const walkMin = Math.max(2, Math.round(driveKm * 14));
    return `도보 약 ${walkMin}분 (또는 택시 약 ${driveMin}분 · ${est.krwText})`;
  }
  return `택시 약 ${driveMin}분 · ${est.krwText} (${km.toFixed(1)} km)`;
}

function getEffectiveRoute() {
  const days = RECOMMENDED_ROUTE.map((d) => ({
    ...d,
    stops: d.stops.map((s) => ({ ...s }))
  }));
  Object.entries(scheduleMoves).forEach(([pidStr, targetDayIdx]) => {
    const pid = Number(pidStr);
    const dIdx = Number(targetDayIdx);
    if (isNaN(pid) || isNaN(dIdx) || dIdx < 0 || dIdx >= days.length) return;
    let existingNote = "";
    days.forEach((d) => {
      const found = d.stops.find((s) => s.id === pid);
      if (found && found.note && !existingNote) existingNote = found.note;
      d.stops = d.stops.filter((s) => s.id !== pid);
    });
    days[dIdx].stops.push({ id: pid, note: existingNote || "Moved here" });
  });
  return days;
}

async function fetchScheduleMoves() {
  try {
    const res = await fetch(SHARED_SCHED_URL, { cache: "no-store" });
    if (!res.ok) return;
    const text = await res.text();
    if (!text) return;
    const data = JSON.parse(text);
    scheduleMoves = data?.moves && typeof data.moves === "object" ? data.moves : {};
    renderRoute();
  } catch {}
}

async function assignPlaceToDay(pid, dayIdx) {
  try {
    const current = await fetch(SHARED_SCHED_URL, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => (d?.moves && typeof d.moves === "object" ? d.moves : scheduleMoves))
      .catch(() => ({ ...scheduleMoves }));
    if (dayIdx === null) {
      delete current[String(pid)];
    } else {
      current[String(pid)] = dayIdx;
    }
    const res = await fetch(SHARED_SCHED_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ moves: current })
    });
    if (res.ok) {
      scheduleMoves = current;
      renderRoute();
      document.getElementById("day-modal").classList.add("hidden");
      showToast(dayIdx === null ? "Reset to default day!" : `Moved to ${RECOMMENDED_ROUTE[dayIdx].day}!`);
    } else {
      showToast("Failed to save schedule");
    }
  } catch {
    showToast("Failed to save schedule");
  }
}

function openDayModal(pid) {
  const p = DATA.places.find((x) => x.id === pid);
  if (!p) return;
  document.getElementById("dm-place-name").textContent = `#${p.id} ${p.name} (${p.zhName})`;
  const effective = getEffectiveRoute();
  const currentDays = new Set();
  effective.forEach((d, idx) => {
    if (d.stops.some((s) => s.id === pid)) currentDays.add(idx);
  });
  const grid = document.getElementById("dm-days-grid");
  grid.innerHTML =
    RECOMMENDED_ROUTE.map(
      (d, idx) =>
        `<button class="dm-day-btn ${currentDays.has(idx) ? "active" : ""}" data-day="${idx}">${d.day}<br><span style="font-weight:400;opacity:0.75;font-size:10.5px">${d.title.slice(0, 26)}</span></button>`
    ).join("") +
    `<button class="dm-day-btn" data-day="reset" style="grid-column:1/-1;text-align:center">Reset to Default Schedule</button>`;

  grid.querySelectorAll(".dm-day-btn").forEach((btn) => {
    btn.onclick = () => {
      const val = btn.dataset.day === "reset" ? null : Number(btn.dataset.day);
      assignPlaceToDay(pid, val);
    };
  });
  document.getElementById("day-modal").classList.remove("hidden");
}

function setupLongPress() {
  let timer = null;
  const start = (e) => {
    if (e.target.closest("button, a, input, select, textarea")) return;
    const card = e.target.closest("[data-place-id]");
    if (!card) return;
    const pid = Number(card.dataset.placeId);
    if (!pid) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (navigator.vibrate) navigator.vibrate(15);
      openDayModal(pid);
    }, 450);
  };
  const cancel = () => clearTimeout(timer);
  document.addEventListener("touchstart", start, { passive: true });
  document.addEventListener("touchend", cancel);
  document.addEventListener("touchmove", cancel);
  document.addEventListener("touchcancel", cancel);
  document.addEventListener("mousedown", start);
  document.addEventListener("mouseup", cancel);
  document.addEventListener("mousemove", cancel);
}

function renderRoute() {
  const el = document.getElementById("route-container");
  const effectiveRoute = getEffectiveRoute();
  el.innerHTML = effectiveRoute.map((d, dIdx) => {
    const baseHotel = dIdx < 4 ? DATA.hotels[0] : DATA.hotels[1];
    let stopsHtml = "";
    if (d.stops.length) {
      const parts = [];
      d.stops.forEach((s, idx) => {
        const p = DATA.places.find((x) => x.id === s.id);
        if (!p) return;
        const prev = idx === 0 ? baseHotel : DATA.places.find((x) => x.id === d.stops[idx - 1].id);
        if (prev) {
          const fromLabel = idx === 0 ? `${baseHotel.id} 출발` : "다음 장소";
          parts.push(`<div class="leg-conn">${fromLabel} · ${legEstimate(prev, p)}</div>`);
        }
        parts.push(`
          <div class="stop-row ${p.overlap ? "overlap" : ""}" data-place-id="${p.id}">
            <div class="stop-left">
              ${p.img ? `<div class="mini-thumb"><img src="${p.img}" alt="${p.name}" loading="lazy" /></div>` : ""}
              <span class="num-badge" style="background:${CAT_COLORS[p.cat]}">${p.id}</span>
              ${byTagHtml(p.by)}
              ${p.overlapReason ? `<span class="dup-tag">${p.overlapReason}</span>` : ""}
              <div class="stop-info">
                <div class="stop-name">${idx + 1}. ${p.name} <span class="muted-sm">· ${p.area}</span></div>
                <div class="stop-meta">${p.zhName} · ${p.zhAddress}</div>
                ${s.note ? `<div class="stop-note">${s.note}</div>` : ""}
              </div>
            </div>
            <div class="place-actions">
              <button class="btn-sm primary" onclick="copyPlace(${p.id})">Copy CN</button>
              <button class="btn-sm" onclick="taxiPlace(${p.id})">Taxi</button>
              ${p.ig ? `<a class="btn-sm" href="${p.ig}" target="_blank" rel="noopener">IG ↗</a>` : ""}
            </div>
          </div>`);
      });
      stopsHtml = parts.join("");
    } else {
      stopsHtml = `<div class="muted-sm">Leisurely morning check-out from Hyatt Centric Zhongshan Park & airport transfer.</div>`;
    }

    return `
      <div class="day-card">
        <div class="day-hdr">
          <div class="day-title">${d.day} — ${d.title}</div>
          <span class="day-hotel">${d.hotel}</span>
        </div>
        <div class="day-stops">${stopsHtml}</div>
      </div>`;
  }).join("");

  const mappedUrls = new Set(
    DATA.places
      .map((p) => (p.ig || "").split("?")[0])
      .filter(Boolean)
      .concat([
        "https://www.instagram.com/reel/DgMtJx8RFic/",
        "https://www.instagram.com/reel/Dg07FweyYuI/",
        "https://www.instagram.com/reel/DgFNvBERHUv/",
        "https://www.instagram.com/reel/Dgcm-jESwAI/",
        "https://www.instagram.com/reel/DgH46nygN9k/",
        "https://www.instagram.com/reel/DgUvDDEMRyH/",
        "https://www.instagram.com/reel/Dg1xVSpOe7T/",
        "https://www.instagram.com/reel/Dg2I29KzuXq/",
        "https://deep-fireplant-a06.notion.site/2fe06f531cf680a1bcd8da1e546a87de",
        "http://xhslink.com/o/40S8BADJaJQ",
        "https://m.dianping.com/shopinfo/G6cfiFJXUPx61kTL"
      ])
  );
  const unmappedLive = sharedNtfyItems.filter((x) => !mappedUrls.has((x.url || "").split("?")[0]));
  if (unmappedLive.length) {
    el.innerHTML += `
      <div class="day-card">
        <div class="day-hdr">
          <div class="day-title">Newly Uploaded Links (Live)</div>
          <span class="day-hotel">Auto-synced · ${unmappedLive.length}</span>
        </div>
        <div class="day-stops">
          ${unmappedLive
            .map(
              (x) => `
            <div class="stop-row">
              <div class="stop-left">
                <span class="num-badge" style="background:${CAT_COLORS[x.cat] || "#1D1D1F"}">+</span>
                <div class="stop-info">
                  <div class="stop-name">${whoBadge(x.addedBy)} ${x.name || x.titleGuess || "New Spot"}</div>
                  ${x.note ? `<div class="stop-note">${x.note}</div>` : ""}
                </div>
              </div>
              <a class="btn-sm" href="${x.url}" target="_blank" rel="noopener">Open ↗</a>
            </div>`
            )
            .join("")}
        </div>
      </div>`;
  }
}

const TRIP_DAYS = [
  { date: "2026-12-25", label: "Dec 25 (Thu) · Arrival (Elin Solo)" },
  { date: "2026-12-26", label: "Dec 26 (Fri) · Together Day" },
  { date: "2026-12-27", label: "Dec 27 (Sat)" },
  { date: "2026-12-28", label: "Dec 28 (Sun)" },
  { date: "2026-12-29", label: "Dec 29 (Mon) · H1 → H2 Transfer" },
  { date: "2026-12-30", label: "Dec 30 (Tue)" },
  { date: "2026-12-31", label: "Dec 31 (Wed) · NYE" },
  { date: "2027-01-01", label: "Jan 1 (Thu) · Departure" }
];

async function fetchReservations() {
  try {
    const res = await fetch(SHARED_RES_URL, { cache: "no-store" });
    if (!res.ok) return;
    const text = await res.text();
    if (!text) return;
    const data = JSON.parse(text);
    reservationsList = Array.isArray(data?.items) ? data.items : [];
    renderReservations();
  } catch {}
}

async function saveReservations(items) {
  try {
    const res = await fetch(SHARED_RES_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items })
    });
    if (res.ok) {
      reservationsList = items;
      renderReservations();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

window.toggleReservationStatus = async (id) => {
  const updated = reservationsList.map((r) =>
    r.id === id ? { ...r, status: r.status === "Confirmed" ? "Pending" : "Confirmed" } : r
  );
  const ok = await saveReservations(updated);
  if (ok) showToast("Reservation status updated!");
};

window.deleteReservation = async (id) => {
  const updated = reservationsList.filter((r) => r.id !== id);
  const ok = await saveReservations(updated);
  if (ok) showToast("Reservation removed");
};

function renderReservations() {
  const el = document.getElementById("reservations-container");
  if (!el) return;
  el.innerHTML = TRIP_DAYS.map((day) => {
    const dayItems = reservationsList
      .filter((r) => r.date === day.date)
      .sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99"));
    const rows = dayItems.length
      ? dayItems
          .map(
            (r) => `
          <div class="stop-row">
            <div class="stop-left">
              <span class="res-cat-pill">${r.cat}</span>
              ${whoBadge(r.addedBy)}
              <div class="stop-info">
                <div class="stop-name">${r.time ? r.time + " · " : ""}${r.title}</div>
                ${r.note ? `<div class="stop-meta">${r.note}</div>` : ""}
              </div>
            </div>
            <div class="place-actions">
              <button class="res-status ${r.status === "Confirmed" ? "ok" : "pending"}" onclick="toggleReservationStatus('${r.id}')">${r.status === "Confirmed" ? "✓ Confirmed" : "Pending"}</button>
              <button class="btn-sm" onclick="deleteReservation('${r.id}')">✕</button>
            </div>
          </div>`
          )
          .join("")
      : `<div class="muted-sm">No reservations added yet for this day.</div>`;
    return `
      <div class="day-card">
        <div class="day-hdr">
          <div class="day-title">${day.label}</div>
          <span class="day-hotel">${dayItems.length} item${dayItems.length === 1 ? "" : "s"}</span>
        </div>
        <div class="day-stops">${rows}</div>
      </div>`;
  }).join("");
}

function renderHistory() {
  const el = document.getElementById("history-container");
  if (!el) return;

  const localItems = getLocalInbox();
  const byUrl = new Map();
  [...sharedNtfyItems, ...localItems].forEach((x) => {
    if (x && x.url && !byUrl.has(x.url)) byUrl.set(x.url, x);
  });
  const all = Array.from(byUrl.values())
    .filter((x) => historyWhoFilter === "all" || (x.addedBy || "Elin") === historyWhoFilter)
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

  if (!all.length) {
    el.innerHTML = `<div class="muted">No upload history yet.</div>`;
    return;
  }

  const mappedUrls = new Set(
    DATA.places
      .map((p) => (p.ig || "").split("?")[0])
      .filter(Boolean)
      .concat([
        "https://www.instagram.com/reel/DgMtJx8RFic/",
        "https://www.instagram.com/reel/Dg07FweyYuI/",
        "https://www.instagram.com/reel/DgFNvBERHUv/",
        "https://www.instagram.com/reel/Dgcm-jESwAI/",
        "https://www.instagram.com/reel/DgH46nygN9k/",
        "https://www.instagram.com/reel/DgUvDDEMRyH/",
        "https://www.instagram.com/reel/Dg1xVSpOe7T/",
        "https://www.instagram.com/reel/Dg2I29KzuXq/",
        "https://deep-fireplant-a06.notion.site/2fe06f531cf680a1bcd8da1e546a87de",
        "http://xhslink.com/o/40S8BADJaJQ",
        "https://m.dianping.com/shopinfo/G6cfiFJXUPx61kTL"
      ])
  );

  const groups = new Map();
  all.forEach((item) => {
    const dt = item.createdAt ? new Date(item.createdAt) : null;
    const dateKey =
      dt && !isNaN(dt)
        ? dt.toLocaleDateString("en-CA") // YYYY-MM-DD in local timezone
        : "Unknown Date";
    if (!groups.has(dateKey)) groups.set(dateKey, []);
    groups.get(dateKey).push(item);
  });

  el.innerHTML = Array.from(groups.entries())
    .map(([dateKey, items]) => {
      const rows = items
        .map((item) => {
          const dt = item.createdAt ? new Date(item.createdAt) : null;
          const timeStr =
            dt && !isNaN(dt)
              ? dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
              : "";
          const isMapped = mappedUrls.has((item.url || "").split("?")[0]);
          const info = resolveLinkSummary(item.url);
          return `
            <div class="stop-row">
              <div class="stop-left">
                ${info.img ? `<div class="mini-thumb"><img src="${info.img}" alt="" loading="lazy" /></div>` : ""}
                <span class="plat-pill ${item.platform === "Xiaohongshu" ? "xhs" : "ig"}">${item.platform || "Link"}</span>
                ${whoBadge(item.addedBy)}
                <div class="stop-info">
                  <div class="stop-name">${info.label || item.name || item.titleGuess || "Saved Link"} <span class="muted-sm">${timeStr ? "· " + timeStr : ""}</span></div>
                  <div class="stop-meta">${CAT_LABELS[item.cat] || item.cat || ""} · ${isMapped ? "Mapped" : "Live"}</div>
                  ${item.note ? `<div class="stop-note">${item.note}</div>` : ""}
                </div>
              </div>
              <a class="btn-sm" href="${item.url}" target="_blank" rel="noopener">Open ↗</a>
            </div>`;
        })
        .join("");

      return `
        <div class="day-card">
          <div class="day-hdr">
            <div class="day-title">${dateKey}</div>
            <span class="day-hotel">${items.length} link${items.length > 1 ? "s" : ""}</span>
          </div>
          <div class="day-stops">${rows}</div>
        </div>`;
    })
    .join("");
}

function renderPhotos() {
  const groups = [
    { key: "shop", title: "Fragrance & Boutiques" },
    { key: "sight", title: "Landmarks & Art" },
    { key: "food", title: "Restaurants" },
    { key: "cafe", title: "Cafés (Sit-down)" },
    { key: "tea", title: "Milk Tea (Takeout)" },
    { key: "bar", title: "Bars" }
  ];
  let html = groups
    .map((g) => {
      const items = DATA.places.filter((p) => p.cat === g.key);
      return `
      <div class="photos-sec">
        <h2><i style="background:${CAT_COLORS[g.key]}"></i>${g.title}</h2>
        <div class="photos-grid">
          ${items
            .map(
              (p) => `
            <div class="p-card ${p.overlap ? "overlap" : ""}" data-place-id="${p.id}">
              <div class="p-img">${p.img ? `<img src="${p.img}" alt="${p.name}" loading="lazy" />` : `<div class="thumb-tea" style="font-size:16px">${p.zhName.split("(")[0]}<br><span style="font-size:11px;opacity:0.7">Chinese Milk Tea</span></div>`}</div>
              <div class="p-meta">
                <div class="p-ttl">${p.id}. ${p.name}</div>
                <div class="p-loc">${p.area} · ${p.zhName}</div>
                <div class="place-actions">
                  <button class="btn-sm primary" onclick="copyPlace(${p.id})">Copy CN</button>
                  ${p.ig ? `<a class="btn-sm" href="${p.ig}" target="_blank" rel="noopener">IG ↗</a>` : ""}
                </div>
              </div>
            </div>`
            )
            .join("")}
        </div>
      </div>`;
    })
    .join("");

  html += `
    <div class="photos-sec">
      <h2><i style="background:#FF2D55"></i>Homewares (IG)</h2>
      <div class="photos-grid">
        ${DATA.homewares
          .map(
            (h) => `
          <div class="p-card">
            <div class="p-img"><img src="${h.img}" alt="${h.name}" loading="lazy" /></div>
            <div class="p-meta">
              <div class="p-ttl">${h.name}</div>
              <div class="p-loc">${h.sub}</div>
              <div class="place-actions">
                <a class="btn-sm" href="${h.ig}" target="_blank" rel="noopener">IG ↗</a>
              </div>
            </div>
          </div>`
          )
          .join("")}
      </div>
    </div>`;

  document.getElementById("photos-container").innerHTML = html;
}

// Smart parser for Instagram & Xiaohongshu (handles messy XHS share text!)
function parseSocialInput(raw) {
  const urlMatch = raw.match(/https?:\/\/[^\s]+/i);
  const url = urlMatch ? urlMatch[0].replace(/[),.;]+$/, "") : "";
  let platform = "Link";
  if (/instagram\.com|instagr\.am/i.test(url)) platform = "Instagram";
  else if (/xiaohongshu\.com|xhslink\.com/i.test(url)) platform = "Xiaohongshu";

  const titleGuess = raw
    .replace(/https?:\/\/[^\s]+/gi, "")
    .replace(/复制打开小红书.*$/g, "")
    .replace(/^\d+\s+/, "")
    .trim()
    .slice(0, 80);

  return { url, platform, titleGuess };
}

function getLocalInbox() {
  try {
    return JSON.parse(localStorage.getItem(INBOX_STORAGE_KEY) || "[]");
  } catch {
    return [];
  }
}

function saveLocalInbox(items) {
  localStorage.setItem(INBOX_STORAGE_KEY, JSON.stringify(items));
  renderInbox();
}

async function fetchSharedDbItems() {
  const res = await fetch(SHARED_DB_URL, { cache: "no-store" });
  if (!res.ok) return [];
  const text = await res.text();
  if (!text) return [];
  const data = JSON.parse(text);
  return Array.isArray(data?.items) ? data.items : [];
}

async function fetchRemoteIssues() {
  try {
    const [ghRes, items] = await Promise.all([
      fetch(`https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/issues?state=open&per_page=30`).catch(() => null),
      fetchSharedDbItems().catch(() => [])
    ]);
    if (ghRes && ghRes.ok) {
      remoteIssues = await ghRes.json();
    }
    sharedNtfyItems = items;
    renderInbox();
    renderRoute();
    renderHistory();
  } catch {}
}

async function publishToSharedInbox(item) {
  try {
    const current = await fetchSharedDbItems().catch(() => [...sharedNtfyItems]);
    const exists = current.some((x) => x.url === item.url);
    const updated = exists ? current : [item, ...current];
    const res = await fetch(SHARED_DB_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: updated })
    });
    if (res.ok) {
      sharedNtfyItems = updated;
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function autoSyncLocalToServer() {
  const localItems = getLocalInbox();
  if (!localItems.length) return;
  const seenUrls = new Set(sharedNtfyItems.map((x) => x.url));
  const pending = localItems.filter((x) => !seenUrls.has(x.url));
  if (!pending.length) return;
  let synced = 0;
  for (const item of pending) {
    if (!item.addedBy) item.addedBy = detectedWho;
    const ok = await publishToSharedInbox(item);
    if (ok) {
      synced++;
    }
  }
  if (synced > 0) {
    renderInbox();
    showToast(`Auto-synced ${synced} saved link(s)!`);
  }
}

function renderInbox() {
  const localItems = getLocalInbox();
  const seenUrls = new Set(sharedNtfyItems.map((x) => x.url));
  const uniqueLocal = localItems.filter((x) => !seenUrls.has(x.url));
  const total = sharedNtfyItems.length + uniqueLocal.length + remoteIssues.length;
  const badge = document.getElementById("inbox-badge");
  if (total > 0) {
    badge.textContent = total;
    badge.classList.remove("hidden");
  } else {
    badge.classList.add("hidden");
  }

  const listEl = document.getElementById("inbox-list");
  const cards = [];

  sharedNtfyItems.forEach((item) => {
    const info = resolveLinkSummary(item.url);
    cards.push(`
      <div class="inbox-item">
        <div class="stop-left">
          ${info.img ? `<div class="mini-thumb"><img src="${info.img}" alt="" loading="lazy" /></div>` : ""}
          <div>
            <span class="plat-pill ${item.platform === "Xiaohongshu" ? "xhs" : "ig"}">${item.platform}</span>
            ${whoBadge(item.addedBy)}
            <strong style="margin-left:6px">${info.label || item.name || item.titleGuess || "Shared Link"}</strong>
            <span class="muted-sm"> · ${CAT_LABELS[item.cat] || item.cat} (Shared Live)</span>
            <div class="preview-url"><a href="${item.url}" target="_blank" rel="noopener">${item.url}</a></div>
            ${item.note ? `<div class="muted-sm">${item.note}</div>` : ""}
          </div>
        </div>
        <a class="btn-sm" href="${item.url}" target="_blank" rel="noopener">Open ↗</a>
      </div>`);
  });

  const sendAllBtn = document.getElementById("btn-send-all-local");
  if (sendAllBtn) {
    if (uniqueLocal.length > 0) {
      sendAllBtn.textContent = `Send All (${uniqueLocal.length}) to Server`;
      sendAllBtn.classList.remove("hidden");
    } else {
      sendAllBtn.classList.add("hidden");
    }
  }

  uniqueLocal.forEach((item) => {
    const origIdx = localItems.findIndex((x) => x.url === item.url && x.createdAt === item.createdAt);
    cards.push(`
      <div class="inbox-item">
        <div>
          <span class="plat-pill ${item.platform === "Xiaohongshu" ? "xhs" : "ig"}">${item.platform}</span>
          <strong style="margin-left:6px">${item.name || item.titleGuess || "Saved Link"}</strong>
          <span class="muted-sm"> · ${CAT_LABELS[item.cat] || item.cat} (On This Phone)</span>
          <div class="preview-url"><a href="${item.url}" target="_blank" rel="noopener">${item.url}</a></div>
          ${item.note ? `<div class="muted-sm">${item.note}</div>` : ""}
        </div>
        <div class="place-actions">
          <button class="btn-sm primary" onclick="sendLocalToServer(${origIdx})">Send</button>
          <button class="btn-sm" onclick="removeLocalInbox(${origIdx})">Delete</button>
        </div>
      </div>`);
  });

  remoteIssues.forEach((iss) => {
    cards.push(`
      <div class="inbox-item">
        <div>
          <span class="plat-pill">GitHub Queue</span>
          <strong style="margin-left:6px">${iss.title}</strong>
          <div class="muted-sm">${(iss.body || "").slice(0, 140)}</div>
        </div>
        <a class="btn-sm" href="${iss.html_url}" target="_blank" rel="noopener">View ↗</a>
      </div>`);
  });

  listEl.innerHTML = cards.length
    ? cards.join("")
    : `<div class="muted">No shared links yet. Paste an Instagram or Xiaohongshu link above!</div>`;
  if (typeof renderHistory === "function") renderHistory();
}

window.removeLocalInbox = (idx) => {
  const items = getLocalInbox();
  items.splice(idx, 1);
  saveLocalInbox(items);
};

window.sendLocalToServer = async (idx) => {
  const items = getLocalInbox();
  const item = items[idx];
  if (!item) return;
  const ok = await publishToSharedInbox(item);
  if (ok) {
    renderInbox();
    showToast("Sent to shared server!");
  } else {
    showToast("Failed to send — check network");
  }
};

window.openGhIssueForLocal = (idx) => {
  const item = getLocalInbox()[idx];
  if (!item) return;
  openGitHubIssue(item);
};

function openGitHubIssue(item) {
  const title = `[${item.platform}] ${item.name || item.titleGuess || "New Shanghai Spot"}`;
  const body = [
    `**Platform:** ${item.platform}`,
    `**URL:** ${item.url}`,
    `**Category:** ${CAT_LABELS[item.cat] || item.cat}`,
    item.note ? `**Note:** ${item.note}` : ""
  ]
    .filter(Boolean)
    .join("\n");
  const ghUrl = `https://github.com/${REPO_OWNER}/${REPO_NAME}/issues/new?title=${encodeURIComponent(
    title
  )}&body=${encodeURIComponent(body)}`;
  window.open(ghUrl, "_blank", "noopener");
}

function setupEvents() {
  document.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
      if (btn.dataset.tab === "explore" && map) {
        setTimeout(() => map.invalidateSize(), 100);
      }
    });
  });

  document.querySelectorAll("#filter-pills .pill").forEach((p) => {
    p.addEventListener("click", () => {
      document.querySelectorAll("#filter-pills .pill").forEach((x) => x.classList.remove("active"));
      p.classList.add("active");
      activeCat = p.dataset.cat;
      const list = getFilteredPlaces();
      renderMapMarkers(list);
      renderDirectory(list);
    });
  });

  document.getElementById("search-input").addEventListener("input", (e) => {
    searchQuery = e.target.value;
    const list = getFilteredPlaces();
    renderMapMarkers(list);
    renderDirectory(list);
  });

  document.getElementById("tm-close").onclick = () =>
    document.getElementById("taxi-modal").classList.add("hidden");
  document.querySelector(".modal-backdrop").onclick = () =>
    document.getElementById("taxi-modal").classList.add("hidden");
  document.getElementById("dm-close").onclick = () =>
    document.getElementById("day-modal").classList.add("hidden");
  document.getElementById("dm-backdrop").onclick = () =>
    document.getElementById("day-modal").classList.add("hidden");
  setupLongPress();

  let metadataTimer = null;
  document.getElementById("raw-link-input").addEventListener("input", (e) => {
    const parsed = parseSocialInput(e.target.value);
    const box = document.getElementById("parsed-preview");
    if (!parsed.url) {
      box.classList.add("hidden");
      return;
    }
    box.classList.remove("hidden");
    const platEl = document.getElementById("preview-platform");
    platEl.textContent = parsed.platform;
    platEl.className = `plat-pill ${parsed.platform === "Xiaohongshu" ? "xhs" : "ig"}`;
    document.getElementById("preview-url").textContent = parsed.url;
    document.getElementById("preview-title").textContent = parsed.titleGuess || "Ready to save";
    document.getElementById("preview-status").textContent = "Reading link info...";

    clearTimeout(metadataTimer);
    metadataTimer = setTimeout(async () => {
      try {
        const r = await fetch(`https://api.microlink.io/?url=${encodeURIComponent(parsed.url)}`);
        const j = await r.json();
        if (j?.status === "success" && j.data?.title) {
          document.getElementById("preview-title").textContent = j.data.title;
          document.getElementById("preview-status").textContent = "Metadata loaded";
          const nameIn = document.getElementById("place-name-input");
          if (!nameIn.value) nameIn.value = j.data.title.slice(0, 60);
        } else {
          document.getElementById("preview-status").textContent = "Saved URL";
        }
      } catch {
        document.getElementById("preview-status").textContent = "Saved URL";
      }
    }, 450);
  });

  document.getElementById("add-link-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const raw = document.getElementById("raw-link-input").value;
    const parsed = parseSocialInput(raw);
    if (!parsed.url) {
      showToast("Please paste a valid Instagram or Xiaohongshu link");
      return;
    }
    const item = {
      url: parsed.url,
      platform: parsed.platform,
      titleGuess: parsed.titleGuess,
      name: document.getElementById("place-name-input").value.trim(),
      cat: document.getElementById("place-cat-input").value,
      note: document.getElementById("place-note-input").value.trim(),
      addedBy: document.getElementById("place-who-input")?.value || detectedWho,
      createdAt: new Date().toISOString()
    };
    const items = getLocalInbox();
    items.unshift(item);
    saveLocalInbox(items);
    const ok = await publishToSharedInbox(item);
    if (ok) {
      renderInbox();
      showToast("Saved & Shared Live!");
    } else {
      showToast("Saved locally (offline)");
    }
    e.target.reset();
    document.getElementById("parsed-preview").classList.add("hidden");
  });

  document.getElementById("res-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const item = {
      id: "res_" + Date.now(),
      date: document.getElementById("res-date").value,
      time: document.getElementById("res-time").value.trim(),
      cat: document.getElementById("res-cat").value,
      status: document.getElementById("res-status").value,
      title: document.getElementById("res-title").value.trim(),
      note: document.getElementById("res-note").value.trim(),
      addedBy: detectedWho
    };
    const current = await fetch(SHARED_RES_URL, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => (Array.isArray(d?.items) ? d.items : reservationsList))
      .catch(() => reservationsList);
    const ok = await saveReservations([...current, item]);
    if (ok) {
      e.target.reset();
      showToast("Reservation saved!");
    } else {
      showToast("Failed to save reservation");
    }
  });

  document.getElementById("btn-refresh-res").addEventListener("click", async () => {
    await fetchReservations();
    showToast("Reservations refreshed!");
  });

  document.querySelectorAll("#history-filter-pills .pill").forEach((p) => {
    p.addEventListener("click", () => {
      document.querySelectorAll("#history-filter-pills .pill").forEach((x) => x.classList.remove("active"));
      p.classList.add("active");
      historyWhoFilter = p.dataset.who;
      renderHistory();
    });
  });

  document.getElementById("btn-refresh-inbox").addEventListener("click", async () => {
    await fetchRemoteIssues();
    showToast("Refreshed shared links!");
  });

  document.getElementById("btn-send-all-local").addEventListener("click", async () => {
    const localItems = getLocalInbox();
    const seenUrls = new Set(sharedNtfyItems.map((x) => x.url));
    const pending = localItems.filter((x) => !seenUrls.has(x.url));
    if (!pending.length) {
      showToast("All local links are already shared!");
      return;
    }
    let sent = 0;
    for (const item of pending) {
      const ok = await publishToSharedInbox(item);
      if (ok) {
        sent++;
      }
    }
    renderInbox();
    showToast(sent ? `Sent ${sent} link(s) to server!` : "Failed to send");
  });

  document.getElementById("btn-submit-gh").addEventListener("click", () => {
    const raw = document.getElementById("raw-link-input").value;
    const parsed = parseSocialInput(raw);
    if (!parsed.url) {
      showToast("Paste a link first");
      return;
    }
    openGitHubIssue({
      url: parsed.url,
      platform: parsed.platform,
      titleGuess: parsed.titleGuess,
      name: document.getElementById("place-name-input").value.trim(),
      cat: document.getElementById("place-cat-input").value,
      note: document.getElementById("place-note-input").value.trim()
    });
  });

  document.getElementById("btn-copy-all-inbox").addEventListener("click", () => {
    const localItems = getLocalInbox();
    if (!localItems.length) {
      showToast("Inbox is empty");
      return;
    }
    const text = localItems
      .map(
        (x, i) =>
          `${i + 1}. [${x.platform}] ${x.name || x.titleGuess || "Spot"} (${CAT_LABELS[x.cat]})\n${x.url}${x.note ? "\nNote: " + x.note : ""}`
      )
      .join("\n\n");
    copyText(`Update my Shanghai Trip Map with these new places:\n\n${text}`, "Copied all links for Antigravity!");
  });
}

function renderDDay() {
  const el = document.getElementById("dday-pill");
  if (!el) return;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start = new Date(2026, 11, 25); // Dec 25, 2026
  const end = new Date(2027, 0, 1);    // Jan 1, 2027
  const diff = Math.round((start - today) / 86400000);
  if (diff > 0) {
    el.textContent = `D-${diff}`;
  } else if (diff === 0) {
    el.textContent = "D-Day";
  } else if (today <= end) {
    el.textContent = `Day ${1 - diff}`;
  } else {
    el.textContent = "Completed";
  }
}

async function boot() {
  renderDDay();
  const res = await fetch(`data/places.json?t=${Date.now()}`, { cache: "no-store" });
  DATA = await res.json();
  renderHotels();
  const overlapBtn = document.querySelector('#filter-pills .pill[data-cat="overlap"]');
  if (overlapBtn) {
    const cnt = DATA.places.filter((p) => p.overlap).length;
    overlapBtn.textContent = `Both Lists ★ (${cnt})`;
  }
  initMap();
  const list = getFilteredPlaces();
  renderMapMarkers(list);
  renderDirectory(list);
  renderRoute();
  renderReservations();
  renderPhotos();
  renderHistory();
  renderInbox();
  setupEvents();
  detectUserByIP().then(() => {
    fetchReservations();
    fetchScheduleMoves();
    fetchRemoteIssues().then(() => autoSyncLocalToServer());
  });
}

boot();
