/* =========================================================
   xsevy — app.js
   ---------------------------------------------------------
   Kad je js/config.js popunjen, stranica koristi Supabase za:
     - prijavu i registraciju (Supabase Auth)
     - objave slika (tabela "pins" + Storage bucket "pins")
     - lajkove (tabela "likes")
   Kad config.js nije popunjen, sve radi lokalno kao prije.
   ========================================================= */

(function () {
  "use strict";

  /* ---------- Supabase ---------- */
  const db =
    typeof SUPABASE_URL !== "undefined" && SUPABASE_URL && SUPABASE_KEY && window.supabase
      ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)
      : null;
  const BUCKET = "pins";
  const PIN_COLUMNS = "id, title, collection, image_path, width, height, hidden, created_at, user_id, profiles(username)";
  const MAX_UPLOAD_MB = 10;
  const DAILY_LIMIT = 7;
  const REPORT_REASONS = [
    { id: "neprikladno", label: "Neprikladan sadržaj" },
    { id: "spam", label: "Spam" },
    { id: "nasilje", label: "Nasilje ili mržnja" },
    { id: "autorska_prava", label: "Tuđa slika / autorska prava" },
    { id: "drugo", label: "Nešto drugo" }
  ];

  /* ---------- Stanje ---------- */
  const state = {
    query: "",
    collection: "Home",
    remote: [],           // objave iz baze
    local: [],            // slike iz images/ foldera (data.js)
    all: [],              // remote + local
    visible: [],          // ono što prolazi filter
    byKey: new Map(),
    liked: new Set(),     // pin_key-evi koje je trenutni korisnik lajkao
    counts: new Map(),    // pin_key -> broj lajkova iz baze
    openIndex: -1,
    columns: 0,
    users: [],            // samo za rad bez Supabasea
    currentUser: null,    // { id, email, name }
    isAdmin: false,
    uploadsToday: 0
  };

  /* ---------- Elementi ---------- */
  const $ = (sel) => document.querySelector(sel);
  const grid = $("#grid");
  const chips = $("#chips");
  const empty = $("#empty");
  const searchInput = $("#searchInput");
  const themeToggle = $("#themeToggle");
  const authArea = $("#authArea");
  const toastEl = $("#toast");

  const viewer = $("#viewer");
  const viewerMedia = viewer.querySelector(".viewer-media");
  const viewerImg = $("#viewerImg");
  const viewerTitle = $("#viewerTitle");
  const viewerUser = $("#viewerUser");
  const viewerAvatar = $("#viewerAvatar");
  const viewerCollection = $("#viewerCollection");
  const viewerSize = $("#viewerSize");
  const viewerDate = $("#viewerDate");
  const likeBtn = $("#likeBtn");
  const likeText = $("#likeText");
  const likeCount = $("#likeCount");
  const downloadBtn = $("#downloadBtn");
  const deleteBtn = $("#deleteBtn");
  const viewerPrev = $("#viewerPrev");
  const viewerNext = $("#viewerNext");

  const authModal = $("#authModal");
  const loginForm = $("#loginForm");
  const registerForm = $("#registerForm");
  const segmented = authModal.querySelector(".segmented");
  const authTitle = $("#authTitle");

  const uploadBtn = $("#uploadBtn");
  const uploadModal = $("#uploadModal");
  const uploadForm = $("#uploadForm");
  const dropzone = $("#dropzone");
  const fileInput = $("#fileInput");
  const uploadPreview = $("#uploadPreview");
  const clearFileBtn = $("#clearFile");
  const catPicker = $("#catPicker");
  const uploadSubmit = $("#uploadSubmit");
  const uploadQuota = $("#uploadQuota");

  const reportBtn = $("#reportBtn");
  const hiddenBadge = $("#hiddenBadge");
  const reportModal = $("#reportModal");
  const reportForm = $("#reportForm");
  const reasonPicker = $("#reasonPicker");

  const adminModal = $("#adminModal");
  const adminList = $("#adminList");

  const accountModal = $("#accountModal");
  const accountName = $("#accountName");
  const accountEmail = $("#accountEmail");
  const accountAvatar = $("#accountAvatar");
  const accountUploads = $("#accountUploads");
  const deleteAccountForm = $("#deleteAccountForm");
  const usernameForm = $("#usernameForm");

  /* ---------- Ikone ---------- */
  const ICON_HEART =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.6 4.5 7.1 4.5c2 0 3.4 1 4.9 2.8 1.5-1.8 2.9-2.8 4.9-2.8 3.5 0 5.7 3.5 4.4 6.8-1.8 4.6-9.3 9.2-9.3 9.2Z"/></svg>';
  const ICON_IMAGE =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="4"/><circle cx="9" cy="10" r="1.6"/><path d="m4 17 4.6-4.4a1.5 1.5 0 0 1 2 0L15 17m-1.5-1.5 1.9-1.8a1.5 1.5 0 0 1 2 0L20 16"/></svg>';

  /* ---------- Pomoćne ---------- */
  const fmt = new Intl.NumberFormat("bs-BA");
  const formatNumber = (n) => fmt.format(n);

  function formatDate(iso) {
    if (!iso) return "—";
    const months = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
    const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
    return `${d}. ${months[m - 1]} ${y}.`;
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function likesOf(pin) {
    return pin.likes + (state.counts.get(pin.key) || 0);
  }

  let toastTimer;
  function toast(message) {
    toastEl.textContent = message;
    toastEl.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("is-visible"), 2600);
  }

  // Dok je neki prozor otvoren, pozadina se "zamrzne" na mjestu.
  // (iPhone ignoriše obično overflow:hidden, pa se tijelo stranice fiksira.)
  let savedScrollY = 0;
  let scrollLocked = false;

  function lockScroll(on) {
    const anyOpen = on || isAnyOverlayOpen();
    if (anyOpen && !scrollLocked) {
      savedScrollY = window.scrollY || window.pageYOffset || 0;
      const body = document.body;
      body.style.position = "fixed";
      body.style.top = `-${savedScrollY}px`;
      body.style.left = "0";
      body.style.right = "0";
      body.style.width = "100%";
      body.classList.add("is-locked");
      document.documentElement.classList.add("is-locked");
      scrollLocked = true;
    } else if (!anyOpen && scrollLocked) {
      const body = document.body;
      body.style.position = "";
      body.style.top = "";
      body.style.left = "";
      body.style.right = "";
      body.style.width = "";
      body.classList.remove("is-locked");
      document.documentElement.classList.remove("is-locked");
      window.scrollTo(0, savedScrollY);
      scrollLocked = false;
    }
  }

  /* ---------- Podaci ---------- */
  function buildLocalPins() {
    state.local = (typeof PINS !== "undefined" ? PINS : []).map((p) => ({
      key: `local-${p.id}`,
      src: p.src,
      title: p.title,
      user: p.user,
      collection: p.collection,
      width: p.width,
      height: p.height,
      likes: p.likes || 0,
      date: p.date,
      local: true
    }));
  }

  function rebuildAll() {
    state.all = state.remote.concat(state.local);
    state.byKey = new Map(state.all.map((p) => [p.key, p]));
  }

  function rowToPin(row) {
    const { data } = db.storage.from(BUCKET).getPublicUrl(row.image_path);
    return {
      key: `db-${row.id}`,
      id: row.id,
      src: data.publicUrl,
      imagePath: row.image_path,
      title: row.title,
      user: (row.profiles && row.profiles.username) || "korisnik",
      ownerId: row.user_id,
      collection: row.collection,
      width: row.width || 3,
      height: row.height || 4,
      likes: 0,
      hidden: !!row.hidden,
      date: row.created_at
    };
  }

  async function loadRemotePins() {
    if (!db) return;
    const { data, error } = await db
      .from("pins")
      .select(PIN_COLUMNS)
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) {
      console.error("Greška pri učitavanju objava:", error);
      toast("Objave se nisu mogle učitati");
      return;
    }
    state.remote = data.map(rowToPin);
  }

  async function loadLikeCounts() {
    if (!db) return;
    const { data, error } = await db.from("like_counts").select("pin_key, likes");
    if (error) return console.error("Greška pri učitavanju lajkova:", error);
    state.counts = new Map(data.map((r) => [r.pin_key, r.likes]));
  }

  async function loadMyLikes() {
    state.liked = new Set();
    if (!db || !state.currentUser) return;
    const { data, error } = await db.from("likes").select("pin_key").eq("user_id", state.currentUser.id);
    if (error) return console.error(error);
    state.liked = new Set(data.map((r) => r.pin_key));
  }

  async function refreshFromServer() {
    await Promise.all([loadRemotePins(), loadLikeCounts(), loadMyLikes()]);
    rebuildAll();
    cardCache.clear();
    applyFilters(false);
  }

  /* ---------- Tema ---------- */
  function syncThemeToggle() {
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    themeToggle.setAttribute("aria-checked", String(dark));
  }

  themeToggle.addEventListener("click", () => {
    const root = document.documentElement;
    const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    syncThemeToggle();
  });

  /* ---------- Kategorije (chips) ---------- */
  function renderChips() {
    const all = ["Home"].concat(COLLECTIONS);
    chips.innerHTML = all
      .map((name) => `<button class="chip" type="button" data-collection="${escapeHtml(name)}" aria-pressed="${name === state.collection}">${escapeHtml(name)}</button>`)
      .join("");
  }

  chips.addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    state.collection = chip.dataset.collection;
    chips.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", String(c === chip)));
    applyFilters(true);
  });

  /* ---------- Kartice ---------- */
  const cardCache = new Map();

  function createCard(pin) {
    const card = document.createElement("article");
    card.className = "pin";
    card.tabIndex = 0;
    card.dataset.key = pin.key;
    card.setAttribute("aria-label", pin.title || "Slika");

    const w = pin.width || 3;
    const h = pin.height || 4;
    const liked = state.liked.has(pin.key);

    card.innerHTML = `
      <div class="pin-media" style="aspect-ratio:${w} / ${h}">
        <div class="slot">${ICON_IMAGE}<span>${pin.local ? `${w} × ${h}` : "Učitavanje"}</span></div>
        ${pin.src ? `<img src="${escapeHtml(pin.src)}" alt="${escapeHtml(pin.title || "")}" loading="lazy" decoding="async" />` : ""}
        ${pin.hidden ? '<span class="pin-badge">Skriveno</span>' : ""}
        <button class="pin-quick${liked ? " is-liked" : ""}" type="button" aria-label="Sviđa mi se" aria-pressed="${liked}">${ICON_HEART}</button>
      </div>
      <div class="pin-meta">
        <span class="pin-title">${escapeHtml(pin.title || "Bez naslova")}</span>
        <span class="pin-likes${liked ? " is-liked" : ""}">${ICON_HEART}<b>${formatNumber(likesOf(pin))}</b></span>
      </div>
      <div class="pin-user"><span class="avatar">${escapeHtml(pin.user.charAt(0))}</span>${escapeHtml(pin.user)}</div>
    `;

    const img = card.querySelector("img");
    if (img) {
      const done = () => {
        img.classList.add("is-loaded");
        // Kad se slika učita, uzmi njene prave dimenzije
        if (pin.width !== img.naturalWidth || pin.height !== img.naturalHeight) {
          pin.width = img.naturalWidth;
          pin.height = img.naturalHeight;
          card.querySelector(".pin-media").style.aspectRatio = `${pin.width} / ${pin.height}`;
          scheduleLayout(true);
        }
      };
      if (img.complete && img.naturalWidth) done();
      else img.addEventListener("load", done, { once: true });

      if (pin.local) {
        // Ako lokalna slika ne postoji s jednom ekstenzijom, probaj sljedeću
        const EXTENSIONS = ["jfif", "jpg", "jpeg", "png", "webp"];
        const base = pin.src.replace(/\.[a-z0-9]+$/i, "");
        const tried = [pin.src.split(".").pop().toLowerCase()];
        img.addEventListener("error", () => {
          const next = EXTENSIONS.find((ext) => !tried.includes(ext));
          if (!next) return img.remove();
          tried.push(next);
          pin.src = `${base}.${next}`;
          img.src = pin.src;
        });
      } else {
        img.addEventListener("error", () => img.remove(), { once: true });
      }
    }

    return card;
  }

  function getCard(pin) {
    if (!cardCache.has(pin.key)) cardCache.set(pin.key, createCard(pin));
    return cardCache.get(pin.key);
  }

  function refreshCardLikes(pin) {
    const card = cardCache.get(pin.key);
    if (!card) return;
    const liked = state.liked.has(pin.key);
    const quick = card.querySelector(".pin-quick");
    const count = card.querySelector(".pin-likes");
    quick.classList.toggle("is-liked", liked);
    quick.setAttribute("aria-pressed", String(liked));
    count.classList.toggle("is-liked", liked);
    count.querySelector("b").textContent = formatNumber(likesOf(pin));
  }

  /* ---------- Masonry raspored ---------- */
  function columnCount() {
    const w = grid.clientWidth || window.innerWidth;
    if (w < 520) return 2;
    if (w < 820) return 3;
    if (w < 1120) return 4;
    if (w < 1480) return 5;
    return 6;
  }

  function layout(animate) {
    const count = columnCount();
    state.columns = count;

    const cols = [];
    const heights = new Array(count).fill(0);
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i++) {
      const col = document.createElement("div");
      col.className = "grid-col";
      cols.push(col);
      frag.appendChild(col);
    }

    // Svaka slika ide u trenutno najkraću kolonu
    state.visible.forEach((pin, i) => {
      const card = getCard(pin);
      card.style.setProperty("--delay", animate ? Math.min(i, 18) * 35 + "ms" : "0ms");
      card.style.animation = animate ? "" : "none";

      let shortest = 0;
      for (let c = 1; c < count; c++) if (heights[c] < heights[shortest] - 0.01) shortest = c;
      cols[shortest].appendChild(card);
      heights[shortest] += (pin.height || 4) / (pin.width || 3) + 0.22; // 0.22 ≈ visina teksta ispod
    });

    grid.replaceChildren(frag);
    empty.hidden = state.visible.length > 0;
  }

  let layoutFrame;
  function scheduleLayout(quiet) {
    cancelAnimationFrame(layoutFrame);
    layoutFrame = requestAnimationFrame(() => layout(!quiet));
  }

  window.addEventListener("resize", () => {
    if (columnCount() !== state.columns) scheduleLayout(true);
  });

  /* ---------- Pretraga i filter ---------- */
  function applyFilters(animate) {
    const q = state.query.trim().toLowerCase();
    state.visible = state.all.filter((pin) => {
      const inCollection = state.collection === "Home" || pin.collection === state.collection;
      if (!inCollection) return false;
      if (!q) return true;
      return [pin.title, pin.user, pin.collection].some((v) => v && v.toLowerCase().includes(q));
    });
    layout(animate !== false);
  }

  let searchTimer;
  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.query = searchInput.value;
      applyFilters(true);
    }, 160);
  });

  // "/" fokusira pretragu
  document.addEventListener("keydown", (e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (e.key === "/" && !typing && !isAnyOverlayOpen()) {
      e.preventDefault();
      searchInput.focus();
    }
  });

  /* ---------- Lajkovi ---------- */
  async function toggleLike(pin) {
    if (db && !state.currentUser) {
      toast("Prijavi se da lajkuješ");
      openAuth("login");
      return;
    }

    const wasLiked = state.liked.has(pin.key);
    const apply = (liked) => {
      if (liked) state.liked.add(pin.key);
      else state.liked.delete(pin.key);
      state.counts.set(pin.key, Math.max(0, (state.counts.get(pin.key) || 0) + (liked ? 1 : -1)));
      refreshCardLikes(pin);
      if (state.openIndex > -1 && state.visible[state.openIndex] === pin) renderViewerLikes(pin, true);
    };

    apply(!wasLiked); // odmah prikaži, pa pošalji na server
    if (!db) return;

    const req = wasLiked
      ? db.from("likes").delete().eq("pin_key", pin.key).eq("user_id", state.currentUser.id)
      : db.from("likes").insert({ pin_key: pin.key });
    const { error } = await req;
    if (error) {
      console.error(error);
      apply(wasLiked); // vrati nazad
      toast("Lajk nije sačuvan, pokušaj ponovo");
    }
  }

  /* ---------- Klik na karticu ---------- */
  grid.addEventListener("click", (e) => {
    const card = e.target.closest(".pin");
    if (!card) return;
    const pin = state.byKey.get(card.dataset.key);
    if (!pin) return;

    if (e.target.closest(".pin-quick")) {
      toggleLike(pin);
      return;
    }
    openViewer(state.visible.indexOf(pin));
  });

  grid.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const card = e.target.closest(".pin");
    if (!card || e.target !== card) return;
    e.preventDefault();
    openViewer(state.visible.indexOf(state.byKey.get(card.dataset.key)));
  });

  /* ---------- Pregled slike ---------- */
  let lastFocus = null;

  function renderViewerLikes(pin, bump) {
    const liked = state.liked.has(pin.key);
    likeBtn.setAttribute("aria-pressed", String(liked));
    likeText.textContent = liked ? "Sviđa ti se" : "Sviđa mi se";
    likeCount.textContent = formatNumber(likesOf(pin));
    if (bump) {
      likeCount.classList.remove("is-bumped");
      void likeCount.offsetWidth;
      likeCount.classList.add("is-bumped");
    }
  }

  function renderViewer() {
    const pin = state.visible[state.openIndex];
    if (!pin) return;

    viewerTitle.textContent = pin.title || "Bez naslova";
    viewerUser.textContent = pin.user;
    viewerAvatar.textContent = pin.user.charAt(0);
    viewerCollection.textContent = pin.collection;
    viewerSize.textContent = pin.width && pin.height ? `${pin.width} × ${pin.height}` : "—";
    viewerDate.textContent = formatDate(pin.date);

    // Slika ili prazno mjesto
    viewerMedia.querySelector(".slot")?.remove();
    const card = cardCache.get(pin.key);
    const hasImage = pin.src && card && card.querySelector("img");
    if (hasImage) {
      viewerMedia.classList.remove("is-empty");
      viewerImg.src = pin.src;
      viewerImg.alt = pin.title || "";
    } else {
      viewerMedia.classList.add("is-empty");
      viewerImg.removeAttribute("src");
      const slot = document.createElement("div");
      slot.className = "slot";
      slot.innerHTML = `${ICON_IMAGE}<span>Ovdje ide slika</span>`;
      viewerMedia.appendChild(slot);
    }

    downloadBtn.disabled = !hasImage;
    renderViewerLikes(pin, false);

    const mine = !!(state.currentUser && pin.ownerId && pin.ownerId === state.currentUser.id);
    deleteBtn.hidden = !(mine || (state.isAdmin && !pin.local));
    reportBtn.hidden = !db || pin.local || mine;
    hiddenBadge.hidden = !pin.hidden;
    resetDeleteBtn();

    viewerPrev.disabled = state.openIndex <= 0;
    viewerNext.disabled = state.openIndex >= state.visible.length - 1;
  }

  function openViewer(index) {
    if (index < 0) return;
    lastFocus = document.activeElement;
    state.openIndex = index;
    renderViewer();
    viewer.classList.add("is-open");
    viewer.setAttribute("aria-hidden", "false");
    lockScroll(true);
    likeBtn.focus({ preventScroll: true });
  }

  function closeViewer() {
    viewer.classList.remove("is-open");
    viewer.setAttribute("aria-hidden", "true");
    state.openIndex = -1;
    lockScroll(false);
    if (lastFocus) lastFocus.focus({ preventScroll: true });
  }

  function stepViewer(dir) {
    const next = state.openIndex + dir;
    if (next < 0 || next >= state.visible.length) return;
    state.openIndex = next;
    renderViewer();
  }

  viewer.addEventListener("click", (e) => {
    if (e.target.closest("[data-viewer-close]")) closeViewer();
  });
  viewerPrev.addEventListener("click", () => stepViewer(-1));
  viewerNext.addEventListener("click", () => stepViewer(1));

  likeBtn.addEventListener("click", () => {
    const pin = state.visible[state.openIndex];
    if (pin) toggleLike(pin);
  });

  // Dvoklik na sliku = lajk
  viewerMedia.addEventListener("dblclick", () => {
    const pin = state.visible[state.openIndex];
    if (pin && !state.liked.has(pin.key)) toggleLike(pin);
  });

  /* ---------- Brisanje vlastite objave ---------- */
  let deleteArmed = false;
  let deleteTimer;

  function resetDeleteBtn() {
    deleteArmed = false;
    clearTimeout(deleteTimer);
    deleteBtn.classList.remove("is-armed", "is-busy");
    deleteBtn.querySelector("span").textContent = "Obriši objavu";
  }

  deleteBtn.addEventListener("click", async () => {
    const pin = state.visible[state.openIndex];
    if (!pin || !db) return;

    // Prvi klik traži potvrdu, drugi briše
    if (!deleteArmed) {
      deleteArmed = true;
      deleteBtn.classList.add("is-armed");
      deleteBtn.querySelector("span").textContent = "Klikni ponovo za brisanje";
      deleteTimer = setTimeout(resetDeleteBtn, 4000);
      return;
    }

    deleteBtn.classList.add("is-busy");
    const { error } = await db.from("pins").delete().eq("id", pin.id);
    if (error) {
      console.error(error);
      resetDeleteBtn();
      return toast("Brisanje nije uspjelo");
    }
    await db.storage.from(BUCKET).remove([pin.imagePath]);

    state.remote = state.remote.filter((p) => p !== pin);
    cardCache.delete(pin.key);
    rebuildAll();
    closeViewer();
    applyFilters(false);
    toast("Objava je obrisana");
    if (state.isAdmin) refreshAdminBadge();
  });

  /* ---------- Preuzimanje ---------- */
  downloadBtn.addEventListener("click", async () => {
    const pin = state.visible[state.openIndex];
    if (!pin || !pin.src) return;

    const ext = (pin.src.split("?")[0].match(/\.(\w{3,4})$/) || [, "jpg"])[1];
    const name = `xsevy-${(pin.title || "slika").toLowerCase().replace(/[^a-z0-9čćžšđ]+/gi, "-")}.${ext}`;

    downloadBtn.classList.add("is-busy");
    try {
      const res = await fetch(pin.src);
      if (!res.ok) throw new Error("download");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      toast("Preuzimanje je počelo");
    } catch (err) {
      // Npr. kad se stranica otvori direktno iz foldera (file://)
      const a = document.createElement("a");
      a.href = pin.src;
      a.download = name;
      a.target = "_blank";
      a.rel = "noopener";
      a.click();
    } finally {
      downloadBtn.classList.remove("is-busy");
    }
  });


  /* ---------- Prijava / registracija ---------- */
  const AUTH_TITLES = { login: "Dobro došao nazad", register: "Napravi svoj račun" };

  function setAuthTab(tab) {
    segmented.dataset.active = tab;
    segmented.querySelectorAll("[data-auth-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.authTab === tab)));
    loginForm.hidden = tab !== "login";
    registerForm.hidden = tab !== "register";
    authTitle.textContent = AUTH_TITLES[tab];
    clearErrors(loginForm);
    clearErrors(registerForm);
    const form = tab === "login" ? loginForm : registerForm;
    setTimeout(() => form.querySelector("input").focus({ preventScroll: true }), 60);
  }

  function openAuth(tab) {
    if (!viewer.classList.contains("is-open")) lastFocus = document.activeElement;
    setAuthTab(tab);
    authModal.classList.add("is-open");
    authModal.setAttribute("aria-hidden", "false");
    lockScroll(true);
  }

  function closeAuth() {
    authModal.classList.remove("is-open");
    authModal.setAttribute("aria-hidden", "true");
    loginForm.reset();
    registerForm.reset();
    setBusy(loginForm, false);
    setBusy(registerForm, false);
    lockScroll(false);
    if (lastFocus && !viewer.classList.contains("is-open")) lastFocus.focus({ preventScroll: true });
  }

  document.addEventListener("click", (e) => {
    const opener = e.target.closest("[data-auth-open]");
    if (opener) return openAuth(opener.dataset.authOpen);

    const tab = e.target.closest("[data-auth-tab]");
    if (tab) return setAuthTab(tab.dataset.authTab);

    if (e.target.closest("[data-auth-close]")) closeAuth();
    if (e.target.closest("[data-logout]")) logout();
    if (e.target.closest("[data-upload-close]")) closeUpload();
    if (e.target.closest("[data-report-close]")) closeModal(reportModal);
    if (e.target.closest("[data-admin-close]")) closeModal(adminModal);
    if (e.target.closest("[data-account-close]")) closeModal(accountModal);
    if (e.target.closest("[data-admin-open]")) openAdmin();
    if (e.target.closest("[data-account-open]")) openAccount();
  });

  function clearErrors(form) {
    const err = form.querySelector(".form-error");
    err.textContent = "";
    err.classList.remove("is-info");
    form.querySelectorAll(".is-invalid").forEach((el) => el.classList.remove("is-invalid"));
  }

  function fail(form, field, message) {
    form.querySelector(".form-error").textContent = message;
    if (field) {
      const input = form.elements[field];
      input.classList.add("is-invalid");
      input.focus();
    }
    return false;
  }

  function setBusy(form, busy) {
    const btn = form.querySelector('button[type="submit"]');
    if (btn) btn.classList.toggle("is-busy", busy);
  }

  // Prevodi najčešće Supabase greške
  function authMessage(error) {
    const msg = (error && error.message) || "";
    if (/invalid login credentials/i.test(msg)) return "Pogrešan email ili lozinka.";
    if (/email not confirmed/i.test(msg)) return "Prvo potvrdi email (provjeri inbox).";
    if (/already registered|already exists/i.test(msg)) return "Račun s ovim emailom već postoji.";
    if (/password should be at least/i.test(msg)) return "Lozinka je prekratka.";
    if (/email rate limit/i.test(msg)) return "Previše registracija u kratkom roku. Probaj ponovo za sat vremena.";
    if (/rate limit|too many/i.test(msg)) return "Previše pokušaja. Sačekaj nekoliko minuta pa probaj ponovo.";
    if (/failed to fetch|network/i.test(msg)) return "Nema veze sa serverom. Provjeri internet.";
    return msg || "Nešto nije u redu. Pokušaj ponovo.";
  }

  /* ---------- Provjera emaila ---------- */
  // Česte greške u kucanju poznatih domena
  const EMAIL_TYPOS = {
    "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gmal.com": "gmail.com", "gamil.com": "gmail.com",
    "gmail.co": "gmail.com", "gmail.con": "gmail.com", "gmail.cm": "gmail.com", "gnail.com": "gmail.com",
    "hotmial.com": "hotmail.com", "hotmai.com": "hotmail.com", "hotmail.co": "hotmail.com", "hotmail.con": "hotmail.com",
    "outlok.com": "outlook.com", "outlook.co": "outlook.com", "outlook.con": "outlook.com",
    "yaho.com": "yahoo.com", "yahoo.co": "yahoo.com", "yahoo.con": "yahoo.com",
    "icloud.co": "icloud.com", "icoud.com": "icloud.com"
  };

  // Servisi za privremene (jednokratne) emailove
  const DISPOSABLE_DOMAINS = [
    "mailinator.com", "yopmail.com", "guerrillamail.com", "guerrillamail.net", "sharklasers.com",
    "10minutemail.com", "10minutemail.net", "tempmail.com", "temp-mail.org", "tempmail.net",
    "throwawaymail.com", "trashmail.com", "getnada.com", "dispostable.com", "maildrop.cc",
    "fakeinbox.com", "mintemail.com", "mohmal.com", "emailondeck.com", "tempail.com"
  ];

  // Vraća null ako je email u redu, a inače poruku o grešci
  function emailProblem(raw, strict) {
    const v = String(raw || "").trim().toLowerCase();
    if (!v) return "Upiši email adresu.";
    if (v.length > 254) return "Email adresa je preduga.";
    if ((v.match(/@/g) || []).length !== 1) return "Email adresa mora imati tačno jedan znak @.";

    const [local, domain] = v.split("@");
    if (!local) return "Fali dio prije znaka @.";
    if (!domain) return "Fali dio poslije znaka @ (npr. gmail.com).";
    if (local.length > 64) return "Dio prije znaka @ je predug.";
    if (!/^[a-z0-9._%+-]+$/.test(local)) return "Email sadrži nedozvoljene znakove (dozvoljeno: slova, brojevi, . _ % + -).";
    if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) return "Tačka ne smije biti na početku, na kraju ili dvije zaredom.";

    const labels = domain.split(".");
    if (labels.length < 2) return "Domena nije potpuna (npr. gmail.com).";
    for (const label of labels) {
      if (!label) return "Domena ima višak tačaka.";
      if (label.length > 63 || !/^[a-z0-9-]+$/.test(label) || label.startsWith("-") || label.endsWith("-")) {
        return "Domena nije ispravna.";
      }
    }
    if (!/^[a-z]{2,}$/.test(labels[labels.length - 1])) return "Završetak domene nije ispravan (npr. .com, .ba).";

    if (strict) {
      if (EMAIL_TYPOS[domain]) return `Da li si mislio ${local}@${EMAIL_TYPOS[domain]}?`;
      if (DISPOSABLE_DOMAINS.includes(domain)) return "Privremeni emailovi nisu dozvoljeni. Upiši svoj pravi email.";
    }
    return null;
  }

  const isEmail = (v) => emailProblem(v, false) === null;

  // Provjera čim korisnik izađe iz polja (bez čekanja na klik)
  [loginForm, registerForm].forEach((form) => {
    const input = form.elements.email;
    const strict = form === registerForm;
    input.addEventListener("blur", () => {
      if (!input.value.trim()) return;
      const problem = emailProblem(input.value, strict);
      input.classList.toggle("is-invalid", !!problem);
      const err = form.querySelector(".form-error");
      if (problem) err.textContent = problem;
      else if (err.textContent && !err.classList.contains("is-info")) err.textContent = "";
    });
    input.addEventListener("input", () => input.classList.remove("is-invalid"));
  });

  registerForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearErrors(registerForm);
    const f = registerForm.elements;
    const name = f.name.value.trim();
    const email = f.email.value.trim().toLowerCase();
    const password = f.password.value;
    const confirm = f.confirm.value;

    if (name.length < 2) return fail(registerForm, "name", "Upiši ime (bar 2 slova).");
    const emailErr = emailProblem(email, true);
    if (emailErr) return fail(registerForm, "email", emailErr);
    if (password.length < 6) return fail(registerForm, "password", "Lozinka mora imati bar 6 znakova.");
    if (password !== confirm) return fail(registerForm, "confirm", "Lozinke se ne podudaraju.");

    // Bez Supabasea: samo u memoriji
    if (!db) {
      if (state.users.some((u) => u.email === email)) return fail(registerForm, "email", "Račun s ovim emailom već postoji.");
      const user = { id: "local-" + Date.now(), name, email, password };
      state.users.push(user);
      setUser({ id: user.id, name, email });
      closeAuth();
      return toast(`Dobro došao, ${name}`);
    }

    setBusy(registerForm, true);
    const avail = await db.rpc("username_available", { name });
    if (!avail.error && avail.data === false) {
      setBusy(registerForm, false);
      return fail(registerForm, "name", "To ime je zauzeto. Izaberi drugo.");
    }
    const { data, error } = await db.auth.signUp({
      email,
      password,
      options: {
        data: { username: name },
        emailRedirectTo: window.location.origin + window.location.pathname
      }
    });
    setBusy(registerForm, false);

    if (error) return fail(registerForm, null, authMessage(error));

    if (!data.session) {
      // Supabase traži potvrdu emaila
      const err = registerForm.querySelector(".form-error");
      err.classList.add("is-info");
      err.textContent = "Poslali smo ti email. Klikni link u njemu pa se prijavi.";
      return;
    }

    closeAuth();
    toast(`Dobro došao, ${name}`);
  });

  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearErrors(loginForm);
    const f = loginForm.elements;
    const email = f.email.value.trim().toLowerCase();
    const password = f.password.value;

    const loginEmailErr = emailProblem(email, false);
    if (loginEmailErr) return fail(loginForm, "email", loginEmailErr);
    if (!password) return fail(loginForm, "password", "Upiši lozinku.");

    if (!db) {
      const user = state.users.find((u) => u.email === email && u.password === password);
      if (!user) return fail(loginForm, null, "Pogrešan email ili lozinka.");
      setUser({ id: user.id, name: user.name, email });
      closeAuth();
      return toast(`Zdravo opet, ${user.name}`);
    }

    setBusy(loginForm, true);
    const { error } = await db.auth.signInWithPassword({ email, password });
    setBusy(loginForm, false);
    if (error) return fail(loginForm, null, authMessage(error));

    closeAuth();
    toast(`Zdravo opet, ${state.currentUser ? state.currentUser.name : ""}`.trim());
  });

  async function logout() {
    if (db) await db.auth.signOut();
    else setUser(null);
    toast("Odjavljen si");
  }

  function setUser(user) {
    state.currentUser = user;
    renderAuthArea();
  }

  function renderAuthArea() {
    const user = state.currentUser;
    if (user) {
      authArea.innerHTML = `
        ${state.isAdmin ? `<button class="btn btn-ghost admin-btn" type="button" data-admin-open>Prijave<span class="admin-count" id="adminCount" hidden>0</span></button>` : ""}
        <div class="user-chip">
          <button class="user-chip-main" type="button" data-account-open title="Moj račun">
            <span class="avatar">${escapeHtml(user.name.charAt(0))}</span>
            <span class="user-chip-name">${escapeHtml(user.name)}</span>
          </button>
          <button class="btn btn-ghost" type="button" data-logout>Odjava</button>
        </div>`;
      if (state.isAdmin) refreshAdminBadge();
    } else {
      authArea.innerHTML = `
        <button class="btn btn-ghost" type="button" data-auth-open="login">Prijava</button>
        <button class="btn btn-primary" type="button" data-auth-open="register">Registracija</button>`;
    }
  }

  function userFromSession(session) {
    if (!session) return null;
    const u = session.user;
    const name = (u.user_metadata && u.user_metadata.username) || u.email.split("@")[0];
    return { id: u.id, email: u.email, name };
  }

  // Pravo korisničko ime je u tabeli "profiles" (isto ono koje se vidi na slikama)
  async function loadProfileName() {
    if (!db || !state.currentUser) return;
    const uid = state.currentUser.id;
    const { data, error } = await db.from("profiles").select("username").eq("id", uid).single();
    if (error || !data || !state.currentUser || state.currentUser.id !== uid) return;
    if (data.username && data.username !== state.currentUser.name) {
      state.currentUser.name = data.username;
      renderAuthArea();
    }
  }

  /* ---------- Upload ---------- */
  let selectedFile = null;
  let selectedCollection = "";
  let selectedSize = { width: 0, height: 0 };
  let previewUrl = null;

  function renderCatPicker() {
    catPicker.innerHTML = COLLECTIONS.map(
      (c) => `<button type="button" class="chip" data-cat="${escapeHtml(c)}" aria-pressed="false">${escapeHtml(c)}</button>`
    ).join("");
  }

  catPicker.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-cat]");
    if (!chip) return;
    selectedCollection = chip.dataset.cat;
    catPicker.querySelectorAll("[data-cat]").forEach((c) => c.setAttribute("aria-pressed", String(c === chip)));
  });

  function openUpload() {
    if (!state.currentUser) {
      toast("Prijavi se da objaviš sliku");
      return openAuth("login");
    }
    if (!db) {
      return toast("Upload radi tek kad povežeš Supabase (js/config.js)");
    }
    lastFocus = document.activeElement;
    resetUpload();
    if (state.collection !== "Home") {
      const chip = catPicker.querySelector(`[data-cat="${CSS.escape(state.collection)}"]`);
      if (chip) chip.click();
    }
    renderQuota();
    loadUploadsToday().then(renderQuota);
    uploadModal.classList.add("is-open");
    uploadModal.setAttribute("aria-hidden", "false");
    lockScroll(true);
    setTimeout(() => dropzone.focus({ preventScroll: true }), 60);
  }

  function closeUpload() {
    uploadModal.classList.remove("is-open");
    uploadModal.setAttribute("aria-hidden", "true");
    lockScroll(false);
    if (lastFocus) lastFocus.focus({ preventScroll: true });
  }

  function resetUpload() {
    uploadForm.reset();
    clearErrors(uploadForm);
    setFile(null);
    selectedCollection = "";
    catPicker.querySelectorAll("[data-cat]").forEach((c) => c.setAttribute("aria-pressed", "false"));
    uploadSubmit.classList.remove("is-busy");
    uploadSubmit.querySelector("span").textContent = "Objavi";
  }

  function setFile(file) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    selectedFile = file;
    selectedSize = { width: 0, height: 0 };

    if (!file) {
      dropzone.classList.remove("has-file");
      uploadPreview.hidden = true;
      uploadPreview.removeAttribute("src");
      clearFileBtn.hidden = true;
      fileInput.value = "";
      return;
    }

    previewUrl = URL.createObjectURL(file);
    uploadPreview.src = previewUrl;
    uploadPreview.hidden = false;
    clearFileBtn.hidden = false;
    dropzone.classList.add("has-file");
    uploadPreview.onload = () => {
      selectedSize = { width: uploadPreview.naturalWidth, height: uploadPreview.naturalHeight };
    };

    // Ako naslov još nije upisan, predloži ga iz imena fajla
    const titleInput = uploadForm.elements.title;
    if (!titleInput.value.trim()) {
      const guess = file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
      if (guess && !/^(img|image|dsc|photo|screenshot)?\s?\d+$/i.test(guess)) titleInput.value = guess.slice(0, 80);
    }
  }

  function pickFile(file) {
    clearErrors(uploadForm);
    if (!file) return;
    const okType = /^image\/(jpeg|png|webp|gif)$/.test(file.type) || /\.(jfif|jpe?g|png|webp|gif)$/i.test(file.name);
    if (!okType) return fail(uploadForm, null, "Ovo nije slika. Dozvoljeno: JPG, JFIF, PNG, WEBP, GIF.");
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) return fail(uploadForm, null, `Slika je veća od ${MAX_UPLOAD_MB} MB.`);
    setFile(file);
  }

  uploadBtn.addEventListener("click", openUpload);

  dropzone.addEventListener("click", () => fileInput.click());
  dropzone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileInput.click();
    }
  });
  fileInput.addEventListener("change", () => pickFile(fileInput.files[0]));
  clearFileBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    setFile(null);
  });

  ["dragenter", "dragover"].forEach((type) =>
    dropzone.addEventListener(type, (e) => {
      e.preventDefault();
      dropzone.classList.add("is-dragging");
    })
  );
  ["dragleave", "drop"].forEach((type) =>
    dropzone.addEventListener(type, (e) => {
      e.preventDefault();
      dropzone.classList.remove("is-dragging");
    })
  );
  dropzone.addEventListener("drop", (e) => pickFile(e.dataTransfer.files[0]));

  function contentTypeOf(file) {
    if (file.type) return file.type;
    if (/\.png$/i.test(file.name)) return "image/png";
    if (/\.webp$/i.test(file.name)) return "image/webp";
    if (/\.gif$/i.test(file.name)) return "image/gif";
    return "image/jpeg"; // .jfif, .jpg, .jpeg
  }

  function extensionOf(type) {
    return { "image/png": "png", "image/webp": "webp", "image/gif": "gif" }[type] || "jpg";
  }

  uploadForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearErrors(uploadForm);
    const title = uploadForm.elements.title.value.trim();

    if (!selectedFile) return fail(uploadForm, null, "Izaberi sliku.");
    if (!title) return fail(uploadForm, "title", "Upiši naslov.");
    if (!selectedCollection) return fail(uploadForm, null, "Izaberi kategoriju.");
    if (!state.currentUser) return fail(uploadForm, null, "Sesija je istekla. Prijavi se ponovo.");

    if (!state.isAdmin && state.uploadsToday >= DAILY_LIMIT) {
      return fail(uploadForm, null, "Dostigao si dnevni limit od 7 slika. Probaj sutra.");
    }

    uploadSubmit.classList.add("is-busy");
    uploadSubmit.querySelector("span").textContent = "Objavljujem…";

    const type = contentTypeOf(selectedFile);
    const random = Math.random().toString(36).slice(2, 8);
    const path = `${state.currentUser.id}/${Date.now()}-${random}.${extensionOf(type)}`;

    // 1) fajl ide u Storage
    const up = await db.storage.from(BUCKET).upload(path, selectedFile, {
      contentType: type,
      cacheControl: "31536000",
      upsert: false
    });
    if (up.error) {
      console.error(up.error);
      uploadSubmit.classList.remove("is-busy");
      uploadSubmit.querySelector("span").textContent = "Objavi";
      return fail(uploadForm, null, "Upload nije uspio: " + up.error.message);
    }

    // 2) podaci o slici idu u bazu
    const { data, error } = await db
      .from("pins")
      .insert({
        title,
        collection: selectedCollection,
        image_path: path,
        width: selectedSize.width || null,
        height: selectedSize.height || null
      })
      .select(PIN_COLUMNS)
      .single();

    if (error) {
      console.error(error);
      await db.storage.from(BUCKET).remove([path]); // počisti fajl ako baza odbije
      uploadSubmit.classList.remove("is-busy");
      uploadSubmit.querySelector("span").textContent = "Objavi";
      if (/DAILY_LIMIT/.test(error.message)) {
        state.uploadsToday = DAILY_LIMIT;
        renderQuota();
        return fail(uploadForm, null, "Dostigao si dnevni limit od 7 slika. Probaj sutra.");
      }
      return fail(uploadForm, null, "Objava nije sačuvana: " + error.message);
    }

    const pin = rowToPin(data);
    state.uploadsToday += 1;
    state.remote.unshift(pin);
    rebuildAll();
    closeUpload();

    // Prikaži kategoriju u koju je slika objavljena
    if (state.collection !== "Home" && state.collection !== pin.collection) {
      state.collection = pin.collection;
      chips.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.collection === pin.collection)));
    }
    applyFilters(true);
    savedScrollY = 0;
    window.scrollTo({ top: 0, behavior: "smooth" });
    toast("Slika je objavljena");
  });

  /* ---------- Opći prozori ---------- */
  function openModal(modal) {
    if (!viewer.classList.contains("is-open")) lastFocus = document.activeElement;
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    lockScroll(true);
  }

  function closeModal(modal) {
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    lockScroll(false);
    if (lastFocus && !viewer.classList.contains("is-open")) lastFocus.focus({ preventScroll: true });
  }

  /* ---------- Dnevni limit ---------- */
  async function loadUploadsToday() {
    if (!db || !state.currentUser) return;
    const { data, error } = await db.rpc("my_uploads_today");
    if (!error && typeof data === "number") state.uploadsToday = data;
  }

  function renderQuota() {
    if (state.isAdmin) {
      uploadQuota.textContent = "Admin: bez dnevnog limita";
      uploadQuota.classList.remove("is-full");
      uploadSubmit.disabled = false;
      return;
    }
    const used = Math.min(state.uploadsToday, DAILY_LIMIT);
    const full = used >= DAILY_LIMIT;
    uploadQuota.textContent = full
      ? "Dostigao si dnevni limit (7 od 7). Probaj sutra."
      : `Danas si objavio ${used} od ${DAILY_LIMIT} slika`;
    uploadQuota.classList.toggle("is-full", full);
    uploadSubmit.disabled = full;
  }

  /* ---------- Prijava slike ---------- */
  let reportPin = null;
  let reportReason = "";

  reasonPicker.innerHTML = REPORT_REASONS.map(
    (r) => `<button type="button" class="chip" data-reason="${r.id}" aria-pressed="false">${escapeHtml(r.label)}</button>`
  ).join("");

  reasonPicker.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-reason]");
    if (!chip) return;
    reportReason = chip.dataset.reason;
    reasonPicker.querySelectorAll("[data-reason]").forEach((c) => c.setAttribute("aria-pressed", String(c === chip)));
  });

  reportBtn.addEventListener("click", () => {
    const pin = state.visible[state.openIndex];
    if (!pin) return;
    if (!state.currentUser) {
      toast("Prijavi se da prijaviš sliku");
      return openAuth("login");
    }
    reportPin = pin;
    reportReason = "";
    reportForm.reset();
    clearErrors(reportForm);
    reasonPicker.querySelectorAll("[data-reason]").forEach((c) => c.setAttribute("aria-pressed", "false"));
    reportForm.querySelector('button[type="submit"]').classList.remove("is-busy");
    openModal(reportModal);
  });

  reportForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearErrors(reportForm);
    if (!reportReason) return fail(reportForm, null, "Izaberi razlog.");
    const note = reportForm.elements.note.value.trim().slice(0, 300);
    setBusy(reportForm, true);
    const { error } = await db.from("reports").insert({
      pin_id: reportPin.id,
      reason: reportReason,
      note: note || null
    });
    setBusy(reportForm, false);
    if (error) {
      if (error.code === "23505") {
        closeModal(reportModal);
        return toast("Ovu sliku si već prijavio");
      }
      console.error(error);
      return fail(reportForm, null, "Prijava nije poslana. Pokušaj ponovo.");
    }
    closeModal(reportModal);
    toast("Hvala, pregledat ćemo prijavu");
  });

  /* ---------- Admin ---------- */
  const REASON_LABEL = Object.fromEntries(REPORT_REASONS.map((r) => [r.id, r.label]));

  async function checkAdmin() {
    state.isAdmin = false;
    if (db && state.currentUser) {
      const { data, error } = await db.rpc("is_admin");
      state.isAdmin = !error && data === true;
    }
    renderAuthArea();
  }

  async function refreshAdminBadge() {
    if (!db || !state.isAdmin) return;
    const { data, error } = await db.rpc("open_reports_count");
    const badge = document.getElementById("adminCount");
    if (!badge || error) return;
    badge.textContent = data;
    badge.hidden = !data;
  }

  async function openAdmin() {
    if (!state.isAdmin) return;
    adminList.innerHTML = '<p class="admin-empty">Učitavanje…</p>';
    openModal(adminModal);
    await renderAdminList();
  }

  async function renderAdminList() {
    const { data, error } = await db
      .from("reports")
      .select("id, pin_id, reason, note, created_at, pins(id, title, image_path, hidden, user_id, profiles(username))")
      .eq("status", "open")
      .order("created_at", { ascending: false })
      .limit(200);

    if (error) {
      console.error(error);
      adminList.innerHTML = '<p class="admin-empty">Prijave se nisu mogle učitati.</p>';
      return;
    }

    // Grupiši po slici
    const groups = new Map();
    data.forEach((r) => {
      if (!r.pins) return;
      if (!groups.has(r.pin_id)) groups.set(r.pin_id, { pin: r.pins, reports: [] });
      groups.get(r.pin_id).reports.push(r);
    });

    if (!groups.size) {
      adminList.innerHTML = '<p class="admin-empty">Nema novih prijava.</p>';
      refreshAdminBadge();
      return;
    }

    adminList.innerHTML = [...groups.values()].map(({ pin, reports }) => {
      const url = db.storage.from(BUCKET).getPublicUrl(pin.image_path).data.publicUrl;
      const who = (pin.profiles && pin.profiles.username) || "korisnik";
      const items = reports.map((r) => `
        <li><strong>${escapeHtml(REASON_LABEL[r.reason] || r.reason)}</strong>
        ${r.note ? `<span>“${escapeHtml(r.note)}”</span>` : ""}
        <time>${formatDate(r.created_at)}</time></li>`).join("");
      return `
        <article class="admin-item" data-pin="${pin.id}">
          <img src="${escapeHtml(url)}" alt="" loading="lazy" />
          <div class="admin-body">
            <div class="admin-head">
              <strong>${escapeHtml(pin.title)}</strong>
              <span>${escapeHtml(who)} · ${reports.length} ${reports.length === 1 ? "prijava" : "prijave"}${pin.hidden ? " · <em>skriveno</em>" : ""}</span>
            </div>
            <ul class="admin-reports">${items}</ul>
            <div class="admin-actions">
              <button class="btn btn-danger" type="button" data-admin-delete>Obriši sliku</button>
              <button class="btn btn-ghost" type="button" data-admin-dismiss>Odbij prijave</button>
            </div>
          </div>
        </article>`;
    }).join("");
    refreshAdminBadge();
  }

  adminList.addEventListener("click", async (e) => {
    const item = e.target.closest(".admin-item");
    if (!item) return;
    const pinId = item.dataset.pin;
    const btn = e.target.closest("button");
    if (!btn) return;

    if (btn.hasAttribute("data-admin-delete")) {
      if (!btn.classList.contains("is-armed")) {
        btn.classList.add("is-armed");
        btn.textContent = "Klikni ponovo";
        setTimeout(() => { btn.classList.remove("is-armed"); btn.textContent = "Obriši sliku"; }, 4000);
        return;
      }
      btn.classList.add("is-busy");
      const { data: row } = await db.from("pins").select("image_path").eq("id", pinId).single();
      const { error } = await db.from("pins").delete().eq("id", pinId);
      if (error) {
        console.error(error);
        btn.classList.remove("is-busy");
        return toast("Brisanje nije uspjelo");
      }
      if (row) await db.storage.from(BUCKET).remove([row.image_path]);
      removePinLocally(pinId);
      toast("Slika je obrisana");
    } else if (btn.hasAttribute("data-admin-dismiss")) {
      btn.classList.add("is-busy");
      const r1 = await db.from("reports").update({ status: "dismissed" }).eq("pin_id", pinId).eq("status", "open");
      const r2 = await db.from("pins").update({ hidden: false }).eq("id", pinId);
      if (r1.error || r2.error) {
        console.error(r1.error || r2.error);
        btn.classList.remove("is-busy");
        return toast("Nije uspjelo");
      }
      const pin = state.byKey.get(`db-${pinId}`);
      if (pin) { pin.hidden = false; cardCache.delete(pin.key); applyFilters(false); }
      toast("Prijave su odbijene");
    }
    await renderAdminList();
  });

  function removePinLocally(pinId) {
    const key = `db-${pinId}`;
    state.remote = state.remote.filter((p) => p.key !== key);
    cardCache.delete(key);
    rebuildAll();
    applyFilters(false);
  }

  /* ---------- Moj račun / brisanje računa ---------- */
  async function openAccount() {
    const user = state.currentUser;
    if (!user) return;
    usernameForm.reset();
    usernameForm.elements.username.value = user.name;
    clearErrors(usernameForm);
    setBusy(usernameForm, false);
    accountName.textContent = user.name;
    accountEmail.textContent = user.email || "";
    accountAvatar.textContent = user.name.charAt(0);
    accountUploads.textContent = "…";
    deleteAccountForm.reset();
    clearErrors(deleteAccountForm);
    setBusy(deleteAccountForm, false);
    openModal(accountModal);
    const mine = state.remote.filter((p) => p.ownerId === user.id).length;
    await loadUploadsToday();
    accountUploads.textContent = `${mine} ${mine === 1 ? "objava" : "objava"} · danas ${state.isAdmin ? state.uploadsToday : `${Math.min(state.uploadsToday, DAILY_LIMIT)}/${DAILY_LIMIT}`}`;
  }

  deleteAccountForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearErrors(deleteAccountForm);
    const typed = deleteAccountForm.elements.confirm.value.trim().toUpperCase();
    if (typed !== "OBRIŠI" && typed !== "OBRISI") {
      return fail(deleteAccountForm, "confirm", "Upiši OBRIŠI da potvrdiš.");
    }
    if (!db) {
      state.users = state.users.filter((u) => u.id !== state.currentUser.id);
      setUser(null);
      closeModal(accountModal);
      return toast("Račun je obrisan");
    }

    setBusy(deleteAccountForm, true);
    const uid = state.currentUser.id;

    // 1) obriši sve fajlove iz svog foldera u Storageu
    try {
      const { data: files } = await db.storage.from(BUCKET).list(uid, { limit: 1000 });
      const paths = (files || []).map((f) => `${uid}/${f.name}`);
      if (paths.length) await db.storage.from(BUCKET).remove(paths);
    } catch (err) {
      console.error(err);
    }

    // 2) obriši račun (profil, objave, lajkovi i prijave idu automatski)
    const { error } = await db.rpc("delete_my_account");
    if (error) {
      console.error(error);
      setBusy(deleteAccountForm, false);
      return fail(deleteAccountForm, null, "Brisanje nije uspjelo. Pokušaj ponovo.");
    }

    await db.auth.signOut();
    closeModal(accountModal);
    state.remote = state.remote.filter((p) => p.ownerId !== uid);
    rebuildAll();
    cardCache.clear();
    applyFilters(false);
    toast("Tvoj račun i sve tvoje slike su obrisani");
  });

  /* ---------- Promjena korisničkog imena ---------- */
  const USERNAME_RE = /^[\p{L}\p{N}._-]{2,40}$/u;

  usernameForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearErrors(usernameForm);
    const user = state.currentUser;
    if (!user) return;
    const name = usernameForm.elements.username.value.trim();

    if (name === user.name) return fail(usernameForm, "username", "To je već tvoje ime.");
    if (!USERNAME_RE.test(name)) {
      return fail(usernameForm, "username", "Ime mora imati 2–40 znakova: slova, brojevi, tačka, _ ili -.");
    }
    if (!db) {
      user.name = name;
      renderAuthArea();
      accountName.textContent = name;
      accountAvatar.textContent = name.charAt(0);
      return toast("Ime je promijenjeno");
    }

    setBusy(usernameForm, true);
    if (name.toLowerCase() !== user.name.toLowerCase()) {
      const avail = await db.rpc("username_available", { name });
      if (!avail.error && avail.data === false) {
        setBusy(usernameForm, false);
        return fail(usernameForm, "username", "To ime je zauzeto. Izaberi drugo.");
      }
    }
    const { error } = await db.from("profiles").update({ username: name }).eq("id", user.id);
    setBusy(usernameForm, false);
    if (error) {
      if (error.code === "23505") return fail(usernameForm, "username", "To ime je zauzeto. Izaberi drugo.");
      console.error(error);
      return fail(usernameForm, null, "Ime nije promijenjeno. Pokušaj ponovo.");
    }

    // Zapamti ime i u podacima prijave, pa ažuriraj prikaz svuda
    db.auth.updateUser({ data: { username: name } }).catch(() => {});
    user.name = name;
    accountName.textContent = name;
    accountAvatar.textContent = name.charAt(0);
    renderAuthArea();
    state.remote.forEach((p) => {
      if (p.ownerId === user.id) {
        p.user = name;
        cardCache.delete(p.key);
      }
    });
    applyFilters(false);
    toast("Ime je promijenjeno");
  });

  /* ---------- Tastatura ---------- */
  function isAnyOverlayOpen() {
    return [viewer, authModal, uploadModal, reportModal, adminModal, accountModal].some((el) => el.classList.contains("is-open"));
  }

  document.addEventListener("keydown", (e) => {
    for (const m of [reportModal, accountModal, adminModal]) {
      if (m.classList.contains("is-open")) {
        if (e.key === "Escape") closeModal(m);
        return;
      }
    }
    if (uploadModal.classList.contains("is-open")) {
      if (e.key === "Escape") closeUpload();
      return;
    }
    if (authModal.classList.contains("is-open")) {
      if (e.key === "Escape") closeAuth();
      return;
    }
    if (viewer.classList.contains("is-open")) {
      if (e.key === "Escape") closeViewer();
      else if (e.key === "ArrowRight") stepViewer(1);
      else if (e.key === "ArrowLeft") stepViewer(-1);
    }
  });

  /* ---------- Footer ---------- */
  document.getElementById("year").textContent = new Date().getFullYear();
  document.getElementById("backToTop").addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    searchInput.blur();
  });

  /* ---------- Start ---------- */
  syncThemeToggle();
  renderChips();
  renderCatPicker();
  buildLocalPins();
  rebuildAll();
  applyFilters(true);

  if (db) {
    // Prati prijavu/odjavu (i automatski vrati sesiju nakon osvježavanja)
    db.auth.onAuthStateChange((event, session) => {
      const before = state.currentUser && state.currentUser.id;
      const next = userFromSession(session);
      if ((next && next.id) !== before) state.isAdmin = false;
      setUser(next);
      const after = state.currentUser && state.currentUser.id;
      if (before !== after) {
        // Supabase preporučuje da se ne čeka unutar ovog callbacka
        setTimeout(async () => {
          await loadProfileName();
          await checkAdmin();
          if (state.isAdmin) {
            // admin vidi i skrivene objave
            await loadRemotePins();
            rebuildAll();
            cardCache.clear();
            applyFilters(false);
          }
          await loadMyLikes();
          state.all.forEach(refreshCardLikes);
          if (state.openIndex > -1) renderViewer();
        }, 0);
      }
    });
    refreshFromServer();
  } else {
    console.info("xsevy: Supabase nije podešen (js/config.js). Stranica radi lokalno.");
  }
})();
