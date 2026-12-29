const REPO_OWNER = "cybersweets";
const REPO_NAME = "shanghai-trip-map";
const INBOX_STORAGE_KEY = "shanghai_trip_mobile_inbox_v1";
const SHARED_DB_URL = "https://textdb.dev/api/data/shanghai_trip_inbox_cybersweets_2026";
const SHARED_RES_URL = "https://textdb.dev/api/data/shanghai_trip_reservations_cybersweets_2026";
const SHARED_SCHED_URL = "https://textdb.dev/api/data/shanghai_trip_schedule_cybersweets_2026";
const SHARED_EXP_URL = "https://textdb.dev/api/data/shanghai_trip_expenses_cybersweets_2026";
const SHARED_SAVED_URL = "https://textdb.dev/api/data/shanghai_trip_saved_spots_cybersweets_2026";
const SHARED_TODAY_PICKS_URL = "https://textdb.dev/api/data/shanghai_trip_today_picks_cybersweets_2026";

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
let meMarker = null;
let meWatchId = null;
let myPos = null;
let myHeading = null;
let compassStarted = false;
let activeCat = "all";
let activeDayFilter = null;
let tempRecIds = null;
let historyWhoFilter = "all";
let searchQuery = "";
let remoteIssues = [];
let sharedNtfyItems = [];
let reservationsList = [];
let scheduleMoves = {};
let expensesList = [];
let savedCustomPlaces = [];
let savedFavoriteIds = new Set();
const TODAY_PICKS_KEY = "shanghai_today_wishlist_v1";
let todayWishlistIds = new Set(JSON.parse(localStorage.getItem(TODAY_PICKS_KEY) || "[]"));

function saveTodayPicks() {
  localStorage.setItem(TODAY_PICKS_KEY, JSON.stringify(Array.from(todayWishlistIds)));
  updateTodayPicksPill();
}

async function fetchTodayPicks() {
  try {
    const res = await fetch(SHARED_TODAY_PICKS_URL, { cache: "no-store" });
    if (!res.ok) return;
    const text = await res.text();
    if (!text) return;
    const data = JSON.parse(text);
    const serverIds = Array.isArray(data?.picks) ? data.picks.map(Number).filter(Boolean) : [];
    todayWishlistIds = new Set(serverIds);
    saveTodayPicks();
    const list = getFilteredPlaces();
    renderMapMarkers(list);
    renderDirectory(list);
  } catch {}
}

async function syncTodayPickToServer(pid, shouldAdd, clearAll = false) {
  try {
    let serverIds = [];
    if (!clearAll) {
      const resGet = await fetch(SHARED_TODAY_PICKS_URL, { cache: "no-store" });
      if (resGet.ok) {
        const txt = await resGet.text();
        if (txt) {
          const d = JSON.parse(txt);
          if (Array.isArray(d?.picks)) serverIds = d.picks.map(Number).filter(Boolean);
        }
      }
    }
    const nextSet = clearAll ? new Set() : new Set(serverIds);
    if (!clearAll && pid != null) {
      if (shouldAdd) nextSet.add(pid);
      else nextSet.delete(pid);
    }
    const nextArr = Array.from(nextSet);
    const resPost = await fetch(SHARED_TODAY_PICKS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ picks: nextArr, updatedAt: new Date().toISOString() })
    });
    if (resPost.ok) {
      todayWishlistIds = nextSet;
      saveTodayPicks();
      const list = getFilteredPlaces();
      renderMapMarkers(list);
      renderDirectory(list);
      return true;
    }
  } catch {}
  return false;
}

function updateTodayPicksPill() {
  const pill = document.getElementById("pill-today-picks");
  if (pill) pill.textContent = `♥ 오늘 찜 (${todayWishlistIds.size})`;
  const mapBtn = document.getElementById("btn-only-picks");
  if (mapBtn) {
    mapBtn.textContent = activeCat === "today-picks" ? `♥ 찜만 보는 중 (${todayWishlistIds.size})` : `♥ 찜만 보기 (${todayWishlistIds.size})`;
    mapBtn.classList.toggle("active-picks", activeCat === "today-picks");
  }
}

window.toggleTodayPick = async (pid) => {
  const shouldAdd = !todayWishlistIds.has(pid);
  if (shouldAdd) {
    todayWishlistIds.add(pid);
    showToast("♥ 오늘 찜에 추가 & 서버 동기화 중...");
  } else {
    todayWishlistIds.delete(pid);
    showToast("오늘 찜에서 해제 & 동기화 중...");
  }
  saveTodayPicks();
  const list = getFilteredPlaces();
  renderMapMarkers(list);
  renderDirectory(list);
  const ok = await syncTodayPickToServer(pid, shouldAdd, false);
  if (ok) {
    showToast(shouldAdd ? "♥ 오늘 찜 저장 완료! (친구와 공유됨)" : "오늘 찜 해제 완료!");
  }
};

window.clearTodayPicks = async () => {
  todayWishlistIds.clear();
  saveTodayPicks();
  const list = getFilteredPlaces();
  renderMapMarkers(list);
  renderDirectory(list);
  await syncTodayPickToServer(null, false, true);
  showToast("오늘 찜 목록을 비웠어요");
};

window.copyTodayPicksText = async () => {
  const picks = DATA.places.filter((p) => todayWishlistIds.has(p.id));
  if (!picks.length) {
    showToast("찜한 장소가 없어요");
    return;
  }
  const lines = [`♥ 오늘 가고 싶은 곳 (${picks.length}곳)`, ""];
  picks.forEach((p, idx) => {
    const famous = FAMOUS_FOR_EN[p.id] ? ` · ${FAMOUS_FOR_EN[p.id]}` : "";
    lines.push(`${idx + 1}. #${p.id} ${p.name} (${p.area})`);
    lines.push(`   ${CAT_LABELS[p.cat] || p.cat} · ${p.sub}${famous}`);
    lines.push(`   ${p.zhName} / ${p.zhAddress}`);
  });
  const text = lines.join("\n");
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  showToast("오늘 찜 목록 텍스트 복사 완료! 톡/채팅에 바로 붙여넣으세요");
};

window.askAiAboutTodayPicks = () => {
  const picks = DATA.places.filter((p) => todayWishlistIds.has(p.id));
  if (!picks.length) {
    showToast("먼저 장소를 찜해주세요!");
    return;
  }
  const drawer = document.getElementById("fab-chat-drawer");
  if (drawer) drawer.classList.remove("hidden");
  handleAiAsk(`오늘 찜한 곳(${picks.map((p) => "#" + p.id).join(", ")}) 동선 순서랑 이동 방법 추천해줘`);
};
let candFilter = "all";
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
  "https://m.dianping.com/shopinfo/G6cfiFJXUPx61kTL": { pid: 55, label: "Dianping Bar/Café Spot (Huaihai / Julu)" },
  "https://www.instagram.com/reel/Dgzag1oCZtb/": { img: "assets/photos/ig_delivery.jpg", label: "Meituan (美团) Food Delivery Guide · 호텔 배달 팁" }
};

function resolveLinkSummary(url) {
  const base = (url || "").split("?")[0];
  const matched = DATA.places.find((p) => p.ig && p.ig.split("?")[0] === base);
  if (matched) {
    return { img: matched.img || "", label: `#${matched.id} ${matched.name} · ${matched.zhName}` };
  }
  const g = GUIDE_SUMMARIES[base];
  if (g) {
    const p = g.pid ? DATA.places.find((x) => x.id === g.pid) : null;
    return { img: g.img || p?.img || "", label: g.label };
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
  const expSel = document.getElementById("exp-who");
  if (expSel) expSel.value = detectedWho;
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
window.copyText = copyText;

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
      `From H1 JOYA Lujiazui: ${d1.km} km (약 ${d1.min}분 · ${d1.krwText}) · From H2 Hyatt Centric: ${d2.km} km (약 ${d2.min}분 · ${d2.krwText})`;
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

function wgs84ToGcj02(lat, lng) {
  if (lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271) return [lat, lng];
  const a = 6378245.0;
  const ee = 0.00669342162296594323;
  const tLat = (x, y) => {
    let r = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
    r += ((20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2) / 3;
    r += ((20 * Math.sin(y * Math.PI) + 40 * Math.sin((y / 3) * Math.PI)) * 2) / 3;
    r += ((160 * Math.sin((y / 12) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30)) * 2) / 3;
    return r;
  };
  const tLng = (x, y) => {
    let r = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
    r += ((20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2) / 3;
    r += ((20 * Math.sin(x * Math.PI) + 40 * Math.sin((x / 3) * Math.PI)) * 2) / 3;
    r += ((150 * Math.sin((x / 12) * Math.PI) + 300 * Math.sin((x / 30) * Math.PI)) * 2) / 3;
    return r;
  };
  let dLat = tLat(lng - 105, lat - 35);
  let dLng = tLng(lng - 105, lat - 35);
  const radLat = (lat / 180) * Math.PI;
  let magic = Math.sin(radLat);
  magic = 1 - ee * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180) / (((a * (1 - ee)) / (magic * sqrtMagic)) * Math.PI);
  dLng = (dLng * 180) / ((a / sqrtMagic) * Math.cos(radLat) * Math.PI);
  return [lat + dLat, lng + dLng];
}

function updateHeadingArrow(deg) {
  if (deg === null || deg === undefined || isNaN(deg)) return;
  myHeading = ((deg % 360) + 360) % 360;
  const cone = document.getElementById("me-cone");
  if (cone) {
    cone.style.opacity = "1";
    cone.style.transform = `rotate(${myHeading}deg)`;
  }
}

async function startCompass() {
  if (compassStarted) return;
  compassStarted = true;
  try {
    if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
      const perm = await DeviceOrientationEvent.requestPermission();
      if (perm !== "granted") return;
    }
    const handler = (e) => {
      if (typeof e.webkitCompassHeading === "number" && !isNaN(e.webkitCompassHeading)) {
        updateHeadingArrow(e.webkitCompassHeading);
      } else if (typeof e.alpha === "number" && e.alpha !== null) {
        updateHeadingArrow(360 - e.alpha);
      }
    };
    window.addEventListener("deviceorientationabsolute", handler, true);
    window.addEventListener("deviceorientation", handler, true);
  } catch {}
}

function startLiveLocation(centerOnFix = true) {
  startCompass();
  if (!navigator.geolocation) {
    showToast("GPS not supported in this browser");
    return;
  }
  const btn = document.getElementById("btn-locate-me");
  if (btn) btn.classList.add("active");
  if (meWatchId !== null) {
    if (centerOnFix && myPos && map) map.setView([myPos.lat, myPos.lng], 15, { animate: true });
    return;
  }
  let centered = false;
  meWatchId = navigator.geolocation.watchPosition(
    (pos) => {
      const [gLat, gLng] = wgs84ToGcj02(pos.coords.latitude, pos.coords.longitude);
      myPos = { lat: gLat, lng: gLng };
      if (!meMarker && map) {
        const icon = L.divIcon({
          className: "",
          html: `<div class="me-wrap"><svg id="me-cone" class="me-cone" viewBox="0 0 44 44" style="opacity:${myHeading !== null ? 1 : 0.75}"><defs><linearGradient id="cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#007AFF" stop-opacity="0"/><stop offset="100%" stop-color="#007AFF" stop-opacity="0.55"/></linearGradient></defs><path d="M22 22 L9 3 Q22 -1 35 3 Z" fill="url(#cg)"/><polygon points="22,2 18,9 26,9" fill="#007AFF"/></svg><div class="me-dot"></div></div>`,
          iconSize: [44, 44],
          iconAnchor: [22, 22]
        });
        meMarker = L.marker([gLat, gLng], { icon, zIndexOffset: 900 }).bindPopup("<b>My Live Location</b>").addTo(map);
        if (myHeading !== null) updateHeadingArrow(myHeading);
      } else if (meMarker) {
        meMarker.setLatLng([gLat, gLng]);
      }
      if (myHeading === null && typeof pos.coords.heading === "number" && !isNaN(pos.coords.heading)) {
        updateHeadingArrow(pos.coords.heading);
      }
      if (centerOnFix && !centered && map) {
        map.setView([gLat, gLng], 15, { animate: true });
        centered = true;
      }
    },
    () => {
      showToast("Please allow location permission");
      if (btn) btn.classList.remove("active");
      meWatchId = null;
    },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
  );
}

function initMap() {
  map = L.map("map", { zoomControl: true }).setView([31.2225, 121.448], 13);
  L.tileLayer("https://webrd0{s}.is.autonavi.com/appmaptile?lang=en&size=1&scale=1&style=8&x={x}&y={y}&z={z}", {
    subdomains: ["1", "2", "3", "4"],
    attribution: "&copy; AutoNavi",
    maxZoom: 18
  }).addTo(map);
  markersLayer = L.layerGroup().addTo(map);
}

const FAMOUS_FOR_EN = {
  10: "Historic 1920s villa courtyard & vintage PhotoWith self-studio (IG photo spot)",
  7: "Prada heritage mansion, art exhibition & upscale café (IG aesthetic architecture)",
  22: "Michelin 1-star French-Japanese fine dining inside Zhangyuan",
  37: "Signature floral jasmine & white-tea milk tea (viral Chinese tea brand)",
  2: "Modern Chinese niche perfume house with sculptural dark interior",
  13: "Signature ribbon-aesthetic Shanghai designer flagship at JC Plaza",
  14: "Curated luxury & trendy Chinese/K-beauty department store",
  50: "Michelin-recognized Peking duck & caviar duck skin with Bund view",
  12: "Curated Chinese indie designer fashion & lifestyle select house",
  8: "Avant-garde Chinese fashion, ceramics & homeware in a quiet lane",
  64: "Minimalist multi-brand designer boutique in Jing'an",
  72: "Chinese quiet-luxury cashmere & silk flagship at Plaza 66",
  69: "Iconic Hangzhou-born contemporary womenswear flagship",
  76: "Minimalist high-end sister label of JNBY (clean tailoring)",
  63: "Trendy multi-brand fashion & accessory park on Huaihai Rd",
  16: "Viral Chinese minimalist leather bags (cloud & dumpling silhouettes)",
  68: "Trendy streetwear & celebrity-favorite leather/denim jackets",
  58: "Viral massive youth streetwear & Y2K fashion megastore",
  17: "Edgy Chinese streetwear flagship in a historic Huaihai building",
  71: "Contemporary womenswear & accessories on Huaihai Rd",
  18: "Youth culture curated mall & LOOKNOW concept store",
  5: "Cult Chinese woody & tea-inspired niche perfume house in a garden villa",
  15: "Playful knitwear & denim flagship on Anfu Rd",
  9: "LEMAIRE's serene Shanghai flagship boutique on Wukang Rd",
  4: "Personalized souvenir fragrance & scent bar on Wukang Rd",
  1: "Atmospheric Chinese niche perfume house on Taiyuan Rd",
  77: "Custom perfume bottle & scent bar (Mat Kuro Atelier) + local niche scents"
};

function getNearbySkyOptions(todayStops) {
  if (!todayStops.length) return [];
  const todayIds = new Set(todayStops.map((p) => p.id));
  const xintiandiIds = new Set([3, 6, 26, 41, 61, 67]);
  return DATA.places
    .filter((p) => {
      if (p.cat !== "shop" || todayIds.has(p.id) || xintiandiIds.has(p.id)) return false;
      if ((p.area || "").toLowerCase().includes("xintiandi")) return false;
      const minDist = Math.min(...todayStops.map((t) => haversineKm(t.lat, t.lng, p.lat, p.lng)));
      return minDist <= 1.6;
    })
    .sort((a, b) => {
      const da = Math.min(...todayStops.map((t) => haversineKm(t.lat, t.lng, a.lat, a.lng)));
      const db = Math.min(...todayStops.map((t) => haversineKm(t.lat, t.lng, b.lat, b.lng)));
      return da - db;
    });
}

function getTodayDayIndex() {
  const now = new Date();
  const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const idx = TRIP_DAYS.findIndex((d) => d.date === key);
  return idx >= 0 ? idx : 0;
}

window.focusDayOnMap = (dIdx) => {
  activeCat = "today";
  activeDayFilter = dIdx;
  document.querySelectorAll("#filter-pills .pill").forEach((x) => x.classList.remove("active"));
  const tPill = document.getElementById("pill-today");
  if (tPill) {
    tPill.classList.add("active");
    tPill.textContent = `Route: ${RECOMMENDED_ROUTE[dIdx].day}`;
  }
  document.querySelector('.seg-btn[data-tab="explore"]').click();
  const list = getFilteredPlaces();
  renderMapMarkers(list);
  renderDirectory(list);
};

function getNearbyRecPlaces() {
  const ref = myPos || DATA.hotels[0];
  return [...DATA.places]
    .map((p) => ({ ...p, _km: haversineKm(ref.lat, ref.lng, p.lat, p.lng) }))
    .sort((a, b) => a._km - b._km)
    .slice(0, 8);
}

window.showTempPicksOnMap = (ids) => {
  tempRecIds = ids;
  activeCat = "nearby";
  activeDayFilter = null;
  document.querySelectorAll("#filter-pills .pill").forEach((x) => x.classList.remove("active"));
  const nPill = document.getElementById("pill-nearby");
  if (nPill) nPill.classList.add("active");
  document.querySelector('.seg-btn[data-tab="explore"]').click();
  const list = getFilteredPlaces();
  renderMapMarkers(list);
  renderDirectory(list);
  showToast("Showing temporary recommendations on map");
};

async function fetchSavedSpots() {
  try {
    const res = await fetch(SHARED_SAVED_URL, { cache: "no-store" });
    if (!res.ok) return;
    const text = await res.text();
    if (!text) return;
    const data = JSON.parse(text);
    savedCustomPlaces = Array.isArray(data?.customPlaces) ? data.customPlaces : [];
    savedFavoriteIds = new Set(Array.isArray(data?.favorites) ? data.favorites : []);
    savedCustomPlaces.forEach((cp) => {
      if (!DATA.places.some((p) => p.id === cp.id)) DATA.places.push(cp);
    });
    const list = getFilteredPlaces();
    renderMapMarkers(list);
    renderDirectory(list);
  } catch {}
}

async function persistSavedSpots() {
  try {
    const res = await fetch(SHARED_SAVED_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customPlaces: savedCustomPlaces, favorites: Array.from(savedFavoriteIds) })
    });
    return res.ok;
  } catch {
    return false;
  }
}

window.toggleFavoritePlace = async (id) => {
  if (savedFavoriteIds.has(id)) savedFavoriteIds.delete(id);
  else savedFavoriteIds.add(id);
  const list = getFilteredPlaces();
  renderDirectory(list);
  const ok = await persistSavedSpots();
  showToast(savedFavoriteIds.has(id) ? (ok ? "⭐ Saved for next time!" : "Saved locally") : "Removed from Saved");
};

function openSaveHereModal() {
  if (!myPos) {
    startLiveLocation(true);
    showToast("Getting your GPS location... tap ⭐ Save Here again once located!");
    return;
  }
  document.getElementById("sh-coords").textContent = `GPS: ${myPos.lat.toFixed(5)}, ${myPos.lng.toFixed(5)}`;
  document.getElementById("save-here-modal").classList.remove("hidden");
}

function getFilteredPlaces() {
  const q = searchQuery.trim().toLowerCase();
  if (activeCat === "today-picks") {
    const base = DATA.places.filter((p) => todayWishlistIds.has(p.id));
    if (!q) return base;
    return base.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.area.toLowerCase().includes(q) ||
        p.sub.toLowerCase().includes(q) ||
        p.zhName.toLowerCase().includes(q) ||
        p.zhAddress.toLowerCase().includes(q)
    );
  }
  if (activeCat === "saved") {
    const customIds = new Set(savedCustomPlaces.map((x) => x.id));
    const base = DATA.places.filter((p) => savedFavoriteIds.has(p.id) || customIds.has(p.id));
    if (!q) return base;
    return base.filter((p) => p.name.toLowerCase().includes(q) || p.area.toLowerCase().includes(q));
  }
function buildMapPopupHtml(p, opts = {}) {
  const { prefix = "", showPickToggle = false, isPick = false, distanceHtml = "" } = opts;
  const imgHtml = p.img
    ? `<img src="${p.img}" alt="${p.name}" style="width:100%;max-width:220px;height:116px;object-fit:cover;border-radius:8px;margin-bottom:6px;display:block" />`
    : "";
  const catText = `${CAT_LABELS[p.cat] || p.cat}${p.sub ? " · " + p.sub : ""}`;
  const famousHtml = FAMOUS_FOR_EN[p.id]
    ? `<div style="font-size:11px;color:#0369A1;margin:2px 0"><b>Famous for:</b> ${FAMOUS_FOR_EN[p.id]}</div>`
    : "";
  return `
    <div style="min-width:190px;max-width:230px">
      ${imgHtml}
      <b>${prefix}#${p.id} ${p.name}</b> <span style="color:#6E6E73">(${p.area})</span>
      <div style="font-size:11.5px;font-weight:600;color:#FF2D55;margin:2px 0">${catText}</div>
      ${famousHtml}
      <small style="display:block;margin-top:2px">${p.zhName}<br>${p.zhAddress}</small>
      ${distanceHtml ? `<small style="display:block;margin-top:2px">${distanceHtml}</small>` : ""}
      <div style="margin-top:6px;display:flex;gap:5px;flex-wrap:wrap">
        <button class="btn-sm primary" onclick="copyPlace(${p.id})">Copy CN</button>
        ${showPickToggle ? `<button class="btn-sm" onclick="toggleTodayPick(${p.id})">${isPick ? "♥ 해제" : "♡ 오늘찜"}</button>` : ""}
        ${p.ig ? `<a class="btn-sm" href="${p.ig}" target="_blank" rel="noopener">Link ↗</a>` : ""}
      </div>
    </div>`;
}

  if (activeCat === "today-picks") {
    const boundsPts = [];
    if (myPos) boundsPts.push([myPos.lat, myPos.lng]);

    list.forEach((p) => {
      const icon = L.divIcon({
        className: "",
        html: `<div class="lf-pin today-picked" style="background:#FF2D55">${p.id}</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15]
      });
      const h1 = DATA.hotels[0];
      const h2 = DATA.hotels[1];
      const d1 = taxiEstimate(haversineKm(h1.lat, h1.lng, p.lat, p.lng));
      const d2 = taxiEstimate(haversineKm(h2.lat, h2.lng, p.lat, p.lng));
      const distHtml = `H1: ${d1.km} km (약 ${d1.min}분 · ${d1.krwText}) · H2: ${d2.km} km (약 ${d2.min}분 · ${d2.krwText})`;
      L.marker([p.lat, p.lng], { icon, zIndexOffset: 500 })
        .bindPopup(buildMapPopupHtml(p, { prefix: "♥ 오늘 찜 · ", showPickToggle: true, isPick: true, distanceHtml: distHtml }))
        .addTo(markersLayer);
      boundsPts.push([p.lat, p.lng]);
    });
    if (boundsPts.length > 1) {
      L.polyline(boundsPts, { color: "#FF2D55", weight: 3, opacity: 0.8, dashArray: "6, 6" }).addTo(markersLayer);
    }
    if (boundsPts.length) {
      map.fitBounds(boundsPts, { padding: [36, 36] });
    }
    return;
  }

  if (activeCat === "nearby") {
    const base = tempRecIds
      ? tempRecIds.map((id) => DATA.places.find((p) => p.id === id)).filter(Boolean)
      : getNearbyRecPlaces();
    if (!q) return base;
    return base.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.area.toLowerCase().includes(q) ||
        p.sub.toLowerCase().includes(q) ||
        p.zhName.toLowerCase().includes(q) ||
        p.zhAddress.toLowerCase().includes(q)
    );
  }
function buildMapPopupHtml(p, opts = {}) {
  const { prefix = "", showPickToggle = false, isPick = false, distanceHtml = "" } = opts;
  const imgHtml = p.img
    ? `<img src="${p.img}" alt="${p.name}" style="width:100%;max-width:220px;height:116px;object-fit:cover;border-radius:8px;margin-bottom:6px;display:block" />`
    : "";
  const catText = `${CAT_LABELS[p.cat] || p.cat}${p.sub ? " · " + p.sub : ""}`;
  const famousHtml = FAMOUS_FOR_EN[p.id]
    ? `<div style="font-size:11px;color:#0369A1;margin:2px 0"><b>Famous for:</b> ${FAMOUS_FOR_EN[p.id]}</div>`
    : "";
  return `
    <div style="min-width:190px;max-width:230px">
      ${imgHtml}
      <b>${prefix}#${p.id} ${p.name}</b> <span style="color:#6E6E73">(${p.area})</span>
      <div style="font-size:11.5px;font-weight:600;color:#FF2D55;margin:2px 0">${catText}</div>
      ${famousHtml}
      <small style="display:block;margin-top:2px">${p.zhName}<br>${p.zhAddress}</small>
      ${distanceHtml ? `<small style="display:block;margin-top:2px">${distanceHtml}</small>` : ""}
      <div style="margin-top:6px;display:flex;gap:5px;flex-wrap:wrap">
        <button class="btn-sm primary" onclick="copyPlace(${p.id})">Copy CN</button>
        ${showPickToggle ? `<button class="btn-sm" onclick="toggleTodayPick(${p.id})">${isPick ? "♥ 해제" : "♡ 오늘찜"}</button>` : ""}
        ${p.ig ? `<a class="btn-sm" href="${p.ig}" target="_blank" rel="noopener">Link ↗</a>` : ""}
      </div>
    </div>`;
}

  if (activeCat === "today-picks") {
    const boundsPts = [];
    if (myPos) boundsPts.push([myPos.lat, myPos.lng]);

    list.forEach((p) => {
      const icon = L.divIcon({
        className: "",
        html: `<div class="lf-pin today-picked" style="background:#FF2D55">${p.id}</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15]
      });
      const h1 = DATA.hotels[0];
      const h2 = DATA.hotels[1];
      const d1 = taxiEstimate(haversineKm(h1.lat, h1.lng, p.lat, p.lng));
      const d2 = taxiEstimate(haversineKm(h2.lat, h2.lng, p.lat, p.lng));
      const distHtml = `H1: ${d1.km} km (약 ${d1.min}분 · ${d1.krwText}) · H2: ${d2.km} km (약 ${d2.min}분 · ${d2.krwText})`;
      L.marker([p.lat, p.lng], { icon, zIndexOffset: 500 })
        .bindPopup(buildMapPopupHtml(p, { prefix: "♥ 오늘 찜 · ", showPickToggle: true, isPick: true, distanceHtml: distHtml }))
        .addTo(markersLayer);
      boundsPts.push([p.lat, p.lng]);
    });
    if (boundsPts.length > 1) {
      L.polyline(boundsPts, { color: "#FF2D55", weight: 3, opacity: 0.8, dashArray: "6, 6" }).addTo(markersLayer);
    }
    if (boundsPts.length) {
      map.fitBounds(boundsPts, { padding: [36, 36] });
    }
    return;
  }

  if (activeCat === "nearby") {
    const recIds = new Set(list.map((p) => p.id));
    const ref = myPos || DATA.hotels[0];
    const boundsPts = [[ref.lat, ref.lng]];

    DATA.places.forEach((p) => {
      const isRec = recIds.has(p.id);
      const color = CAT_COLORS[p.cat];
      const icon = L.divIcon({
        className: "",
        html: `<div class="lf-pin ${p.overlap ? "overlap" : ""} ${isRec ? "temp-rec" : "dimmed"}" style="background:${color}">${p.id}</div>`,
        iconSize: isRec ? [28, 28] : [20, 20],
        iconAnchor: isRec ? [14, 14] : [10, 10]
      });
      const estRef = taxiEstimate(haversineKm(ref.lat, ref.lng, p.lat, p.lng));
      const refLbl = myPos ? "내 위치" : DATA.hotels[0].id;
      L.marker([p.lat, p.lng], { icon, zIndexOffset: isRec ? 450 : 10 })
        .bindPopup(
          `<b>${isRec ? "📍 Nearby Rec · " : ""}#${p.id} ${p.name}</b> (${p.area})<br><small>${p.zhName}<br>${p.zhAddress}</small>${FAMOUS_FOR_EN[p.id] ? `<br><small style="color:#0369A1"><b>Famous for:</b> ${FAMOUS_FOR_EN[p.id]}</small>` : ""}<br><small>${refLbl}에서 ${estRef.km} km (약 ${estRef.min}분 · ${estRef.krwText})</small><div style="margin-top:6px;display:flex;gap:6px"><button class="btn-sm primary" onclick="copyPlace(${p.id})">Copy CN</button>${p.ig ? `<a class="btn-sm" href="${p.ig}" target="_blank">Link ↗</a>` : ""}</div>`
        )
        .addTo(markersLayer);
      if (isRec) boundsPts.push([p.lat, p.lng]);
    });
    if (boundsPts.length > 1) {
      map.fitBounds(boundsPts, { padding: [36, 36] });
    }
    return;
  }

  if (activeCat === "today" && activeDayFilter !== null) {
    const dayObj = getEffectiveRoute()[activeDayFilter];
    const ordered = (dayObj?.stops || [])
      .map((s) => DATA.places.find((p) => p.id === s.id))
      .filter(Boolean);
    if (!q) return ordered;
    return ordered.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.area.toLowerCase().includes(q) ||
        p.sub.toLowerCase().includes(q) ||
        p.zhName.toLowerCase().includes(q) ||
        p.zhAddress.toLowerCase().includes(q)
    );
  }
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
      html: `<div class="lf-hotel-wrap"><div class="lf-hotel">${h.id} · ${h.id === "H1" ? "JOYA Lujiazui (12/25–29)" : "Hyatt Centric (12/29–1/1)"}</div><div class="lf-hotel-stem"></div><div class="lf-hotel-dot"></div></div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 5]
    });
    L.marker([h.lat, h.lng], { icon, zIndexOffset: 500 })
      .bindPopup(
        `<b>${h.id} · ${h.name}</b><br>${h.dates}<br><small>${h.zhName}<br>${h.zhAddress}</small><br><button class="btn-sm primary" style="margin-top:6px" onclick="copyHotel('${h.id}')">Copy CN</button>`
      )
      .addTo(markersLayer);
  });

function buildMapPopupHtml(p, opts = {}) {
  const { prefix = "", showPickToggle = false, isPick = false, distanceHtml = "" } = opts;
  const imgHtml = p.img
    ? `<img src="${p.img}" alt="${p.name}" style="width:100%;max-width:220px;height:116px;object-fit:cover;border-radius:8px;margin-bottom:6px;display:block" />`
    : "";
  const catText = `${CAT_LABELS[p.cat] || p.cat}${p.sub ? " · " + p.sub : ""}`;
  const famousHtml = FAMOUS_FOR_EN[p.id]
    ? `<div style="font-size:11px;color:#0369A1;margin:2px 0"><b>Famous for:</b> ${FAMOUS_FOR_EN[p.id]}</div>`
    : "";
  return `
    <div style="min-width:190px;max-width:230px">
      ${imgHtml}
      <b>${prefix}#${p.id} ${p.name}</b> <span style="color:#6E6E73">(${p.area})</span>
      <div style="font-size:11.5px;font-weight:600;color:#FF2D55;margin:2px 0">${catText}</div>
      ${famousHtml}
      <small style="display:block;margin-top:2px">${p.zhName}<br>${p.zhAddress}</small>
      ${distanceHtml ? `<small style="display:block;margin-top:2px">${distanceHtml}</small>` : ""}
      <div style="margin-top:6px;display:flex;gap:5px;flex-wrap:wrap">
        <button class="btn-sm primary" onclick="copyPlace(${p.id})">Copy CN</button>
        ${showPickToggle ? `<button class="btn-sm" onclick="toggleTodayPick(${p.id})">${isPick ? "♥ 해제" : "♡ 오늘찜"}</button>` : ""}
        ${p.ig ? `<a class="btn-sm" href="${p.ig}" target="_blank" rel="noopener">Link ↗</a>` : ""}
      </div>
    </div>`;
}

  if (activeCat === "today-picks") {
    const boundsPts = [];
    if (myPos) boundsPts.push([myPos.lat, myPos.lng]);

    list.forEach((p) => {
      const icon = L.divIcon({
        className: "",
        html: `<div class="lf-pin today-picked" style="background:#FF2D55">${p.id}</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15]
      });
      const h1 = DATA.hotels[0];
      const h2 = DATA.hotels[1];
      const d1 = taxiEstimate(haversineKm(h1.lat, h1.lng, p.lat, p.lng));
      const d2 = taxiEstimate(haversineKm(h2.lat, h2.lng, p.lat, p.lng));
      const distHtml = `H1: ${d1.km} km (약 ${d1.min}분 · ${d1.krwText}) · H2: ${d2.km} km (약 ${d2.min}분 · ${d2.krwText})`;
      L.marker([p.lat, p.lng], { icon, zIndexOffset: 500 })
        .bindPopup(buildMapPopupHtml(p, { prefix: "♥ 오늘 찜 · ", showPickToggle: true, isPick: true, distanceHtml: distHtml }))
        .addTo(markersLayer);
      boundsPts.push([p.lat, p.lng]);
    });
    if (boundsPts.length > 1) {
      L.polyline(boundsPts, { color: "#FF2D55", weight: 3, opacity: 0.8, dashArray: "6, 6" }).addTo(markersLayer);
    }
    if (boundsPts.length) {
      map.fitBounds(boundsPts, { padding: [36, 36] });
    }
    return;
  }

  if (activeCat === "nearby") {
    const recIds = new Set(list.map((p) => p.id));
    const ref = myPos || DATA.hotels[0];
    const boundsPts = [[ref.lat, ref.lng]];

    DATA.places.forEach((p) => {
      const isRec = recIds.has(p.id);
      const color = CAT_COLORS[p.cat];
      const icon = L.divIcon({
        className: "",
        html: `<div class="lf-pin ${p.overlap ? "overlap" : ""} ${isRec ? "temp-rec" : "dimmed"}" style="background:${color}">${p.id}</div>`,
        iconSize: isRec ? [28, 28] : [20, 20],
        iconAnchor: isRec ? [14, 14] : [10, 10]
      });
      const estRef = taxiEstimate(haversineKm(ref.lat, ref.lng, p.lat, p.lng));
      const refLbl = myPos ? "내 위치" : DATA.hotels[0].id;
      L.marker([p.lat, p.lng], { icon, zIndexOffset: isRec ? 450 : 10 })
        .bindPopup(
          `<b>${isRec ? "📍 Nearby Rec · " : ""}#${p.id} ${p.name}</b> (${p.area})<br><small>${p.zhName}<br>${p.zhAddress}</small>${FAMOUS_FOR_EN[p.id] ? `<br><small style="color:#0369A1"><b>Famous for:</b> ${FAMOUS_FOR_EN[p.id]}</small>` : ""}<br><small>${refLbl}에서 ${estRef.km} km (약 ${estRef.min}분 · ${estRef.krwText})</small><div style="margin-top:6px;display:flex;gap:6px"><button class="btn-sm primary" onclick="copyPlace(${p.id})">Copy CN</button>${p.ig ? `<a class="btn-sm" href="${p.ig}" target="_blank">Link ↗</a>` : ""}</div>`
        )
        .addTo(markersLayer);
      if (isRec) boundsPts.push([p.lat, p.lng]);
    });
    if (boundsPts.length > 1) {
      map.fitBounds(boundsPts, { padding: [36, 36] });
    }
    return;
  }

  if (activeCat === "today" && activeDayFilter !== null) {
    const dayObj = getEffectiveRoute()[activeDayFilter];
    const stepMap = new Map();
    const todayPlaces = [];
    (dayObj?.stops || []).forEach((s, idx) => {
      stepMap.set(s.id, idx + 1);
      const found = DATA.places.find((x) => x.id === s.id);
      if (found) todayPlaces.push(found);
    });
    const skyIds = new Set(getNearbySkyOptions(todayPlaces).map((p) => p.id));
    const baseHotel = activeDayFilter < 4 ? DATA.hotels[0] : DATA.hotels[1];
    const routePts = [[baseHotel.lat, baseHotel.lng]];

    DATA.places.forEach((p) => {
      const stepNum = stepMap.get(p.id);
      const isToday = Boolean(stepNum);
      const isSky = !isToday && skyIds.has(p.id);
      const color = CAT_COLORS[p.cat];
      const pinClass = isToday ? "" : isSky ? "sky" : "dimmed";
      const icon = L.divIcon({
        className: "",
        html: `<div class="lf-pin ${p.overlap ? "overlap" : ""} ${pinClass}" style="background:${color}">${isToday ? stepNum : p.id}</div>`,
        iconSize: isToday ? [26, 26] : isSky ? [24, 24] : [20, 20],
        iconAnchor: isToday ? [13, 13] : isSky ? [12, 12] : [10, 10]
      });
      const h1 = DATA.hotels[0];
      const h2 = DATA.hotels[1];
      const d1 = taxiEstimate(haversineKm(h1.lat, h1.lng, p.lat, p.lng));
      const d2 = taxiEstimate(haversineKm(h2.lat, h2.lng, p.lat, p.lng));
      L.marker([p.lat, p.lng], { icon, zIndexOffset: isToday ? 400 : isSky ? 250 : 10 })
        .bindPopup(
          `<b>${isToday ? `Step ${stepNum} · ` : isSky ? "Nearby Option · " : ""}#${p.id} ${p.name}</b> (${p.area})<br><small>${p.zhName}<br>${p.zhAddress}</small>${FAMOUS_FOR_EN[p.id] ? `<br><small style="color:#0369A1"><b>Famous for:</b> ${FAMOUS_FOR_EN[p.id]}</small>` : ""}<br><small>H1: ${d1.km} km (약 ${d1.min}분 · ${d1.krwText}) · H2: ${d2.km} km (약 ${d2.min}분 · ${d2.krwText})</small><div style="margin-top:6px;display:flex;gap:6px"><button class="btn-sm primary" onclick="copyPlace(${p.id})">Copy CN</button>${p.ig ? `<a class="btn-sm" href="${p.ig}" target="_blank">Link ↗</a>` : ""}</div>`
        )
        .addTo(markersLayer);
    });

    (dayObj?.stops || []).forEach((s) => {
      const p = DATA.places.find((x) => x.id === s.id);
      if (p) routePts.push([p.lat, p.lng]);
    });
    if (routePts.length > 1) {
      L.polyline(routePts, { color: "#007AFF", weight: 3, opacity: 0.75, dashArray: "6, 6" }).addTo(markersLayer);
      map.fitBounds(routePts, { padding: [36, 36] });
    }
    return;
  }

  list.forEach((p) => {
    const color = CAT_COLORS[p.cat];
    const isTodayPick = todayWishlistIds.has(p.id);
    const icon = L.divIcon({
      className: "",
      html: `<div class="lf-pin ${p.overlap ? "overlap" : ""} ${isTodayPick ? "today-picked" : ""}" style="background:${color}">${p.id}</div>`,
      iconSize: [26, 26],
      iconAnchor: [13, 13]
    });
    const h1 = DATA.hotels[0];
    const h2 = DATA.hotels[1];
    const d1 = taxiEstimate(haversineKm(h1.lat, h1.lng, p.lat, p.lng));
    const d2 = taxiEstimate(haversineKm(h2.lat, h2.lng, p.lat, p.lng));
    const distHtml = `H1: ${d1.km} km (약 ${d1.min}분 · ${d1.krwText}) · H2: ${d2.km} km (약 ${d2.min}분 · ${d2.krwText})`;
    L.marker([p.lat, p.lng], { icon, zIndexOffset: isTodayPick ? 500 : p.overlap ? 300 : 100 })
      .bindPopup(
        buildMapPopupHtml(p, {
          prefix: isTodayPick ? "♥ 오늘 찜 · " : "",
          showPickToggle: true,
          isPick: isTodayPick,
          distanceHtml: distHtml
        })
      )
      .addTo(markersLayer);
  });
}

function renderDirectory(list) {
  const h1 = DATA.hotels[0];
  const h2 = DATA.hotels[1];
  const el = document.getElementById("directory-list");
  if (!list.length) {
    el.innerHTML =
      activeCat === "today-picks"
        ? `<div class="muted" style="grid-column:1/-1;padding:18px;text-align:center">아직 오늘 찜한 곳이 없어요! <br>원하는 장소 카드를 <b>길게 누르거나</b> <b>♡ 오늘찜</b> 버튼을 누르면 색이 바뀌고 여기에 모아집니다.</div>`
        : `<div class="muted">No matching places found.</div>`;
    return;
  }
  const isTodayMode = activeCat === "today" && activeDayFilter !== null;
  const isTodayPicksMode = activeCat === "today-picks";
  const baseHotel = isTodayMode ? (activeDayFilter < 4 ? h1 : h2) : null;
  el.style.gridTemplateColumns = isTodayMode ? "1fr" : "";
  const picksBanner = isTodayPicksMode
    ? `<div style="grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;background:#FFF1F2;border:1.5px solid #FDA4AF;border-radius:12px;padding:10px 14px;margin-bottom:4px">
        <span style="font-weight:700;color:#E11D48">♥ 오늘 가고 싶은 곳 모아보기 (${list.length}곳)</span>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button class="btn-sm primary" onclick="copyTodayPicksText()">📋 텍스트 복사 (톡 공유)</button>
          <button class="btn-sm" onclick="askAiAboutTodayPicks()">💬 챗봇 동선짜기</button>
          <button class="btn-sm" onclick="clearTodayPicks()">전체 해제</button>
        </div>
      </div>`
    : "";
  el.innerHTML =
    picksBanner +
    list
      .map((p, idx) => {
        const isTodayPick = todayWishlistIds.has(p.id);
        const d1 = taxiEstimate(haversineKm(h1.lat, h1.lng, p.lat, p.lng));
        const d2 = taxiEstimate(haversineKm(h2.lat, h2.lng, p.lat, p.lng));
        let legHtml = "";
        if (isTodayMode) {
          const prev = idx === 0 ? baseHotel : list[idx - 1];
          const fromLbl = idx === 0 ? `${baseHotel.id} 출발` : `Step ${idx} → Step ${idx + 1}`;
          legHtml = `<div class="leg-conn" style="margin:2px 0">${fromLbl} · ${legEstimate(prev, p)}</div>`;
        }
        return `${legHtml}
      <div class="place-card ${p.overlap ? "overlap" : ""} ${isTodayPick ? "today-picked" : ""}" data-place-id="${p.id}">
        <div class="place-thumb">${p.img ? `<img src="${p.img}" alt="${p.name}" loading="lazy" />` : `<div class="thumb-tea">${p.zhName.split("(")[0]}<br><span style="font-size:9px;opacity:0.7">${p.cat === "shop" ? "Fashion" : "Milk Tea"}</span></div>`}</div>
        <div class="place-body">
          <div>
            <div class="place-head">
              ${isTodayMode ? `<span class="res-status ok" style="cursor:default">Step ${idx + 1}</span>` : ""}
              <span class="num-badge" style="background:${CAT_COLORS[p.cat]}">${p.id}</span>
              ${isTodayPick ? `<span class="today-pick-badge">♥ 오늘 찜</span>` : ""}
              ${byTagHtml(p.by)}
              ${p.overlapReason ? `<span class="dup-tag">${p.overlapReason}</span>` : ""}
              <span class="place-title">${p.name}</span>
            </div>
            <div class="place-sub">${p.sub} · ${p.area}</div>
            ${isTodayMode && FAMOUS_FOR_EN[p.id] ? `<div class="famous-line">Famous for (IG): ${FAMOUS_FOR_EN[p.id]}</div>` : ""}
            <div class="place-dist">H1 ${d1.km} km (약 ${d1.min}분 · ${d1.krwText}) · H2 ${d2.km} km (약 ${d2.min}분 · ${d2.krwText})</div>
            ${p.booking ? `<div><span class="book-pill">예약: ${p.booking}</span></div>` : ""}
          </div>
          <div class="place-zh">${p.zhName}<br>${p.zhAddress}</div>
          <div class="place-actions">
            <button class="btn-sm ${isTodayPick ? "today-pick-btn" : ""}" onclick="toggleTodayPick(${p.id})">${isTodayPick ? "♥ 오늘찜" : "♡ 오늘찜"}</button>
            <button class="btn-sm primary" onclick="copyPlace(${p.id})">Copy CN</button>
            <button class="btn-sm" onclick="taxiPlace(${p.id})">Taxi Card</button>
            <button class="btn-sm" onclick="openDayModal(${p.id})">Day</button>
            <button class="btn-sm" onclick="toggleFavoritePlace(${p.id})">${savedFavoriteIds.has(p.id) ? "★ Saved" : "☆ Save"}</button>
            ${p.ig ? `<a class="btn-sm" href="${p.ig}" target="_blank" rel="noopener">Link ↗</a>` : ""}
          </div>
        </div>
      </div>`;
      })
      .join("");

  if (isTodayMode) {
    const skyOpts = getNearbySkyOptions(list);
    if (skyOpts.length) {
      el.innerHTML += `<div style="font-size:15px;font-weight:700;margin:14px 0 4px;color:#0369A1;">Nearby Shopping &amp; Fragrance Options (Sky Blue · No Xintiandi)</div>`;
      el.innerHTML += skyOpts
        .map((p) => {
          const d1 = taxiEstimate(haversineKm(h1.lat, h1.lng, p.lat, p.lng));
          const d2 = taxiEstimate(haversineKm(h2.lat, h2.lng, p.lat, p.lng));
          return `
          <div class="place-card sky" data-place-id="${p.id}">
            <div class="place-thumb">${p.img ? `<img src="${p.img}" alt="${p.name}" loading="lazy" />` : `<div class="thumb-tea">${p.zhName.split("(")[0]}<br><span style="font-size:9px;opacity:0.7">Shop</span></div>`}</div>
            <div class="place-body">
              <div>
                <div class="place-head">
                  <span class="num-badge" style="background:#38BDF8;color:#0C4A6E">${p.id}</span>
                  ${byTagHtml(p.by)}
                  <span class="place-title">${p.name}</span>
                </div>
                <div class="place-sub">${p.sub} · ${p.area}</div>
                ${FAMOUS_FOR_EN[p.id] ? `<div class="famous-line">Famous for (IG): ${FAMOUS_FOR_EN[p.id]}</div>` : ""}
                <div class="place-dist">H1 ${d1.km} km (약 ${d1.min}분 · ${d1.krwText}) · H2 ${d2.km} km (약 ${d2.min}분 · ${d2.krwText})</div>
              </div>
              <div class="place-zh">${p.zhName}<br>${p.zhAddress}</div>
              <div class="place-actions">
                <button class="btn-sm primary" onclick="copyPlace(${p.id})">Copy CN</button>
                <button class="btn-sm" onclick="taxiPlace(${p.id})">Taxi Card</button>
                <button class="btn-sm" onclick="openDayModal(${p.id})">Day</button>
                ${p.ig ? `<a class="btn-sm" href="${p.ig}" target="_blank" rel="noopener">Link ↗</a>` : ""}
              </div>
            </div>
          </div>`;
        })
        .join("");
    }

    el.innerHTML += `
      <div class="hood-card">
        <div class="hood-title">Next Neighborhoods for Shopping &amp; Fragrance (After Jing'an · No Xintiandi)</div>
        <div class="hood-item"><b>1. Julu Rd &amp; Fumin Rd (巨鹿路 · 富民路)</b> — <i>Taxi ~5 min (1.1 km)</i><br>Indie designer boutiques &amp; homeware: <b>#12 LABELHOOD HOUSE</b>, <b>#8 Maison Dongliang</b></div>
        <div class="hood-item"><b>2. Huaihai Middle Rd (淮海中路)</b> — <i>Taxi ~7 min (1.6 km)</i><br>Bags, streetwear &amp; curated malls: <b>#16 Songmont</b>, <b>#68 SMFK</b>, <b>#58 BASEMENT FG</b>, <b>#17 MASONPRINCE</b>, <b>#18 TX · LOOKNOW</b></div>
        <div class="hood-item"><b>3. Anfu Rd &amp; Wukang Rd (安福路 · 武康路)</b> — <i>Taxi ~10 min (2.2 km)</i><br>Niche perfumes &amp; flagship boutiques: <b>#5 To Summer (观夏)</b>, <b>#15 Short Sentence</b>, <b>#9 LEMAIRE</b>, <b>#4 Fragrance Diary</b>, <b>#1 Melt Season</b></div>
      </div>`;
  }
}

const RECOMMENDED_ROUTE = [
  {
    day: "Day 1 · Dec 25",
    title: "Solo Arrival (Elin Only · Jen Arrives Late)",
    hotel: "H1 · JOYA Lujiazui",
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
    title: "09:00 Hotel Hair & Makeup · Bund & Lamb Skewers",
    hotel: "H1 · JOYA Lujiazui",
    customMorning: "09:00 · Hotel Hair & Makeup (Elin & Jen · Jen 예약 완료 ✓)",
    stops: [
      { id: 20, note: "After Hair & Makeup · Power Station of Art" },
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
    hotel: "H1 · JOYA Lujiazui",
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
    hotel: "H1 · JOYA Lujiazui",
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
    hotel: "H1 → H2 · Hyatt Centric (9.6 km · 약 10,000원)",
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
  const walkMin = Math.max(2, Math.round(driveKm * 14));
  if (walkMin <= 10) {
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

let activeResId = null;
let activeResStarred = false;

function openResActionModal(resId) {
  const r = reservationsList.find((x) => x.id === resId);
  if (!r) return;
  activeResId = resId;
  activeResStarred = !!r.starred;
  document.getElementById("rm-title").textContent = `${r.time ? r.time + " · " : ""}${r.title}`;
  const starBtn = document.getElementById("rm-star-btn");
  starBtn.textContent = activeResStarred ? "★ Starred (Tap to remove)" : "☆ Add Star";
  starBtn.className = activeResStarred ? "btn-primary" : "btn-secondary";
  document.getElementById("rm-owner").value = r.starOwner || (r.addedBy === "Jen" ? "J" : "E");
  document.getElementById("rm-bubble").value = r.bubbleMemo || "";
  document.getElementById("res-action-modal").classList.remove("hidden");
}

function setupLongPress() {
  let timer = null;
  let startX = 0;
  let startY = 0;
  const start = (e) => {
    if (e.target.closest("button, a, input, select, textarea")) return;
    const resCard = e.target.closest("[data-res-id]");
    const card = e.target.closest("[data-place-id]");
    if (!resCard && !card) return;
    const pt = e.touches ? e.touches[0] : e;
    startX = pt.clientX;
    startY = pt.clientY;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (navigator.vibrate) navigator.vibrate(15);
      if (resCard) openResActionModal(resCard.dataset.resId);
      else if (card) toggleTodayPick(Number(card.dataset.placeId));
    }, 420);
  };
  const move = (e) => {
    if (!timer) return;
    const pt = e.touches ? e.touches[0] : e;
    if (Math.hypot(pt.clientX - startX, pt.clientY - startY) > 12) {
      clearTimeout(timer);
      timer = null;
    }
  };
  const cancel = () => {
    clearTimeout(timer);
    timer = null;
  };
  document.addEventListener("touchstart", start, { passive: true });
  document.addEventListener("touchend", cancel);
  document.addEventListener("touchmove", move, { passive: true });
  document.addEventListener("touchcancel", cancel);
  document.addEventListener("mousedown", start);
  document.addEventListener("mouseup", cancel);
  document.addEventListener("mousemove", move);
  document.addEventListener("contextmenu", (e) => {
    const resCard = e.target.closest("[data-res-id]");
    const card = e.target.closest("[data-place-id]");
    if (resCard || card) {
      e.preventDefault();
      cancel();
      if (resCard) openResActionModal(resCard.dataset.resId);
      else if (card) toggleTodayPick(Number(card.dataset.placeId));
    }
  });
}

function renderRoute() {
  const el = document.getElementById("route-container");
  const effectiveRoute = getEffectiveRoute();
  el.innerHTML = effectiveRoute.map((d, dIdx) => {
    const baseHotel = dIdx < 4 ? DATA.hotels[0] : DATA.hotels[1];
    let stopsHtml = "";
    if (d.stops.length) {
      const parts = [];
      if (d.customMorning) {
        parts.push(`
          <div class="stop-row overlap">
            <div class="stop-left">
              <span class="by-tag by-j">J</span>
              <span class="res-status ok">✓ 09:00</span>
              <div class="stop-info">
                <div class="stop-name">${d.customMorning}</div>
                <div class="stop-meta">H1 JOYA Hotel Lujiazui 객실 출장</div>
              </div>
            </div>
          </div>`);
      }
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
                ${p.booking ? `<div><span class="book-pill">예약: ${p.booking}</span></div>` : ""}
                ${s.note ? `<div class="stop-note">${s.note}</div>` : ""}
              </div>
            </div>
            <div class="place-actions">
              <button class="btn-sm primary" onclick="copyPlace(${p.id})">Copy CN</button>
              <button class="btn-sm" onclick="taxiPlace(${p.id})">Taxi</button>
              <button class="btn-sm" onclick="openDayModal(${p.id})">Day</button>
              ${p.ig ? `<a class="btn-sm" href="${p.ig}" target="_blank" rel="noopener">Link ↗</a>` : ""}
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
          <div style="display:flex;gap:6px;align-items:center">
            <span class="day-hotel">${d.hotel}</span>
            ${d.stops.length ? `<button class="btn-sm primary" onclick="focusDayOnMap(${dIdx})">Show on Map</button>` : ""}
          </div>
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
        "https://m.dianping.com/shopinfo/G6cfiFJXUPx61kTL",
        "https://www.instagram.com/reel/Dgzag1oCZtb/"
      ])
  );
  const guideCard = `
    <div class="day-card">
      <div class="day-hdr">
        <div class="day-title">Delivery &amp; Travel Tip · 메이투안(美团) 배달</div>
        <span class="day-hotel">Pre-Trip Setup</span>
      </div>
      <div class="stop-row">
        <div class="stop-left">
          <div class="mini-thumb"><img src="assets/photos/ig_delivery.jpg" alt="Meituan Delivery" loading="lazy" /></div>
          <div class="stop-info">
            <div class="stop-name">상해 호텔 배달 시켜먹기 (메이투안 美团)</div>
            <div class="stop-meta">한국에서 앱 설치 + 휴대폰 인증 + H1/H2 호텔 중국어 주소 + 알리페이 미리 등록 · 가게 한자 복붙 주문 (로봇 없으면 로비 픽업존 설정)</div>
          </div>
        </div>
        <a class="btn-sm" href="https://www.instagram.com/reel/Dgzag1oCZtb/" target="_blank" rel="noopener">Link ↗</a>
      </div>
    </div>`;
  el.innerHTML = el.innerHTML + guideCard;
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

const CURR_TO_KRW = { KRW: 1, RMB: 195, SGD: 1050 };

function toKrw(amount, curr) {
  return Math.round((Number(amount) || 0) * (CURR_TO_KRW[curr] || 1));
}

async function fetchExpenses() {
  try {
    const res = await fetch(SHARED_EXP_URL, { cache: "no-store" });
    if (!res.ok) return;
    const text = await res.text();
    if (!text) return;
    const data = JSON.parse(text);
    expensesList = Array.isArray(data?.items) ? data.items : [];
    renderExpenses();
  } catch {}
}

async function saveExpenses(items) {
  try {
    const res = await fetch(SHARED_EXP_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items })
    });
    if (res.ok) {
      expensesList = items;
      renderExpenses();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

window.deleteExpense = async (id) => {
  const current = await fetch(SHARED_EXP_URL, { cache: "no-store" })
    .then((r) => r.json())
    .then((d) => (Array.isArray(d?.items) ? d.items : expensesList))
    .catch(() => expensesList);
  const ok = await saveExpenses(current.filter((x) => x.id !== id));
  if (ok) showToast("Expense removed");
};

function renderExpenses() {
  const sumEl = document.getElementById("expenses-summary");
  const listEl = document.getElementById("expenses-list");
  if (!sumEl || !listEl) return;

  let elinPaidKrw = 0;
  let jenPaidKrw = 0;
  let elinOwesJenKrw = 0;

  expensesList.forEach((x) => {
    const krw = toKrw(x.amount, x.curr);
    if (x.who === "Elin") elinPaidKrw += krw;
    else jenPaidKrw += krw;

    if (x.split === "half") {
      if (x.who === "Elin") elinOwesJenKrw -= krw / 2;
      else elinOwesJenKrw += krw / 2;
    } else if (x.split === "for_other") {
      if (x.who === "Elin") elinOwesJenKrw -= krw;
      else elinOwesJenKrw += krw;
    }
  });

  const net = Math.round(elinOwesJenKrw);
  let settleMain = "All Settled";
  let settleSub = "0원";
  if (net > 50) {
    settleMain = `Elin → Jen`;
    settleSub = `약 ${net.toLocaleString()}원 (~${Math.round(net / 195)} RMB)`;
  } else if (net < -50) {
    const abs = Math.abs(net);
    settleMain = `Jen → Elin`;
    settleSub = `약 ${abs.toLocaleString()}원 (~${Math.round(abs / 195)} RMB)`;
  }

  sumEl.innerHTML = `
    <div class="exp-stat">
      <div class="exp-stat-lbl">Elin 🇰🇷 Paid</div>
      <div class="exp-stat-val">₩${elinPaidKrw.toLocaleString()}</div>
      <div class="exp-stat-sub">~${Math.round(elinPaidKrw / 195).toLocaleString()} RMB</div>
    </div>
    <div class="exp-stat">
      <div class="exp-stat-lbl">Jen 🇸🇬 Paid</div>
      <div class="exp-stat-val">₩${jenPaidKrw.toLocaleString()}</div>
      <div class="exp-stat-sub">~${Math.round(jenPaidKrw / 195).toLocaleString()} RMB</div>
    </div>
    <div class="exp-stat highlight">
      <div class="exp-stat-lbl">Settlement (정산 결과)</div>
      <div class="exp-stat-val">${settleMain}</div>
      <div class="exp-stat-sub">${settleSub}</div>
    </div>`;

  if (!expensesList.length) {
    listEl.innerHTML = `<div class="muted">No expenses logged yet. Add what you paid above!</div>`;
    return;
  }

  const splitLabels = { half: "50/50", for_other: "100% Other", personal: "Personal" };
  listEl.innerHTML = expensesList
    .map((x) => {
      const krw = toKrw(x.amount, x.curr);
      const orig =
        x.curr === "KRW"
          ? `₩${Number(x.amount).toLocaleString()}`
          : x.curr === "SGD"
          ? `S$${Number(x.amount).toLocaleString()}`
          : `${Number(x.amount).toLocaleString()} RMB`;
      return `
      <div class="stop-row">
        <div class="stop-left">
          ${whoBadge(x.who)}
          <span class="res-cat-pill">${splitLabels[x.split] || "50/50"}</span>
          <div class="stop-info">
            <div class="stop-name">${x.title}</div>
            <div class="stop-meta">${x.date} · Paid ${orig} (약 ${krw.toLocaleString()}원)</div>
          </div>
        </div>
        <button class="btn-sm" onclick="deleteExpense('${x.id}')">✕</button>
      </div>`;
    })
    .join("");
}

function renderReservations() {
  const el = document.getElementById("reservations-container");
  if (!el) return;
  const bookable = DATA.places.filter((p) => p.booking);
  const guideHtml = bookable.length
    ? `<div class="day-card">
        <div class="day-hdr">
          <div class="day-title">Where to Book (예약처 정리)</div>
          <span class="day-hotel">${bookable.length} places</span>
        </div>
        <div class="day-stops">
          <div class="stop-row overlap">
            <div class="stop-left">
              <span class="res-cat-pill">Hair &amp; Makeup</span>
              <div class="stop-info">
                <div class="stop-name">상하이 왕홍 메이크업 / 헤메 (Hair &amp; Makeup)</div>
                <div><span class="book-pill">Trip.com / Klook / 마이리얼트립 ('상하이 왕홍 메이크업' 검색) · 또는 WeChat / 따종디엔핑(妆造·汉服照相)</span></div>
              </div>
            </div>
          </div>
          ${bookable
            .map(
              (p) => `
            <div class="stop-row">
              <div class="stop-left">
                <span class="num-badge" style="background:${CAT_COLORS[p.cat]}">${p.id}</span>
                ${byTagHtml(p.by)}
                <div class="stop-info">
                  <div class="stop-name">${p.name} <span class="muted-sm">· ${p.zhName}</span></div>
                  <div><span class="book-pill">${p.booking}</span></div>
                </div>
              </div>
              <button class="btn-sm primary" onclick="copyPlace(${p.id})">Copy CN</button>
            </div>`
            )
            .join("")}
        </div>
      </div>`
    : "";

  el.innerHTML = guideHtml + TRIP_DAYS.map((day) => {
    const dayItems = reservationsList
      .filter((r) => r.date === day.date)
      .sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99"));
    const rows = dayItems.length
      ? dayItems
          .map((r) => {
            const owner = r.starOwner || (r.addedBy === "Jen" ? "J" : "E");
            const starHtml = r.starred
              ? `<span class="star-badge">★ <span class="${owner === "J" ? "star-letter-j" : "star-letter-e"}">${owner}</span></span>`
              : "";
            const bubbleHtml = r.bubbleMemo
              ? `<div><span class="speech-bubble">💬 ${r.bubbleMemo}</span></div>`
              : "";
            return `
          <div class="stop-row ${r.starred ? "overlap" : ""}" data-res-id="${r.id}">
            <div class="stop-left">
              ${starHtml}
              <span class="res-cat-pill">${r.cat}</span>
              ${whoBadge(r.addedBy)}
              <div class="stop-info">
                <div class="stop-name">${r.time ? r.time + " · " : ""}${r.title}</div>
                ${r.note ? `<div class="stop-meta">${r.note}</div>` : ""}
                ${bubbleHtml}
              </div>
            </div>
            <div class="place-actions">
              <button class="btn-sm" onclick="openResActionModal('${r.id}')">★ / 💬</button>
              <button class="res-status ${r.status === "Confirmed" ? "ok" : "pending"}" onclick="toggleReservationStatus('${r.id}')">${r.status === "Confirmed" ? "✓ Confirmed" : "Pending"}</button>
              <button class="btn-sm" onclick="deleteReservation('${r.id}')">✕</button>
            </div>
          </div>`;
          })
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
        "https://m.dianping.com/shopinfo/G6cfiFJXUPx61kTL",
        "https://www.instagram.com/reel/Dgzag1oCZtb/"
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

const AI_KEY_STORAGE = "shanghai_gemini_api_key_v1";
const aiContext = { lastPlaces: [], lastArea: null };
const aiMessages = [
  {
    role: "bot",
    text: "Hi! Ask me anything about your 77 Shanghai spots — e.g. \"아우라 몇번이야?\", \"아우라 근처 카페 추천\", \"아우라랑 레이블후드 걸어갈 수 있어?\", \"오늘 일정 알려줘\", or \"향수 병 커스텀 어디야?\".",
    picks: []
  }
];

function renderAiChat() {
  const logs = [document.getElementById("ai-chat-log"), document.getElementById("fab-chat-log")].filter(Boolean);
  if (!logs.length) return;
  const html = aiMessages
    .map((m) => {
      const picksHtml = (m.picks || [])
        .map(
          (p) => `
        <div class="ai-rec-row">
          <div style="min-width:0">
            <div style="font-weight:700;font-size:12.5px">#${p.id} ${p.name} <span class="muted-sm">· ${p.area}</span></div>
            <div class="muted-sm">${p.distText || ""}${FAMOUS_FOR_EN[p.id] ? " · " + FAMOUS_FOR_EN[p.id] : ""}</div>
            <div class="muted-sm">${p.zhName} · ${p.zhAddress}</div>
          </div>
          <div style="display:flex;gap:4px;flex-shrink:0">
            <button class="btn-sm primary" onclick="copyPlace(${p.id})">Copy CN</button>
            <button class="btn-sm" onclick="taxiPlace(${p.id})">Taxi</button>
          </div>
        </div>`
        )
        .join("");
      const picksIds = (m.picks || []).map((p) => p.id);
      const showMapBtn = picksIds.length
        ? `<div style="margin-top:8px"><button type="button" class="btn-sm primary" onclick="showTempPicksOnMap(${JSON.stringify(picksIds)})">📍 Show These on Map (임시)</button></div>`
        : "";
      const formattedText = String(m.text || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
        .replace(/\n/g, "<br>");
      return `<div class="ai-msg ${m.role}">${formattedText}${picksHtml}${showMapBtn}</div>`;
    })
    .join("");
  logs.forEach((log) => {
    log.innerHTML = html;
    log.scrollTop = log.scrollHeight;
  });
}

const KO_ALIASES = {
  "아우라": "aura",
  "아틀리에": "aura",
  "커스텀": "custom",
  "관하": "to summer",
  "관샤": "to summer",
  "기미": "fragrance diary",
  "멜트": "melt season",
  "도큐": "documents",
  "르라보": "le labo",
  "비스트": "beast",
  "프라다": "prada",
  "미상": "prada",
  "동량": "dongliang",
  "르메르": "lemaire",
  "호둥": "ho tung",
  "레이블": "labelhood",
  "송몽": "songmont",
  "성용싱": "sheng yong xing",
  "베이징덕": "sheng yong xing",
  "후공관": "hu gong guan",
  "헌지우": "hen jiu",
  "양꼬치": "hen jiu",
  "게살": "crab",
  "리바이시에": "li bai xie",
  "차지": "chagee",
  "아마": "ah ma",
  "모리": "molly",
  "푸민": "fumin",
  "쥐루": "julu",
  "안푸": "anfu",
  "우캉": "wukang",
  "화이하이": "huaihai",
  "징안": "jing'an",
  "와이탄": "bund",
  "루자쭈이": "lujiazui",
  "신천지": "xintiandi",
  "헤드스파": "head spa"
};

function findMentionedPlaces(q) {
  const ql = q.toLowerCase();
  const stopWords = new Set([
    "몇번", "번호", "어디", "추천", "근처", "주변", "지금", "가게", "그거", "뭐야", "알려줘",
    "있어", "향수", "맛집", "쇼핑", "카페", "밀크티", "버블티", "식당", "저녁", "점심", "아침",
    "택시", "도보", "걸어", "가까워", "얼마", "동네", "오늘", "일정", "동선", "루트", "예약",
    "에서", "까지", "이랑", "하고", "빼고", "말고", "거기", "그곳", "방금", "아까", "여기",
    "near", "around", "recommend", "today", "route", "where", "what", "how", "far", "walk", "taxi"
  ]);
  const searchTerms = [];
  Object.entries(KO_ALIASES).forEach(([ko, en]) => {
    if (ql.includes(ko)) searchTerms.push(en);
  });
  // Also match explicit #ID like "#77" or "77번"
  const idMatches = [...ql.matchAll(/(?:#|번\s*|place\s*)(\d{1,2})\b|\b(\d{1,2})번/g)]
    .map((m) => Number(m[1] || m[2]))
    .filter((n) => n >= 1 && n <= DATA.places.length);

  const tokens = ql
    .replace(/[?.,!~]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !stopWords.has(t));

  const matched = [];
  idMatches.forEach((id) => {
    const p = DATA.places.find((x) => x.id === id);
    if (p && !matched.some((m) => m.id === p.id)) matched.push(p);
  });

  const allTerms = [...new Set([...searchTerms, ...tokens])];
  if (allTerms.length) {
    DATA.places.forEach((p) => {
      const hay = `${p.name} ${p.sub} ${p.area} ${p.zhName} ${p.zhAddress}`.toLowerCase();
      if (allTerms.some((t) => hay.includes(t)) && !matched.some((m) => m.id === p.id)) {
        matched.push(p);
      }
    });
  }
  return matched;
}

function localSmartAnswer(q) {
  const ql = q.toLowerCase();
  const isKo = /[가-힣]/.test(q);
  const hotel0 = DATA.hotels[0];
  let ref = myPos || hotel0;
  let refName = myPos ? (isKo ? "현재 위치" : "your location") : hotel0.id;

  const mentioned = findMentionedPlaces(q);
  const isFollowUpAnchor = /거기|그곳|그 주변|방금|아까|there|near it|around there|from there/.test(ql);
  const hasNearbyIntent = /근처|주변|가까운|주위에|near|around|nearby/.test(ql);
  const hasRecIntent = /추천|갈만한|뭐 먹|어디 갈|recommend|suggest|best/.test(ql);
  const hasDistIntent = /가까워|거리|얼마나|걸려|걸어|도보|택시비|택시로|how far|walk|distance|taxi fare/.test(ql);
  const hasNumberIntent = /몇\s*번|번호|number|#\?|어디야|어디에|주소/.test(ql);
  const hasPerfumeCustomIntent = /향수.*커스텀|커스텀.*향수|향수\s*병|custom.*perfume|perfume.*custom|bottle/.test(ql);
  const hasNeighborhoodIntent = /동네|지역|어디로\s*갈|neighborhood|district|area/.test(ql);
  const hasTodayIntent = /오늘|일정|동선|루트|스케줄|예약|헤메|다음\s*어디|today|route|schedule|next stop|reservation/.test(ql);

  let catFilter = null;
  let wantPerfumeOnly = false;
  if (/향수|perfume|scent|fragrance/.test(ql)) {
    wantPerfumeOnly = true;
    catFilter = "shop";
  } else if (/쇼핑|옷|편집샵|가방|소품|shop|boutique|mall/.test(ql)) {
    catFilter = "shop";
  } else if (/맛집|밥|식당|저녁|점심|아침|배고|먹을|food|dinner|lunch|eat|duck|crab|hotpot|훠궈|양꼬치|베이징덕/.test(ql)) {
    catFilter = "food";
  } else if (/밀크티|버블티|milk tea|tea|차지|아마수작|모리나이바이/.test(ql)) {
    catFilter = "tea";
  } else if (/카페|커피|cafe|coffee/.test(ql)) {
    catFilter = "cafe";
  } else if (/바|술|칵테일|와인|bar|drink/.test(ql)) {
    catFilter = "bar";
  }

  // Context anchor resolution: "거기 근처 카페" or "아우라 근처 맛집"
  if (isFollowUpAnchor && aiContext.lastPlaces.length) {
    const anchor = aiContext.lastPlaces[0];
    ref = { lat: anchor.lat, lng: anchor.lng };
    refName = `#${anchor.id} ${anchor.name}`;
  } else if ((hasNearbyIntent || hasRecIntent) && catFilter && mentioned.length) {
    const anchor = mentioned[0];
    ref = { lat: anchor.lat, lng: anchor.lng };
    refName = `#${anchor.id} ${anchor.name}`;
  }

  const withDist = (p) => {
    const km = haversineKm(ref.lat, ref.lng, p.lat, p.lng);
    const est = taxiEstimate(km);
    const walkMin = Math.max(1, Math.round(km * 14));
    const distText =
      km <= 1.0
        ? `${refName}에서 ${est.km} km (도보 약 ${walkMin}분)`
        : `${refName}에서 ${est.km} km (택시 약 ${est.min}분 · ${est.krwText})`;
    return { ...p, _km: km, _est: est, _walkMin: walkMin, distText };
  };

  const commit = (text, picks) => {
    const enriched = picks.map(withDist);
    if (enriched.length) aiContext.lastPlaces = enriched;
    return { text, picks: enriched };
  };

  // 0. Today's wishlist route optimization ("오늘 찜한 곳 동선")
  if (/찜한|오늘\s*찜/.test(ql)) {
    const picks = DATA.places.filter((p) => todayWishlistIds.has(p.id));
    if (!picks.length) {
      return {
        text: isKo ? "아직 오늘 찜한 장소가 없어요! 원하는 카드를 길게 누르거나 ♡ 오늘찜 버튼을 눌러 담아보세요." : "No places pinned yet! Long-press any card to pin it.",
        picks: []
      };
    }
    const remaining = [...picks];
    const ordered = [];
    let cur = myPos || DATA.hotels[getTodayDayIndex() < 4 ? 0 : 1];
    while (remaining.length) {
      remaining.sort((a, b) => haversineKm(cur.lat, cur.lng, a.lat, a.lng) - haversineKm(cur.lat, cur.lng, b.lat, b.lng));
      const next = remaining.shift();
      ordered.push(next);
      cur = next;
    }
    const lines = ordered.map((p, i) => {
      const prev = i === 0 ? (myPos || DATA.hotels[getTodayDayIndex() < 4 ? 0 : 1]) : ordered[i - 1];
      const km = haversineKm(prev.lat, prev.lng, p.lat, p.lng);
      const est = taxiEstimate(km);
      const walkMin = Math.max(1, Math.round(km * 14));
      const move = km <= 1.0 ? `도보 약 ${walkMin}분` : `택시 약 ${est.min}분 (${est.krwText})`;
      return `${i + 1}. #${p.id} ${p.name} (${p.area}) — ${move}`;
    });
    const msg = `**♥ 오늘 찜한 ${ordered.length}곳 추천 동선 순서** (${refName} 출발 기준):\n${lines.join("\n")}`;
    return commit(msg, ordered);
  }

  // 1. Pairwise distance / walking vs taxi question ("아우라랑 레이블후드 가까워?", "여기서 아우라 걸어갈 수 있어?")
  if (hasDistIntent && mentioned.length >= 2) {
    const a = mentioned[0];
    const b = mentioned[1];
    const km = haversineKm(a.lat, a.lng, b.lat, b.lng);
    const est = taxiEstimate(km);
    const walkMin = Math.max(1, Math.round(km * 14));
    const walkable = km <= 1.0;
    const msg = isKo
      ? `#${a.id} ${a.name} ↔ #${b.id} ${b.name} 거리는 **${est.km} km**입니다.\n${
          walkable
            ? `도보로 약 ${walkMin}분 거리라 충분히 걸어갈 수 있어요!`
            : `도보로는 약 ${walkMin}분으로 조금 멀어서 택시 추천드려요 (약 ${est.min}분 · ${est.krwText}).`
        }`
      : `#${a.id} ${a.name} ↔ #${b.id} ${b.name} is **${est.km} km** apart — ${
          walkable ? `about ${walkMin} min walk (easy walk!).` : `about ${est.min} min by taxi (${est.krwText}).`
        }`;
    return commit(msg, [a, b]);
  }

  if (hasDistIntent && mentioned.length === 1) {
    const p = withDist(mentioned[0]);
    const walkable = p._km <= 1.0;
    const msg = isKo
      ? `${refName}에서 #${p.id} ${p.name}까지는 **${p._est.km} km**입니다.\n${
          walkable
            ? `도보 약 ${p._walkMin}분 거리라 걸어서 이동 가능해요!`
            : `도보로는 약 ${p._walkMin}분 걸려서 택시 타시는 게 편해요 (약 ${p._est.min}분 · ${p._est.krwText}).`
        }`
      : `From ${refName} to #${p.id} ${p.name} is **${p._est.km} km** (${
          walkable ? `~${p._walkMin} min walk` : `~${p._est.min} min taxi · ${p._est.krwText}`
        }).`;
    return commit(msg, [p]);
  }

  // 2. Perfume bottle custom question
  if (hasPerfumeCustomIntent) {
    const customIds = [77, 4, 5, 1, 14];
    const picks = customIds.map((id) => DATA.places.find((p) => p.id === id)).filter(Boolean);
    const msg = isKo
      ? `상하이 향수 병 커스텀은 **#77 Aura Atelier (Mat Kuro)**(푸민루, 上海市静安区富民路271号)와 **#4 Fragrance Diary (气味日记)**(우캉루, 기념/선물용 커스텀) 2곳이 대표적이에요! 푸민루 쪽이면 #77 Aura Atelier에 들렀다가 바로 옆 #8 Dongliang, #12 LABELHOOD까지 묶어 보기 좋습니다.`
      : `For custom perfume bottles, check **#77 Aura Atelier (Mat Kuro)** on Fumin Rd and **#4 Fragrance Diary (气味日记)** on Wukang Rd. Nearby niche houses include #5 To Summer, #1 Melt Season, and #14 DOCUMENTS.`;
    return commit(msg, picks);
  }

  // 3. Today's schedule / reservations / next stop
  if (hasTodayIntent) {
    const dIdx = getTodayDayIndex();
    const dayObj = getEffectiveRoute()[dIdx];
    const stops = (dayObj?.stops || [])
      .map((s) => DATA.places.find((p) => p.id === s.id))
      .filter(Boolean);
    const stopSummary = stops.map((p, i) => `${i + 1}. #${p.id} ${p.name} (${p.area})`).join("\n");
    const extraNote =
      dIdx === 1
        ? isKo
          ? "\n💡 참고: 12/26 오전 9:00 호텔(조야 루자쭈이)에서 젠 & 엘린 헤메 예약이 잡혀 있어요."
          : "\n💡 Note: 9:00 AM Hair & Makeup at hotel (Joya Lujiazui) with Jen."
        : "";
    const msg = isKo
      ? `**${dayObj.day} — ${dayObj.title}** (숙소: ${dayObj.hotel})\n${stopSummary}${extraNote}`
      : `**${dayObj.day} — ${dayObj.title}** (${dayObj.hotel})\n${stopSummary}${extraNote}`;
    return commit(msg, stops.slice(0, 5));
  }

  // 4. Neighborhood recommendation ("동네 추천", "신천지 빼고 어디 갈까")
  if (hasNeighborhoodIntent && !mentioned.length) {
    const excludeXintiandi = /신천지\s*빼|no xintiandi|without xintiandi/i.test(ql);
    const targetIds = excludeXintiandi ? [77, 12, 8, 5, 1] : [77, 12, 5, 6, 14];
    const picks = targetIds.map((id) => DATA.places.find((p) => p.id === id)).filter(Boolean);
    const msg = isKo
      ? `${excludeXintiandi ? "신천지 제외하고 " : ""}지금 동선으로 묶기 좋은 핵심 동네 2곳 추천드려요:\n• **푸민루 · 쥐루루 (Fumin/Julu Rd)**: #77 Aura Atelier(커스텀 향수), #12 LABELHOOD, #8 Dongliang 등 감도 높은 편집샵 집중\n• **안푸루 · 우캉루 (Anfu/Wukang Rd)**: #5 To Summer, #1 Melt Season, #4 Fragrance Diary 등 니치 향수·카페 산책 코스`
      : `Top neighborhoods to explore${excludeXintiandi ? " (excluding Xintiandi)" : ""}:\n• **Fumin / Julu Rd**: #77 Aura Atelier, #12 LABELHOOD, #8 Dongliang\n• **Anfu / Wukang Rd**: #5 To Summer, #1 Melt Season, #4 Fragrance Diary`;
    return commit(msg, picks);
  }

  // 5. Direct place lookup ("아우라 몇번이야?", "성용싱 어디야?") — only when NOT asking for nearby category recs around it
  if (mentioned.length && !(catFilter && (hasNearbyIntent || hasRecIntent))) {
    const top = mentioned.slice(0, 5);
    const first = withDist(top[0]);
    const famous = FAMOUS_FOR_EN[first.id] ? ` (${FAMOUS_FOR_EN[first.id]})` : "";
    const msg = isKo
      ? hasNumberIntent
        ? `**#${first.id} ${first.name}** 입니다!${famous}\n위치: ${first.area} (${first.zhAddress}) · ${first.distText}. 아래 버튼으로 중국어 주소 복사나 택시 호출 바로 가능해요.`
        : `**#${first.id} ${first.name}** 정보입니다.${famous}\n위치: ${first.area} · ${first.distText}.`
      : `**#${first.id} ${first.name}** (${first.area})${famous} — ${first.distText}.`;
    return commit(msg, top);
  }

  // 6. Category / nearby / contextual recommendation
  let pool = [...DATA.places];
  if (/신천지\s*빼|no xintiandi|without xintiandi/i.test(ql)) {
    pool = pool.filter((p) => !(p.area || "").toLowerCase().includes("xintiandi"));
  }
  if (/헤이티\s*빼|헤이티\s*말고|no heytea/i.test(ql)) {
    pool = pool.filter((p) => !/heytea/i.test(p.name));
  }
  if (wantPerfumeOnly) {
    pool = pool.filter((p) => p.cat === "shop" && /fragrance|perfume|summer|melt|documents|le labo|beast|aura/i.test(p.name + " " + p.sub));
  } else if (catFilter) {
    pool = pool.filter((p) => p.cat === catFilter);
  }

  const ranked = pool
    .map(withDist)
    .filter((p) => p._km > 0.01) // exclude exact anchor itself when searching "near X"
    .sort((a, b) => a._km - b._km)
    .slice(0, 5);

  const catLabelKo = { shop: "쇼핑/편집샵", food: "맛집", tea: "밀크티", cafe: "카페", bar: "바" }[catFilter] || "장소";
  const summaryLines = ranked
    .map((p) => `• #${p.id} ${p.name} (${p.distText})${FAMOUS_FOR_EN[p.id] ? " — " + FAMOUS_FOR_EN[p.id] : ""}`)
    .join("\n");

  const msg = isKo
    ? `${refName} 기준으로 가까운 **${wantPerfumeOnly ? "향수 샵" : catLabelKo}** 추천 ${ranked.length}곳이에요:\n${summaryLines}`
    : `Top ${ranked.length} ${wantPerfumeOnly ? "perfume" : catFilter || ""} spots near ${refName}:\n${summaryLines}`;

  return commit(msg, ranked);
}

async function handleAiAsk(q) {
  aiMessages.push({ role: "user", text: q, picks: [] });
  renderAiChat();

  const apiKey = localStorage.getItem(AI_KEY_STORAGE) || "";
  if (apiKey) {
    aiMessages.push({ role: "bot", text: "Thinking...", picks: [] });
    renderAiChat();
    try {
      const dIdx = getTodayDayIndex();
      const ctx = {
        today: RECOMMENDED_ROUTE[dIdx],
        myPos,
        hotels: DATA.hotels,
        places: DATA.places.map((p) => ({
          id: p.id,
          name: p.name,
          sub: p.sub,
          area: p.area,
          cat: p.cat,
          zhName: p.zhName,
          zhAddress: p.zhAddress,
          famous: FAMOUS_FOR_EN[p.id] || ""
        }))
      };
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    text: `You are a concise Shanghai travel concierge for Elin & Jen. Answer in the user's language (Korean or English). Use the exact place IDs (#), Chinese names/addresses, and distances from this trip data:\n${JSON.stringify(ctx)}\n\nUser question: ${q}`
                  }
                ]
              }
            ]
          })
        }
      );
      const data = await res.json();
      const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      aiMessages.pop();
      if (reply) {
        aiMessages.push({ role: "bot", text: reply, picks: [] });
        renderAiChat();
        return;
      }
    } catch {
      aiMessages.pop();
    }
  }

  const ans = localSmartAnswer(q);
  aiMessages.push({ role: "bot", text: ans.text, picks: ans.picks });
  renderAiChat();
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
      if (activeCat === "today") {
        tempRecIds = null;
        activeDayFilter = getTodayDayIndex();
        p.textContent = `Today (${RECOMMENDED_ROUTE[activeDayFilter].day.split(" · ")[1]})`;
      } else if (activeCat === "nearby") {
        tempRecIds = null;
        activeDayFilter = null;
        startLiveLocation(false);
        const tPill = document.getElementById("pill-today");
        if (tPill) tPill.textContent = `Today (${RECOMMENDED_ROUTE[getTodayDayIndex()].day.split(" · ")[1]})`;
      } else {
        tempRecIds = null;
        activeDayFilter = null;
        const tPill = document.getElementById("pill-today");
        if (tPill) tPill.textContent = `Today (${RECOMMENDED_ROUTE[getTodayDayIndex()].day.split(" · ")[1]})`;
      }
      const list = getFilteredPlaces();
      renderMapMarkers(list);
      renderDirectory(list);
      updateTodayPicksPill();
    });
  });

  const onlyPicksBtn = document.getElementById("btn-only-picks");
  if (onlyPicksBtn) {
    onlyPicksBtn.addEventListener("click", () => {
      activeCat = activeCat === "today-picks" ? "all" : "today-picks";
      activeDayFilter = null;
      tempRecIds = null;
      document.querySelectorAll("#filter-pills .pill").forEach((x) => {
        x.classList.toggle("active", x.dataset.cat === activeCat);
      });
      updateTodayPicksPill();
      const list = getFilteredPlaces();
      renderMapMarkers(list);
      renderDirectory(list);
    });
  }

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
  const locBtn = document.getElementById("btn-locate-me");
  if (locBtn) locBtn.onclick = () => startLiveLocation(true);
  const saveHereBtn = document.getElementById("btn-save-here");
  if (saveHereBtn) saveHereBtn.onclick = () => openSaveHereModal();
  const shClose = document.getElementById("sh-close");
  const shBackdrop = document.getElementById("sh-backdrop");
  if (shClose) shClose.onclick = () => document.getElementById("save-here-modal").classList.add("hidden");
  if (shBackdrop) shBackdrop.onclick = () => document.getElementById("save-here-modal").classList.add("hidden");
  const shForm = document.getElementById("sh-form");
  if (shForm) {
    shForm.onsubmit = async (e) => {
      e.preventDefault();
      if (!myPos) return;
      const maxId = DATA.places.reduce((m, p) => Math.max(m, Number(p.id) || 0), 76);
      const newSpot = {
        id: maxId + 1,
        name: document.getElementById("sh-name").value.trim(),
        sub: document.getElementById("sh-note").value.trim() || "Saved GPS spot",
        area: "Saved Spot",
        cat: document.getElementById("sh-cat").value,
        overlap: false,
        by: detectedWho === "Jen" ? "J" : "E",
        lat: Number(myPos.lat.toFixed(6)),
        lng: Number(myPos.lng.toFixed(6)),
        img: "",
        ig: "",
        zhName: document.getElementById("sh-name").value.trim(),
        zhAddress: `GPS ${myPos.lat.toFixed(5)}, ${myPos.lng.toFixed(5)}`
      };
      savedCustomPlaces.push(newSpot);
      savedFavoriteIds.add(newSpot.id);
      DATA.places.push(newSpot);
      const ok = await persistSavedSpots();
      document.getElementById("save-here-modal").classList.add("hidden");
      shForm.reset();
      const list = getFilteredPlaces();
      renderMapMarkers(list);
      renderDirectory(list);
      showToast(ok ? "⭐ Saved this spot!" : "Saved locally");
    };
  }

  const keyBox = document.getElementById("ai-key-box");
  const keyBtn = document.getElementById("btn-ai-key");
  if (keyBtn && keyBox) {
    keyBtn.onclick = () => keyBox.classList.toggle("hidden");
  }
  const saveKeyBtn = document.getElementById("btn-save-ai-key");
  if (saveKeyBtn) {
    saveKeyBtn.onclick = () => {
      const val = document.getElementById("ai-gemini-key").value.trim();
      if (val) localStorage.setItem(AI_KEY_STORAGE, val);
      else localStorage.removeItem(AI_KEY_STORAGE);
      keyBox.classList.add("hidden");
      showToast(val ? "Gemini API Key saved!" : "Key cleared");
    };
  }
  document.querySelectorAll("#ai-quick-prompts .pill").forEach((btn) => {
    btn.onclick = () => handleAiAsk(btn.dataset.q);
  });
  const aiForm = document.getElementById("ai-chat-form");
  if (aiForm) {
    aiForm.onsubmit = (e) => {
      e.preventDefault();
      const inp = document.getElementById("ai-chat-input");
      const q = inp.value.trim();
      if (!q) return;
      inp.value = "";
      handleAiAsk(q);
    };
  }
  const fabBtn = document.getElementById("fab-chat-btn");
  const fabDrawer = document.getElementById("fab-chat-drawer");
  const fabClose = document.getElementById("fab-chat-close");
  if (fabBtn && fabDrawer) {
    fabBtn.onclick = () => fabDrawer.classList.toggle("hidden");
  }
  if (fabClose && fabDrawer) {
    fabClose.onclick = () => fabDrawer.classList.add("hidden");
  }
  document.querySelectorAll("#fab-quick-prompts .pill").forEach((btn) => {
    btn.onclick = () => handleAiAsk(btn.dataset.q);
  });
  const fabForm = document.getElementById("fab-chat-form");
  if (fabForm) {
    fabForm.onsubmit = (e) => {
      e.preventDefault();
      const inp = document.getElementById("fab-chat-input");
      const q = inp.value.trim();
      if (!q) return;
      inp.value = "";
      handleAiAsk(q);
    };
  }
  document.getElementById("rm-close").onclick = () =>
    document.getElementById("res-action-modal").classList.add("hidden");
  document.getElementById("rm-backdrop").onclick = () =>
    document.getElementById("res-action-modal").classList.add("hidden");
  document.getElementById("rm-star-btn").onclick = () => {
    activeResStarred = !activeResStarred;
    const starBtn = document.getElementById("rm-star-btn");
    starBtn.textContent = activeResStarred ? "★ Starred (Tap to remove)" : "☆ Add Star";
    starBtn.className = activeResStarred ? "btn-primary" : "btn-secondary";
  };
  document.getElementById("rm-save").onclick = async () => {
    if (!activeResId) return;
    const owner = document.getElementById("rm-owner").value;
    const bubble = document.getElementById("rm-bubble").value.trim();
    const current = await fetch(SHARED_RES_URL, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => (Array.isArray(d?.items) ? d.items : reservationsList))
      .catch(() => reservationsList);
    const updated = current.map((r) =>
      r.id === activeResId ? { ...r, starred: activeResStarred, starOwner: owner, bubbleMemo: bubble } : r
    );
    const ok = await saveReservations(updated);
    if (ok) {
      document.getElementById("res-action-modal").classList.add("hidden");
      showToast("Reservation note & star saved!");
    } else {
      showToast("Failed to save");
    }
  };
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

  document.getElementById("exp-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const item = {
      id: "exp_" + Date.now(),
      who: document.getElementById("exp-who").value,
      date: document.getElementById("exp-date").value,
      title: document.getElementById("exp-title").value.trim(),
      amount: Number(document.getElementById("exp-amount").value),
      curr: document.getElementById("exp-curr").value,
      split: document.getElementById("exp-split").value,
      createdAt: new Date().toISOString()
    };
    const current = await fetch(SHARED_EXP_URL, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => (Array.isArray(d?.items) ? d.items : expensesList))
      .catch(() => expensesList);
    const ok = await saveExpenses([item, ...current]);
    if (ok) {
      e.target.reset();
      document.getElementById("exp-who").value = detectedWho;
      showToast("Expense saved!");
    } else {
      showToast("Failed to save expense");
    }
  });

  document.getElementById("btn-refresh-exp").addEventListener("click", async () => {
    await fetchExpenses();
    showToast("Expenses refreshed!");
  });

  document.querySelectorAll("#cand-filter-pills .pill").forEach((p) => {
    p.addEventListener("click", () => {
      document.querySelectorAll("#cand-filter-pills .pill").forEach((x) => x.classList.remove("active"));
      p.classList.add("active");
      candFilter = p.dataset.cand;
      renderCandidates();
    });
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

const MAKEUP_20 = [
  { name: "1. 윤경 추천 샵/출장 (다음날 헤어 재예약)", img: "assets/photos/cand_m1.jpg", contact: "xX781294969", contactType: "WeChat", price: "출장 488~558위안 / 샵 258~298위안 / 헤어만 88위안 · 약 1.5~2시간", hygiene: false, badge: "★ 실력최강 · 재예약", note: "가격대 있어도 코쉐딩·립 찰떡이라 다음날 헤어만 또 예약 · 신천지 도보 700m (黄浦区普安路128号520室)", url: "https://www.instagram.com/p/DgMvXZ0yJEJ/" },
  { name: "2. 🦊 화려한 중녀st 쌤 (2번씩 직접 체험)", img: "assets/photos/cand_m2.jpg", contact: "isjx1998", contactType: "WeChat / IG", price: "호텔 출장 (문의) · 1인 약 1.5~2시간", hygiene: false, badge: "★ 2회 검증 · 개인지정", note: "파우더 얇게 여러 번=지속력 최고 · 쌍테+앙큼폭스 고양이상 장인 (레퍼런스 꼼꼼 체크)", url: "https://www.instagram.com/p/DfB9lWkxMHK/" },
  { name: "3. 🧚🏻 한국 무드st 쌤 (2번씩 직접 체험)", img: "assets/photos/cand_m3.jpg", contact: "honey_ovo_ping", contactType: "WeChat / XHS", price: "호텔 출장 (문의) · 1인 약 1.5~2시간", hygiene: false, badge: "★ 2회 검증 · 개인지정", note: "얇고 투명한 피부 표현 + 한국 인플루언서 무드 · 생리통 핫팩 챙겨줄 정도로 친절", url: "https://www.instagram.com/p/DfB9lWkxMHK/" },
  { name: "4. 방은미 추천 개인 쌤 (다음날 2인 재예약)", img: "assets/photos/cand_m4.jpg", contact: "@bangeunmi_ (팔로우 후 수동 DM)", contactType: "Instagram", price: "출장 2인 동시 (문의) · 약 2시간", hygiene: false, badge: "★ 실력극찬 · 재예약", note: "고정댓글: 자동DM X, 팔로우 후 먼저 DM 요청 · 앞머리 본드+흑채+쌍테+귀테이프 디테일 최강", url: "https://www.instagram.com/p/De0E8ktRG5Y/" },
  { name: "5. 여니 추천 한국 느낌 언니 (3일 내내 예약)", img: "assets/photos/cand_m5.jpg", contact: "@yeoniday (댓글 ❤️ 달면 자동 DM)", contactType: "Instagram", price: "출장 헤메 (문의) · 약 1.5~2시간", hygiene: false, badge: "★ 3일 연속", note: "3일 내내 공주놀이! 중국 쌤 중 유일하게 한국 감성을 정확히 알아준 아티스트", url: "https://www.instagram.com/p/DedWHKGJYl8/" },
  { name: "6. 연수 추천 위생 최상 출장 쌤", img: "assets/photos/cand_m6.jpg", contact: "qmr3838368", contactType: "WeChat", price: "약 6만원대 · 2시간 소요 (위챗 + 버튼으로 친구추가)", hygiene: true, badge: "✓ 위생검증 · #7 동일", note: "오시자마자 손부터 씻고 퍼프 전부 새 제품 + 버블 마스크 기초, 피부 트러블 0 (검색창 아닌 + 버튼으로 추가)", url: "https://www.instagram.com/p/DYwdcnXToKg/" },
  { name: "7. 미래 추천 브러쉬 청결 출장 쌤", img: "assets/photos/cand_m7.jpg", contact: "qmr3838368", contactType: "WeChat", price: "약 6만원대 (카카오페이 QR 가능 · 헤어 무료) · 2시간", hygiene: true, badge: "✓ 위생검증 · #6 동일", note: "자동DM 확인 완료! 하루 전 예약도 가능 · 브러쉬 깨끗+기초 탄탄+파우더 지속력 대박 (오전 일찍 예약 추천)", url: "https://www.instagram.com/p/DgW9nUAtQ09/" },
  { name: "8. 소아이미학 (小艾美学 · 다수 재추천)", img: "assets/photos/cand_m8.jpg", contact: "Xuchen959585", contactType: "WeChat", price: "일상 299위안 / 화려 369위안 · 2인 2~2.5시간", hygiene: false, badge: "★ 다수 강추", note: "인서·하디미·수민('두번해 세번해') 다수 추천 · 예약금 100위안 (단, 선생님 랜덤 배정)", url: "https://www.instagram.com/p/DfxFDXYzmps/" },
  { name: "9. 모하뉴 내돈내산 출장 언니", img: "assets/photos/cand_m9.jpg", contact: "xfkx99", contactType: "WeChat", price: "보증금 200위안 (시안별 상이) · 약 1.5~2시간", hygiene: false, badge: "★ 강추", note: "내돈내산 출장 헤메 대성공 후기", url: "https://www.instagram.com/p/DgsFQEBi2fP/" },
  { name: "10. 하디미 추천 도우인 출장 쌤", img: "assets/photos/cand_m10.jpg", contact: "Xuchen959585", contactType: "WeChat", price: "Tel: 19243040823 · 2인 2~2.5시간", hygiene: false, badge: "", note: "아침에 숙소에서 편하게 받는 도우인 헤메 대성공", url: "https://www.instagram.com/p/DXRT_PIj1w9/" },
  { name: "11. 규찮 추천 헤어 강점 출장 쌤 (소아이 스튜디오)", img: "assets/photos/cand_m11.jpg", contact: "@xiaoai_beauty_studio", contactType: "IG DM", price: "출장 헤메 · 약 1.5~2시간", hygiene: false, badge: "★ 헤어강추", note: "고정댓글 📌 @xiaoai_beauty_studio 인스타 DM 예약 · 수주 서치 후 헤어 실력 보고 선택해 대성공", url: "https://www.instagram.com/p/DhFMQTaowR9/" },
  { name: "12. 주소현 추천 50분 초고속 금손 쌤", img: "assets/photos/cand_m12.jpg", contact: "xuchen959584", contactType: "WeChat", price: "데일리 298 / 글래머러스 359위안 (할인코드 zjshhh) · 50분", hygiene: false, badge: "★ 50분 초고속", note: "고정댓글 위챗 ID 확인 완료! (할인코드 'zjshhh' 언급 시 10% 할인: 329→298 / 399→359위안)", url: "https://www.instagram.com/p/Del6HGBD1Sb/" },
  { name: "13. 인서 추천 출장 헤메 정리 릴스", img: "assets/photos/cand_m13.jpg", contact: "Xuchen959585", contactType: "WeChat", price: "일상 299 / 화려 369위안 · 2인 2~2.5시간", hygiene: false, badge: "", note: "인생 메컵 후기 · 헤어/메이크업 시안 따로 보내는 꿀팁", url: "https://www.instagram.com/p/DgZevCYyyIA/" },
  { name: "14. 이로영 상하이 헤메샵 (거거자다오)", img: "assets/photos/cand_m14.jpg", contact: "格格驾到化妆造型", contactType: "Dianping", price: "따종디엔핑 메세지 예약 · 약 1.5~2시간", hygiene: false, badge: "★ 또가고싶음", note: "따종디엔핑에서 '格格驾到化妆造型' 검색 후 메세지 예약 (와우뷰티 쇼핑 동선 추천)", url: "https://www.instagram.com/p/DbQPvgIinWO/" },
  { name: "15. viv 호주 여행객 호텔 출장 헤메 후기", img: "assets/photos/cand_m15.jpg", contact: "@eat_withviv (팔로우 후 DM 버튼)", contactType: "Instagram", price: "호텔 출장 · 약 1.5~2시간", hygiene: false, badge: "★ 실후기", note: "외국인 솔로 여행객 호텔 방 출장 메이크업 성공 후기", url: "https://www.instagram.com/p/DgzlFYmAgrl/" },
  { name: "16. 지예지예 메이크업 쌤 (沫子 Winnie)", img: "assets/photos/cand_m16.jpg", contact: "WuXueMei561130", contactType: "WeChat", price: "글래머러스 359위안 (예약금 100위안) · 1.5~2시간", hygiene: false, badge: "★ 실후기 · ID확인", note: "명함 확인 완료! WeChat: WuXueMei561130 / Tel: 18386366580 / IG: @shendu142857", url: "https://www.instagram.com/p/DgAhvD2S2od/" },
  { name: "17. 플리즈 중국 메이크업 실사 (⚠️ 선전 위치)", img: "assets/photos/cand_m17.jpg", contact: "17318089306", contactType: "WeChat (선전)", price: "09:00–19:00 (외 +100위안/h) · 1.5~2시간", hygiene: false, badge: "⚠️ 선전(상하이X)", note: "明明化妆造型工作室 (深圳市罗湖区庐山大厦B座20A) — 확인 결과 상하이가 아니라 선전(Shenzhen) 샵!", url: "https://www.instagram.com/p/DhCxXivxIKD/" },
  { name: "18. 샤오창란 (小苍兰 Xiaocanglan)", img: "assets/photos/cand_m18.jpg", contact: "xiaocanglan111", contactType: "Instagram", price: "치파오+헤메 체험 · 약 1.5~2시간", hygiene: false, badge: "", note: "헤메 맛집으로 유명한 치파오/왕홍 체험 샵", url: "https://www.instagram.com/p/DgfeLZxpf4N/" },
  { name: "19. 운지영 한푸사진관 (云栀影 · 예원)", img: "assets/photos/cand_m19.jpg", contact: "shanghai.pick", contactType: "Instagram", price: "치파오+헤메 · 약 1.5~2시간", hygiene: false, badge: "", note: "예원점 치파오걸즈 헤메+스냅 체험", url: "https://www.instagram.com/p/Dgwx4gMzsaj/" },
  { name: "20. GIANNA 추천 $60 호텔 출장 헤메 (@chu_yan_studio)", img: "assets/photos/cand_m20.jpg", contact: "@chu_yan_studio", contactType: "IG DM", price: "약 $60 (헤어+메이크업) · 약 1.5시간", hygiene: false, badge: "", note: "호텔 방으로 직접 방문 · @chu_yan_studio 인스타 DM 예약", url: "https://www.instagram.com/p/DgEVFSJNzT-/" },
  { name: "21. CY·초안미학 (CY初颜美学 · 한국어/영어 가능)", img: "assets/photos/cand_m21.jpg", contact: "yanyan929273", contactType: "WeChat", price: "스튜디오(푸동 세기대로) & 전지역 출장 · 1.5~2시간", hygiene: false, badge: "★ 한국어 소통", note: "한국어·영어·중국어 상담 가능 (H1 푸동 근처 스튜디오) · 명품 화장품 + 한국 재벌집 딸/도우인 스타일", url: "https://www.instagram.com/p/Da1nUEVv7z8/" },
  { name: "22. nstmty (징안 난징시루 9.6만 스튜디오)", img: "assets/photos/cand_m22.jpg", contact: "nstmty8", contactType: "WeChat", price: "스튜디오(징안) & 전지역 출장 · 1.5~2시간", hygiene: false, badge: "★ 9.6만 팔로워", note: "난징시루 대형 스튜디오 + 호텔 출장 · '상하이 중녀언니 st 헤메 대성공' 극찬", url: "https://www.instagram.com/p/Dg_2Nrchdhn/" },
  { name: "23. 95makeup (@makeup40052 · 헤어 기본포함)", img: "assets/photos/cand_m23.jpg", contact: "FYJ9518", contactType: "WeChat", price: "호텔 출장 (헤어스타일링 기본 포함) · Tel 18701819518", hygiene: false, badge: "★ 베스트댓글 원탑", note: "댓글 358개·좋아요 541개 '내가 본 것 중 원탑' · 데일리/도우인/한국/태국풍 다 가능", url: "https://www.instagram.com/p/DfwQK_nz1bs/" },
  { name: "24. ShanghaiMakeup Pony (@littlepony_lv)", img: "assets/photos/cand_m24.jpg", contact: "18916171170", contactType: "WeChat", price: "상하이 전지역 호텔 출장 · 약 1.5~2시간", hygiene: false, badge: "★ 신규발굴", note: "상하이 전지역 호텔 방 출장 메이크업 · WeChat 18916171170", url: "https://www.instagram.com/p/Dg4Yi3JymLj/" },
  { name: "25. 아티스트 세븐 Seven (@yangfangqin77)", img: "assets/photos/cand_m25.jpg", contact: "yfq20221109", contactType: "WeChat", price: "출장/스튜디오 (Tel 17521370706) · 약 1.5~2시간", hygiene: false, badge: "★ 신규발굴", note: "중국 현지 아티스트 직통 WeChat yfq20221109 · 깔끔한 아이·베이스 표현", url: "https://www.instagram.com/p/DhLAgxVEtHB/" }
];

const PHOTOGRAPHERS_10 = [
  { name: "1. 👩 KARI 재방문 와이탄 여성 작가", img: "assets/photos/cand_p2.jpg", contact: "Bbabai7", contactType: "WeChat", price: "1장 30위안 (10장+1 보너스 · 예약금 별도)", badge: "★ 1년만에 재방문", note: "예약제 필수 · 와이탄 촬영 · WeChat Bbabai7 (중국어 소통 권장)", url: "https://www.instagram.com/p/De9BmpQBUVu/" },
  { name: "2. 👩 Lia 리아 (@aynixil.1205 · 영어 가능)", img: "assets/photos/cand_p1.jpg", contact: "l-1xy25", contactType: "WeChat / IG DM", price: "1장 30위안 (보정 포함 · 18~22시)", badge: "★ 영어가능 · 강추", note: "WeChat l-1xy25 또는 @aynixil.1205 (2일 전 예약) · 와이탄 & 우캉 둘 다 가능 · 영어 잘함", url: "https://www.instagram.com/p/DgrNQkaSVTO/" },
  { name: "3. 다람지현 추천 와이탄 1등 작가 (영어 가능)", img: "assets/photos/cand_p4.jpg", contact: "@daramji_hyun (팔로우 후 DM 확인)", contactType: "Instagram", price: "와이탄 25위안 (47장 1,000위안) / 우캉 30위안", badge: "★ 47장 픽", note: "와이탄 2곳+동방명주 안내, 영어 소통 원활 · @daramji_hyun 댓글/DM", url: "https://www.instagram.com/p/DXeLLO3k4gh/" },
  { name: "4. 해피해일리 추천 와이탄 작가 (한국어 가능)", img: "assets/photos/cand_p5.jpg", contact: "@sisun_by_stella (팔로우 후 DM 확인)", contactType: "Instagram", price: "장당 결제 (구매 강요 X)", badge: "★ 강추", note: "하트시그널 우열 와이탄 스냅 작가 · 한국어 패치+포즈 티칭+A급 보정", url: "https://www.instagram.com/p/DgkBkttyqz_/" },
  { name: "5. 👩 Lia 리아 (와이탄 야경 실사 포트폴리오)", img: "assets/photos/cand_p3.jpg", contact: "l-1xy25", contactType: "WeChat / IG DM", price: "1장 30위안 (보정 포함)", badge: "", note: "WeChat l-1xy25 · @aynixil.1205 와이탄 밤 야경 실제 촬영본", url: "https://www.instagram.com/p/DfjnSSNSKk7/" },
  { name: "6. 👩 다은 추천 우캉멘션 정식 스냅 (NoPhotoshop)", img: "assets/photos/cand_p6.jpg", contact: "1528536675", contactType: "WeChat", price: "1장 30위안 (정식 매장 · 09~18시)", badge: "★ 단속걱정 X", note: "WeChat: 1528536675 (@jacksonliu0726) / SHIQI991005 (카톡 Seventeen1799) / 47585 (영어유창) · 兴国路408号 2F R4", url: "https://www.instagram.com/p/DfvxAvEBjC2/" },
  { name: "7. KARI 와이탄 스트릿 스냅 1탄", img: "assets/photos/cand_p7.jpg", contact: "Bbabai7", contactType: "WeChat", price: "1장 30위안 / 4장 100위안 (예약 문의)", badge: "", note: "고정댓글 확인 WeChat Bbabai7 · 동방명주 배경 와이탄 야경 인생샷", url: "https://www.instagram.com/p/DRqrlUjATzK/" },
  { name: "8. PhotoWith 셀프 스튜디오 (허동구거점)", img: "assets/photos/cand_p8.jpg", contact: "워크인/현장", contactType: "Walk-in", price: "인화+보정 패키지", badge: "", note: "#10 호둥구거 내 위치 · 실패 없는 빈티지 감성 스튜디오", url: "https://www.instagram.com/p/DaNeYmxTy8E/" },
  { name: "9. PhotoWith 셀프 스튜디오 (샹양난루점)", img: "assets/photos/cand_p9.jpg", contact: "워크인/현장", contactType: "Walk-in", price: "인화+보정 패키지", badge: "", note: "연예인·인플루언서 핫플 · 보정 후 즉시 인화", url: "https://www.instagram.com/p/DgM4iqozXnd/" },
  { name: "10. Kevin Photography (한국어 가능)", img: "assets/photos/cand_p10.jpg", contact: "2260028900", contactType: "WeChat", price: "1장 6천원대 (선택 구매)", badge: "", note: "우캉멘션·와이탄 · 한국어 소통 가능, 포즈 풀가이드", url: "https://www.instagram.com/p/DcJiLy3JEOh/" }
];

const APPS_AND_VPN = [
  { name: "VPN / eSIM (인스타·구글·카톡)", cat: "필수 통신", note: "한국 통신사 로밍 또는 홍콩/마카오 경유 여행자 eSIM(자동 VPN)을 쓰면 별도 VPN 없이 인스타·구글·유튜브·카톡 전부 바로 됨! 현지 와이파이/중국 유심 쓸 때만 LetsVPN·Astrill 등 유료 VPN 필수", links: [{ label: "LetsVPN App Store ↗", url: "https://apps.apple.com/kr/app/%E5%BF%AB%E8%BF%9Evpn/id1471102783?uo=4" }] },
  { name: "Alipay (알리페이 · 支付宝)", cat: "결제 · 택시 · 지하철", note: "현금 0원으로 결제 100% 가능 (트래블월렛/신용카드 등록, 200위안 초과 시 3% 수수료). 앱 내 DiDi 미니앱으로 택시 호출 & Metro QR로 지하철 탑승까지 한 번에 해결", links: [{ label: "Alipay App Store ↗", url: "https://apps.apple.com/kr/app/alipay-simplify-your-life/id333206289?uo=4" }] },
  { name: "WeChat (위챗 · 微信)", cat: "예약 · 줄서기 · 번역", note: "헤메/스냅/식당 예약 소통 필수 (위챗 내 자동 번역 기능). 헌지우이치엔(#28) 등 인기 맛집 원격 웨이팅 QR 스캔은 위챗으로만 가능", links: [{ label: "WeChat App Store ↗", url: "https://apps.apple.com/kr/app/wechat/id414478124?uo=4" }] },
  { name: "Amap (고덕지도 · 高德地图)", cat: "중국 네비/지도", note: "중국은 구글맵 위치가 어긋남! 영문판 지원, 이 웹사이트의 'Open in Amap' 또는 중국어 주소 복붙으로 길찾기·도보·택시 정확도 100%", links: [{ label: "AMap Global App Store ↗", url: "https://apps.apple.com/kr/app/amap-global/id461703208?uo=4" }] },
  { name: "DiDi (디디추싱 · 滴滴出行)", cat: "택시 호출", note: "알리페이 안 미니앱으로도 가능하지만 영문 전용 DiDi 앱을 받아두면 카드 결제·목적지 복붙이 더 편함 (상하이 30분 이동 약 1만원 수준)", links: [{ label: "DiDi Rider App Store ↗", url: "https://apps.apple.com/kr/app/didi-rider-%ED%95%A9%EB%A6%AC%EC%A0%81%EC%9D%B8-%EA%B0%80%EA%B2%A9%EC%9D%98-%ED%83%9D%EC%8B%9C-%EC%9D%B4%EC%9A%A9/id1362398401?uo=4" }] },
  { name: "Dianping (따종디엔핑 · 大众点评)", cat: "맛집 웨이팅 · 예약", note: "중국판 캐치테이블/망고플레이트. 미슐랭/인기 식당 실시간 웨이팅, 예약, 메뉴 사진 확인용", links: [{ label: "Dianping App Store ↗", url: "https://apps.apple.com/kr/app/%E5%A4%A7%E4%BC%97%E7%82%B9%E8%AF%84-%E5%90%83%E5%96%9D%E7%8E%A9%E4%B9%90%E6%8C%87%E5%8D%97/id351091731?uo=4" }] },
  { name: "Papago (파파고) & Trip.com", cat: "번역 · 호텔/티켓", note: "메뉴판 카메라 번역은 파파고, 호텔·기차표·헤드스파/디즈니/전시 티켓은 트립닷컴(한국어·원화 결제)", links: [{ label: "Papago App Store ↗", url: "https://apps.apple.com/kr/app/%EB%84%A4%EC%9D%B4%EB%B2%84-%ED%8C%8C%ED%8C%8C%EA%B3%A0-ai-%ED%86%B5%EB%B2%88%EC%97%AD/id1147874819?uo=4" }, { label: "Trip.com App Store ↗", url: "https://apps.apple.com/kr/app/trip-com-%ED%8A%B8%EB%A6%BD%EB%8B%B7%EC%BB%B4-%EC%97%AC%ED%96%89-%ED%95%A0%EC%9D%B8-%EC%98%88%EC%95%BD/id681752345?uo=4" }] },
  { name: "Meituan (메이투안 · 美团)", cat: "배달 · 지하철", note: "루나베리 망고·밀크티·야식 호텔 배달(배달비 0원~소액)은 메이투안, 지하철은 알리페이 QR로 간편 탑승", links: [{ label: "Meituan App Store ↗", url: "https://apps.apple.com/kr/app/meituan-%EB%8D%94-%EB%A7%9B%EC%9E%88%EA%B2%8C-%EB%8D%94-%EB%82%98%EC%9D%80-%EC%82%B6/id423084029?uo=4" }] }
];

const BOOKING_DINING = [
  { pid: 25, method: "대종디엔핑 / 위챗 예약 (E·J 공동픽 ★)", note: "와이탄 예원점 뷰 맛집 · 2인 세트 5만원대, 주말/저녁 사전예약 권장" },
  { pid: 22, method: "대종디엔핑 / 전화 예약", note: "장위안 미슐랭 1스타 프렌치·일식 · 사전 예약 필수" },
  { pid: 50, method: "대종디엔핑 / 위챗 사전예약 필수", note: "와이탄 미슐랭 베이징덕 · 창가석 예약 권장" },
  { pid: 52, method: "대종디엔핑 / 전화 사전예약 필수", note: "진닝루 프라이빗 룸 별장 홍샤오로우 (H2 근처)" },
  { pid: 26, method: "대종디엔핑 예약 가능", note: "신천지 미슐랭 가이드 베이징덕" },
  { pid: 28, method: "위챗 미니프로그램 원격 줄서기", note: "현장 대기 길어 출발 전 위챗으로 미리 번호표 뽑기 필수" },
  { pid: 46, method: "대종디엔핑 예약 또는 평일 13시 이후", note: "마늘롱샤 피크타임 대기 극악 · 시간대 피해 방문 추천" },
  { pid: 47, method: "사전 예약 권장 (특히 12/31 연말)", note: "와이탄 동방명주 뷰 럭셔리 베이징덕" },
  { pid: 53, method: "대종디엔핑 사전 예약 권장", note: "난징동루 지우장루 게살·털게 요리 (4.8★)" },
  { pid: 29, method: "사전 창가석 예약 추천", note: "에디션 호텔 루프탑/YONE 바 · 선셋·야경 시간대 예약" },
  { pid: 30, method: "워크인/사전 예약", note: "리젠트 5F 바 · 조용한 와이탄 야경 칵테일" },
  { pid: 54, method: "대종디엔핑 예약", note: "쥐루루 가든 비스트로 & 바 (4.8★)" },
  { pid: 55, method: "위챗 / 대종디엔핑 문의", note: "샹양북루 칵테일 바 (4.6★)" },
  { pid: 40, method: "인스타 @shang_hai_spa DM 또는 트립닷컴·와그·NOL", note: "H1 근처 1:1 프라이빗 헤드스파 · 저녁 마지막 타임 예약" }
];

const CLOTHES_SHOPS = [
  { pid: 58, tier: "가성비 · 2~6만원대", note: "100~300위안 · 중국판 브랜디멜빌, 3층 규모 Y2K·캐주얼·액세서리 성지" },
  { pid: 59, tier: "가성비 · 3~8만원대", note: "150~400위안 · 안푸루 핫플 원사이즈 하이틴 캐주얼" },
  { pid: 60, tier: "중저가 · 3~15만원대", note: "티셔츠 5~10만원대, 소품 수만원대 · H2(중산공원) 바로 옆 위위안루 서브컬처 편집숍" },
  { pid: 61, tier: "중가 · 7~40만원대", note: "티셔츠 7~15만원대, 아우터 20~40만원대 · 상하이 1세대 스트리트·스니커즈 편집숍 & 카페" },
  { pid: 62, tier: "중고가 · 6~30만원대", note: "상의 300~600위안, 아우터/팬츠 600~1,500위안 · 세련된 로컬 컨템포러리" },
  { pid: 17, tier: "중가 · 10~35만원대", note: "MASONPRINCE 화이하이루 플래그십 · 유니크한 스트릿웨어" },
  { pid: 18, tier: "중가 · 10~50만원대", note: "TX 화이하이 · LOOKNOW — MZ 트렌드 브랜드 총집합 큐레이션 몰" },
  { pid: 63, tier: "중가 · 10~50만원대", note: "LOOKNOW PARK · 샹양공원 통창 뷰 1~3층, 의류+젤리캣/소품+카페" },
  { pid: 11, tier: "중가 · 10~40만원대", note: "RENATHING · 스촨중루 감각적 로컬 쇼룸" },
  { pid: 66, tier: "현지 · 10~50만원대", note: "RANDOMEVENT · H2 근처 위위안루 1385호 대표 중국 스트리트 (아우터 20~50만원대)" },
  { pid: 67, tier: "현지 · 16~40만원대", note: "ROARINGWILD · 신천지 인피니투스점 · 구조적 미니멀 테크 어반 중국 브랜드" },
  { pid: 71, tier: "현지 · 15~50만원대", note: "MITHWORLD · 컬러풀한 패턴·실용적 중국 컨템포러리 (자켓/코트 20~50만원대)" },
  { pid: 69, tier: "현지 · 20~50만원대", note: "JNBY (江南布衣) · 징안 케리센터 · 해체주의·아티스틱 대표 중국 디자이너 브랜드" },
  { pid: 70, tier: "현지 · 20~50만원대", note: "MARKGONG · 파슨스 출신 중국 여성복 핫 디자이너 (팬츠·블레이저 20~50만원대)" },
  { pid: 68, tier: "현지 · 20~60만원대+", note: "SMFK · 화이하이중루 856호 · 별 시그니처 중국 프리미엄 스트리트" },
  { pid: 15, tier: "중고가 · 15~50만원대", note: "Short Sentence · 안푸루 니트·데님 인기 브랜드" },
  { pid: 64, tier: "중고가 · 15~60만원대", note: "XC273 · 징안구 미니멀 디자이너 편집숍 (매장 내 연못 포토존)" },
  { pid: 8, tier: "중고가 · 15~60만원대", note: "Maison Dongliang · 푸민루 디자이너 의류 & 홈 편집숍" },
  { pid: 12, tier: "중고가 · 15~70만원대", note: "LABELHOOD HOUSE ★ · 쥐루루 중국 인디 디자이너 대표 편집숍" },
  { pid: 65, tier: "고가 · 10~60만원대+", note: "티 500~800위안, 아우터 1,000~3,000위안+ · 곰인형 탈부착 시그니처 스트리트" },
  { pid: 13, tier: "디자이너 · 30~120만원대", note: "SHUSHU/TONG · JC Plaza 걸리시·하이엔드 디자이너 플래그십" },
  { pid: 76, tier: "소재최상 · 20~80만원대", note: "LESS · JNBY 하이엔드 미니멀 여성복 · 울·실크 등 소재 탄탄한 커리어우먼 룩" },
  { pid: 72, tier: "소재최상 · 30~180만원대+", note: "ICICLE (之禾) · 천연 캐시미어·울·실크 미니멀리즘 대표 명품 (플라자66 입점)" },
  { pid: 73, tier: "소재최상 · 30~300만원대+", note: "1436 / ERDOS · 동핑루 부티크 · 직경 14마이크론 최상급 베이비 캐시미어 전문" },
  { pid: 74, tier: "소재최상 · 65~200만원대+", note: "UMA WANG · 푸싱시루 299호 메종 · 실크·울 텍스처가 압권인 세계적 중국 디자이너" },
  { pid: 75, tier: "소재최상 · 100만원대+", note: "SHANG XIA (上下) · 에르메스 그룹 런칭 최상위 캐시미어·실크 하우스 (100년 건물 플래그십)" },
  { pid: 9, tier: "하이엔드 · 50~200만원대+", note: "LEMAIRE · 우캉루 플래그십 부티크" }
];

function renderCandidates() {
  const el = document.getElementById("candidates-container");
  if (!el) return;
  const sections = [];

  if (candFilter === "all" || candFilter === "makeup") {
    sections.push(`
      <div class="day-card">
        <div class="day-hdr">
          <div class="day-title">Hair &amp; Makeup (25 Verified · Repeat &amp; Hygiene First)</div>
          <span class="day-hotel">Click WeChat to Copy</span>
        </div>
        <div class="tip-box">
          <b>실패 안 하는 4가지 핵심 팁 (재예약·10회+ 경험자 공통):</b><br>
          1) <b>헤어/메이크업 시안 따로</b> 보내기 + <i>"베이스 얇게(轻薄一点), 블러셔 연하게(淡一点)"</i> 미리 요청<br>
          2) 업체 랜덤 배정(복불복)보다 <b>개인 아티스트 지정</b>(#1~#5)이 실패 확률이 가장 낮음<br>
          3) <b>위생</b>: 개인 일회용 퍼프·면봉 챙기거나 위챗으로 새 퍼프 요청 (✓ 위생검증 #6·#7 추천)<br>
          4) <b>스냅</b>: 우캉멘션·와이탄은 단속 있어 <b>길거리 호객 대신 사전 예약</b> + 구매 강요 없는 작가 선택<br>
          5) <b>샤오홍슈 아이돌/청담 스타일</b>: <b>SHISPACE 舍作</b> (<code>静安区康定路360号</code> · 1,388~1,580위안+, 2~2.5시간, 상하이판 제니하우스 · 따종디엔핑 예약) 또는 샤오홍슈에서 <code>上海韩系爱豆妆</code> · <code>上海清透妆造</code> 검색!
        </div>
        <div class="cand-grid">
          ${MAKEUP_20.map(
            (m) => `
            <div class="cand-card">
              <div class="cand-thumb"><img src="${m.img}" alt="${m.name}" loading="lazy" /></div>
              <div class="cand-body">
                <div>
                  <div class="cand-top">
                    <div class="cand-title">${m.name}</div>
                    ${m.badge ? `<span class="${m.hygiene ? "hygiene-pill" : "repeat-pill"}">${m.badge}</span>` : ""}
                  </div>
                  <div class="cand-sub">${m.price} ${m.contact ? `· ${m.contactType}: <b>${m.contact}</b>` : ""}</div>
                  <div class="cand-note" style="margin-top:4px">${m.note}</div>
                </div>
                <div class="place-actions">
                  ${m.contact && !m.contact.includes("DM") && !m.contact.includes(" ") && !m.contact.includes("후기") ? `<button class="btn-sm primary" onclick="copyText('${m.contact}', 'Copied ID: ${m.contact}')">Copy ID</button>` : ""}
                  <a class="btn-sm" href="${m.url}" target="_blank" rel="noopener">Reel ↗</a>
                </div>
              </div>
            </div>`
          ).join("")}
        </div>
      </div>`);
  }

  if (candFilter === "all" || candFilter === "photo") {
    sections.push(`
      <div class="day-card">
        <div class="day-hdr">
          <div class="day-title">Photographers &amp; Snap Studios (10)</div>
          <span class="day-hotel">Bund · Wukang · PhotoWith</span>
        </div>
        <div class="cand-grid">
          ${PHOTOGRAPHERS_10.map(
            (ph) => `
            <div class="cand-card">
              <div class="cand-thumb"><img src="${ph.img}" alt="${ph.name}" loading="lazy" /></div>
              <div class="cand-body">
                <div>
                  <div class="cand-top">
                    <div class="cand-title">${ph.name}</div>
                    ${ph.badge ? `<span class="repeat-pill">${ph.badge}</span>` : ""}
                  </div>
                  <div class="cand-sub">${ph.price} · ${ph.contact}</div>
                  <div class="cand-note" style="margin-top:4px">${ph.note}</div>
                </div>
                <div class="place-actions">
                  ${ph.contact && !ph.contact.includes(" ") && !ph.contact.includes("/") ? `<button class="btn-sm primary" onclick="copyText('${ph.contact}', 'Copied ID: ${ph.contact}')">Copy ID</button>` : ""}
                  <a class="btn-sm" href="${ph.url}" target="_blank" rel="noopener">Link ↗</a>
                </div>
              </div>
            </div>`
          ).join("")}
        </div>
      </div>`);
  }

  if (candFilter === "all" || candFilter === "apps") {
    sections.push(`
      <div class="day-card">
        <div class="day-hdr">
          <div class="day-title">중국 입국 심사 &amp; 알리페이 출국 전 필수 세팅</div>
          <span class="day-hotel">D-Day 전 한국에서 완료</span>
        </div>
        <div class="tip-box" style="margin-bottom:0">
          <b>1. 무비자 &amp; 온라인 전자입국신고서 (출국 1~3일 전 작성 → QR 캡처):</b><br>
          • 한국 일반 여권 <b>30일 무비자</b> (여권 잔여 유효기간 6개월 이상 권장, 귀국 항공권·H1/H2 호텔 바우처 캡처)<br>
          • <b>전자입국신고서(Arrival Card)</b>: <b>알리페이 또는 위챗 검색창</b>에 <code>12367</code> 또는 <code>NIA</code> 검색 → 한국어 선택 후 여권·항공편·H1 주소 입력 → <b>발급된 QR코드 캡처</b> (공항 심사대 바로 통과)<br><br>
          <b>2. 알리페이(Alipay) 출국 전 반드시 해야 할 3가지:</b><br>
          • <b>① 여권 실명인증</b>: <code>Me → 톱니바퀴 → Account and Security → Identity Info</code>에서 여권 스캔+얼굴 인증 <i>(현지에서 하면 오류 잦음!)</i><br>
          • <b>② 카드 등록</b>: <code>Bank Cards</code>에 트래블로그/트래블월렛/해외겸용 카드 등록 (200위안 이하 수수료 면제, 초과 시 3%)<br>
          • <b>③ 상하이 교통카드 활성화</b>: 메인 <code>Transport(出行)</code> → 도시 <b>Shanghai</b> 선택 → <code>Metro / Bus</code> → <code>Agree and obtain card</code>로 QR 생성 확인! (타고 내릴 때 <b>같은 QR</b> 스캔)
        </div>
      </div>
      <div class="day-card">
        <div class="day-hdr">
          <div class="day-title">Essential Shanghai Apps &amp; VPN / eSIM</div>
          <span class="day-hotel">Install Before Departure</span>
        </div>
        <div class="cand-grid">
          ${APPS_AND_VPN.map(
            (a) => `
            <div class="cand-card">
              <div class="cand-body">
                <div>
                  <div class="cand-title">${a.name}</div>
                  <div class="cand-sub">${a.cat}</div>
                  <div class="cand-note" style="margin-top:4px">${a.note}</div>
                </div>
                ${a.links?.length ? `<div class="place-actions">${a.links.map((l) => `<a class="btn-sm primary" href="${l.url}" target="_blank" rel="noopener">${l.label}</a>`).join("")}</div>` : ""}
              </div>
            </div>`
          ).join("")}
        </div>
      </div>`);
  }

  if (candFilter === "all" || candFilter === "dining") {
    sections.push(`
      <div class="day-card">
        <div class="day-hdr">
          <div class="day-title">Bars, Restaurants &amp; Spa Needing Reservation</div>
          <span class="day-hotel">${BOOKING_DINING.length} Priority Spots</span>
        </div>
        <div class="cand-grid">
          ${BOOKING_DINING.map((b) => {
            const p = DATA.places.find((x) => x.id === b.pid);
            if (!p) return "";
            const resCat = p.cat === "bar" ? "Bar / Café" : p.cat === "shop" ? "Hair & Makeup" : "Restaurant";
            return `
            <div class="cand-card">
              ${p.img ? `<div class="cand-thumb"><img src="${p.img}" alt="${p.name}" loading="lazy" /></div>` : ""}
              <div class="cand-body">
                <div>
                  <div class="cand-top">
                    <div class="cand-title">#${p.id} ${p.name} (${p.zhName})</div>
                    ${byTagHtml(p.by)}
                  </div>
                  <div class="cand-sub">${p.area} · ${b.method}</div>
                  <div class="cand-note" style="margin-top:4px">${b.note}</div>
                </div>
                <div class="place-actions">
                  <button class="btn-sm primary" onclick="copyPlace(${p.id})">Copy CN</button>
                  ${p.ig ? `<a class="btn-sm" href="${p.ig}" target="_blank" rel="noopener">Link ↗</a>` : ""}
                </div>
              </div>
            </div>`;
          }).join("")}
        </div>
      </div>`);
  }

  if (candFilter === "all" || candFilter === "clothes") {
    sections.push(`
      <div class="day-card">
        <div class="day-hdr">
          <div class="day-title">Clothes Shopping &amp; Price Ranges (옷 쇼핑 추천 · 가격대별)</div>
          <span class="day-hotel">2만원대 가성비 → 하이엔드</span>
        </div>
        <div class="cand-grid">
          ${CLOTHES_SHOPS.map((c) => {
            const p = DATA.places.find((x) => x.id === c.pid);
            if (!p) return "";
            return `
            <div class="cand-card">
              ${p.img ? `<div class="cand-thumb"><img src="${p.img}" alt="${p.name}" loading="lazy" /></div>` : ""}
              <div class="cand-body">
                <div>
                  <div class="cand-top">
                    <div class="cand-title">#${p.id} ${p.name} (${p.zhName})</div>
                    <span class="repeat-pill">${c.tier}</span>
                  </div>
                  <div class="cand-sub">${p.area} · ${p.zhAddress}</div>
                  <div class="cand-note" style="margin-top:4px">${c.note}</div>
                </div>
                <div class="place-actions">
                  <button class="btn-sm primary" onclick="copyPlace(${p.id})">Copy CN</button>
                  <button class="btn-sm" onclick="taxiPlace(${p.id})">Taxi</button>
                </div>
              </div>
            </div>`;
          }).join("")}
        </div>
      </div>`);
  }

  el.innerHTML = sections.join("");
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
  const tPill = document.getElementById("pill-today");
  if (tPill) {
    tPill.textContent = `Today (${RECOMMENDED_ROUTE[getTodayDayIndex()].day.split(" · ")[1]})`;
  }
  initMap();
  updateTodayPicksPill();
  const list = getFilteredPlaces();
  renderMapMarkers(list);
  renderDirectory(list);
  renderRoute();
  renderReservations();
  renderExpenses();
  renderCandidates();
  renderPhotos();
  renderHistory();
  renderAiChat();
  renderInbox();
  setupEvents();
  detectUserByIP().then(() => {
    fetchReservations();
    fetchExpenses();
    fetchSavedSpots();
    fetchTodayPicks();
    fetchScheduleMoves();
    fetchRemoteIssues().then(() => autoSyncLocalToServer());
  });
  window.addEventListener("focus", fetchTodayPicks);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) fetchTodayPicks();
  });
}

window.openResActionModal = openResActionModal;
window.openDayModal = openDayModal;
boot();
