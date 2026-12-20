/* =========================================================
   xsevy — app.js
   Sve radi u memoriji: lajkovi i računi nestaju kad se
   stranica osvježi (storage dolazi kasnije).
   ========================================================= */

(function () {
  "use strict";

  /* ---------- Stanje ---------- */
  const state = {
    query: "",
    collection: "Home",
    visible: [], // slike koje trenutno prolaze filter
    liked: new Set(), // id-evi slika koje je korisnik lajkao
    openIndex: -1, // koja je slika otvorena u pregledu
    columns: 0,
    users: [], // registrovani računi (samo u memoriji)
    currentUser: null,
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
  const viewerPrev = $("#viewerPrev");
  const viewerNext = $("#viewerNext");

  const authModal = $("#authModal");
  const loginForm = $("#loginForm");
  const registerForm = $("#registerForm");
  const segmented = authModal.querySelector(".segmented");
  const authTitle = $("#authTitle");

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
    const months = [
      "jan",
      "feb",
      "mar",
      "apr",
      "maj",
      "jun",
      "jul",
      "aug",
      "sep",
      "okt",
      "nov",
      "dec",
    ];
    const [y, m, d] = iso.split("-").map(Number);
    return `${d}. ${months[m - 1]} ${y}.`;
  }

  function escapeHtml(str) {
    return String(str).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        }[c])
    );
  }

  function likesOf(pin) {
    return pin.likes + (state.liked.has(pin.id) ? 1 : 0);
  }

  let toastTimer;
  function toast(message) {
    toastEl.textContent = message;
    toastEl.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("is-visible"), 2400);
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

  /* ---------- Kolekcije (chips) ---------- */
  function renderChips() {
    const all = ["Home"].concat(COLLECTIONS);
    chips.innerHTML = all
      .map(
        (name) =>
          `<button class="chip" type="button" data-collection="${escapeHtml(
            name
          )}" aria-pressed="${name === state.collection}">${escapeHtml(
            name
          )}</button>`
      )
      .join("");
  }

  chips.addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    state.collection = chip.dataset.collection;
    chips
      .querySelectorAll(".chip")
      .forEach((c) => c.setAttribute("aria-pressed", String(c === chip)));
    applyFilters();
  });

  /* ---------- Kartice ---------- */
  const cardCache = new Map();

  function createCard(pin) {
    const card = document.createElement("article");
    card.className = "pin";
    card.tabIndex = 0;
    card.dataset.id = pin.id;
    card.setAttribute("aria-label", pin.title || "Slika");

    const w = pin.width || 3;
    const h = pin.height || 4;
    const liked = state.liked.has(pin.id);

    card.innerHTML = `
        <div class="pin-media" style="aspect-ratio:${w} / ${h}">
          <div class="slot">${ICON_IMAGE}<span>${w} × ${h}</span></div>
          ${
            pin.src
              ? `<img src="${escapeHtml(pin.src)}" alt="${escapeHtml(
                  pin.title || ""
                )}" loading="lazy" decoding="async" />`
              : ""
          }
          <button class="pin-quick${
            liked ? " is-liked" : ""
          }" type="button" aria-label="Sviđa mi se" aria-pressed="${liked}">${ICON_HEART}</button>
        </div>
        <div class="pin-meta">
          <span class="pin-title">${escapeHtml(
            pin.title || "Bez naslova"
          )}</span>
          <span class="pin-likes${
            liked ? " is-liked" : ""
          }">${ICON_HEART}<b>${formatNumber(likesOf(pin))}</b></span>
        </div>
        <div class="pin-user"><span class="avatar">${escapeHtml(
          pin.user.charAt(0)
        )}</span>${escapeHtml(pin.user)}</div>
      `;

    const img = card.querySelector("img");
    if (img) {
      const done = () => {
        img.classList.add("is-loaded");
        // Kad se slika učita, uzmi njene prave dimenzije
        if (
          pin.width !== img.naturalWidth ||
          pin.height !== img.naturalHeight
        ) {
          pin.width = img.naturalWidth;
          pin.height = img.naturalHeight;
          card.querySelector(
            ".pin-media"
          ).style.aspectRatio = `${pin.width} / ${pin.height}`;
          scheduleLayout(true);
        }
      };
      if (img.complete && img.naturalWidth) done();
      else img.addEventListener("load", done, { once: true });
      // Ako slika ne postoji s jednom ekstenzijom, probaj sljedeću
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
    }

    return card;
  }

  function getCard(pin) {
    if (!cardCache.has(pin.id)) cardCache.set(pin.id, createCard(pin));
    return cardCache.get(pin.id);
  }

  function refreshCardLikes(pin) {
    const card = cardCache.get(pin.id);
    if (!card) return;
    const liked = state.liked.has(pin.id);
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
      card.style.setProperty(
        "--delay",
        animate ? Math.min(i, 18) * 35 + "ms" : "0ms"
      );
      if (!animate) card.style.animation = "none";
      else card.style.animation = "";

      let shortest = 0;
      for (let c = 1; c < count; c++)
        if (heights[c] < heights[shortest] - 0.01) shortest = c;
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
  function applyFilters() {
    const q = state.query.trim().toLowerCase();
    state.visible = PINS.filter((pin) => {
      const inCollection =
        state.collection === "Home" || pin.collection === state.collection;
      if (!inCollection) return false;
      if (!q) return true;
      return [pin.title, pin.user, pin.collection].some(
        (v) => v && v.toLowerCase().includes(q)
      );
    });
    layout(true);
  }

  let searchTimer;
  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.query = searchInput.value;
      applyFilters();
    }, 160);
  });

  // "/" fokusira pretragu
  document.addEventListener("keydown", (e) => {
    const typing = /INPUT|TEXTAREA/.test(document.activeElement.tagName);
    if (e.key === "/" && !typing && !isAnyOverlayOpen()) {
      e.preventDefault();
      searchInput.focus();
    }
  });

  /* ---------- Lajkovi ---------- */
  function toggleLike(pin) {
    if (state.liked.has(pin.id)) state.liked.delete(pin.id);
    else state.liked.add(pin.id);
    refreshCardLikes(pin);
    if (state.openIndex > -1 && state.visible[state.openIndex] === pin)
      renderViewerLikes(pin, true);
  }

  /* ---------- Klik na karticu ---------- */
  grid.addEventListener("click", (e) => {
    const card = e.target.closest(".pin");
    if (!card) return;
    const pin = PINS.find((p) => p.id === Number(card.dataset.id));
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
    const pin = PINS.find((p) => p.id === Number(card.dataset.id));
    openViewer(state.visible.indexOf(pin));
  });

  /* ---------- Pregled slike ---------- */
  let lastFocus = null;

  function renderViewerLikes(pin, bump) {
    const liked = state.liked.has(pin.id);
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
    viewerSize.textContent =
      pin.width && pin.height ? `${pin.width} × ${pin.height}` : "—";
    viewerDate.textContent = formatDate(pin.date);

    // Slika ili prazno mjesto
    viewerMedia.querySelector(".slot")?.remove();
    if (pin.src) {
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

    downloadBtn.disabled = !pin.src;
    renderViewerLikes(pin, false);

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
    document.body.classList.add("is-locked");
    likeBtn.focus({ preventScroll: true });
  }

  function closeViewer() {
    viewer.classList.remove("is-open");
    viewer.setAttribute("aria-hidden", "true");
    document.body.classList.remove("is-locked");
    state.openIndex = -1;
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
    if (pin && !state.liked.has(pin.id)) toggleLike(pin);
  });

  /* ---------- Preuzimanje ---------- */
  downloadBtn.addEventListener("click", async () => {
    const pin = state.visible[state.openIndex];
    if (!pin || !pin.src) return;

    const ext = (pin.src.split("?")[0].match(/\.(\w{3,4})$/) || [, "jpg"])[1];
    const name = `xsevy-${(pin.title || "slika")
      .toLowerCase()
      .replace(/[^a-z0-9čćžšđ]+/gi, "-")}.${ext}`;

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
  const AUTH_TITLES = {
    login: "Dobro došao nazad",
    register: "Napravi svoj račun",
  };

  function setAuthTab(tab) {
    segmented.dataset.active = tab;
    segmented
      .querySelectorAll("[data-auth-tab]")
      .forEach((b) =>
        b.setAttribute("aria-selected", String(b.dataset.authTab === tab))
      );
    loginForm.hidden = tab !== "login";
    registerForm.hidden = tab !== "register";
    authTitle.textContent = AUTH_TITLES[tab];
    clearErrors(loginForm);
    clearErrors(registerForm);
    const form = tab === "login" ? loginForm : registerForm;
    setTimeout(
      () => form.querySelector("input").focus({ preventScroll: true }),
      60
    );
  }

  function openAuth(tab) {
    lastFocus = document.activeElement;
    setAuthTab(tab);
    authModal.classList.add("is-open");
    authModal.setAttribute("aria-hidden", "false");
    document.body.classList.add("is-locked");
  }

  function closeAuth() {
    authModal.classList.remove("is-open");
    authModal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("is-locked");
    loginForm.reset();
    registerForm.reset();
    if (lastFocus) lastFocus.focus({ preventScroll: true });
  }

  document.addEventListener("click", (e) => {
    const opener = e.target.closest("[data-auth-open]");
    if (opener) return openAuth(opener.dataset.authOpen);

    const tab = e.target.closest("[data-auth-tab]");
    if (tab) return setAuthTab(tab.dataset.authTab);

    if (e.target.closest("[data-auth-close]")) closeAuth();
    if (e.target.closest("[data-logout]")) logout();
  });

  function clearErrors(form) {
    form.querySelector(".form-error").textContent = "";
    form
      .querySelectorAll(".is-invalid")
      .forEach((el) => el.classList.remove("is-invalid"));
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

  const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

  registerForm.addEventListener("submit", (e) => {
    e.preventDefault();
    clearErrors(registerForm);
    const f = registerForm.elements;
    const name = f.name.value.trim();
    const email = f.email.value.trim().toLowerCase();
    const password = f.password.value;
    const confirm = f.confirm.value;

    if (name.length < 2)
      return fail(registerForm, "name", "Upiši ime (bar 2 slova).");
    if (!isEmail(email))
      return fail(registerForm, "email", "Email adresa nije ispravna.");
    if (state.users.some((u) => u.email === email))
      return fail(registerForm, "email", "Račun s ovim emailom već postoji.");
    if (password.length < 6)
      return fail(
        registerForm,
        "password",
        "Lozinka mora imati bar 6 znakova."
      );
    if (password !== confirm)
      return fail(registerForm, "confirm", "Lozinke se ne podudaraju.");

    const user = { name, email, password };
    state.users.push(user);
    signIn(user);
    toast(`Dobro došao, ${name}`);
  });

  loginForm.addEventListener("submit", (e) => {
    e.preventDefault();
    clearErrors(loginForm);
    const f = loginForm.elements;
    const email = f.email.value.trim().toLowerCase();
    const password = f.password.value;

    if (!isEmail(email))
      return fail(loginForm, "email", "Email adresa nije ispravna.");
    if (!password) return fail(loginForm, "password", "Upiši lozinku.");

    const user = state.users.find(
      (u) => u.email === email && u.password === password
    );
    if (!user) return fail(loginForm, null, "Pogrešan email ili lozinka.");

    signIn(user);
    toast(`Zdravo opet, ${user.name}`);
  });

  function signIn(user) {
    state.currentUser = user;
    renderAuthArea();
    closeAuth();
  }

  function logout() {
    state.currentUser = null;
    renderAuthArea();
    toast("Odjavljen si");
  }

  function renderAuthArea() {
    const user = state.currentUser;
    if (user) {
      authArea.innerHTML = `
          <div class="user-chip">
            <span class="avatar">${escapeHtml(user.name.charAt(0))}</span>
            <span class="user-chip-name">${escapeHtml(user.name)}</span>
            <button class="btn btn-ghost" type="button" data-logout>Odjava</button>
          </div>`;
    } else {
      authArea.innerHTML = `
          <button class="btn btn-ghost" type="button" data-auth-open="login">Prijava</button>
          <button class="btn btn-primary" type="button" data-auth-open="register">Registracija</button>`;
    }
  }

  /* ---------- Tastatura ---------- */
  function isAnyOverlayOpen() {
    return (
      viewer.classList.contains("is-open") ||
      authModal.classList.contains("is-open")
    );
  }

  document.addEventListener("keydown", (e) => {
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
  applyFilters();
})();
