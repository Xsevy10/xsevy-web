/* =========================================================
   xsevy — data.js
   ---------------------------------------------------------
   Svaka kategorija ima 30 mjesta za slike. Putanje su već
   upisane, ti samo spremiš sliku pod tim imenom:

     images/fashion/01.jfif ... images/fashion/30.jfif
     images/cars/01.jfif   ... images/cars/30.jfif
     images/gaming/01.jfif ... images/gaming/30.jfif
     images/travel/01.jfif ... images/travel/30.jfif
     images/food/01.jfif   ... images/food/30.jfif

   Koja slika ide pod koji broj piše u GROUPS ispod
   (npr. fashion 01–10 je streetwear).

   Ako slika još ne postoji, na stranici se vidi prazno
   polje. Kad je spremiš, pojavi se sama.

   Želiš više ili manje slika? Promijeni brojeve "from" i
   "to" u GROUPS.
   ========================================================= */

// Ekstenzija svih slika. Ako kasnije pređeš na .jpg, promijeni samo ovo.
const EXT = "jfif";

// "Home" nije kategorija: to je početni prikaz sa svim slikama.
const COLLECTIONS = ["Fashion", "Cars", "Gaming", "Travel & Nature", "Food"];

// folder = ime foldera u images/, title = naslov koji se vidi na kartici
const GROUPS = [
  {
    collection: "Fashion",
    folder: "fashion",
    from: 1,
    to: 10,
    title: "Streetwear",
  },
  {
    collection: "Fashion",
    folder: "fashion",
    from: 11,
    to: 20,
    title: "Old money",
  },
  {
    collection: "Fashion",
    folder: "fashion",
    from: 21,
    to: 30,
    title: "Casual",
  },

  { collection: "Cars", folder: "cars", from: 1, to: 10, title: "JDM" },
  {
    collection: "Cars",
    folder: "cars",
    from: 11,
    to: 20,
    title: "Sportski auto",
  },
  { collection: "Cars", folder: "cars", from: 21, to: 30, title: "SUV" },

  {
    collection: "Gaming",
    folder: "gaming",
    from: 1,
    to: 15,
    title: "PlayStation 5",
  },
  {
    collection: "Gaming",
    folder: "gaming",
    from: 16,
    to: 30,
    title: "PC setup",
  },

  {
    collection: "Travel & Nature",
    folder: "travel",
    from: 1,
    to: 8,
    title: "Planine",
  },
  {
    collection: "Travel & Nature",
    folder: "travel",
    from: 9,
    to: 16,
    title: "Plaža",
  },
  {
    collection: "Travel & Nature",
    folder: "travel",
    from: 17,
    to: 23,
    title: "Šuma",
  },
  {
    collection: "Travel & Nature",
    folder: "travel",
    from: 24,
    to: 30,
    title: "Zalazak sunca",
  },

  { collection: "Food", folder: "food", from: 1, to: 30, title: "Food" },
];

const USERS = [
  "lina.m",
  "arvid",
  "noor.studio",
  "mila_k",
  "teodor",
  "june.raw",
  "sasha.v",
  "emir.h",
  "ana.lux",
  "kaito",
  "rhea",
  "dorian.p",
  "lea.frames",
  "oskar",
  "ines.b",
  "yara",
];

// Visine za prazna polja dok slika ne stigne (prava veličina se uzme iz slike)
const HEIGHTS = [800, 900, 600, 750, 1000, 700, 840, 520, 960, 640];

/* ---------- Pravljenje liste (ovo ne moraš dirati) ---------- */
const PINS = (function () {
  // Daje "nasumičan" ali uvijek isti broj za svaku sliku
  function hash(n) {
    let x = (n * 2654435761) % 4294967296;
    x = (x ^ (x >>> 15)) >>> 0;
    return x % 1000;
  }

  const perCollection = {};
  GROUPS.forEach((g) => {
    const list = (perCollection[g.collection] =
      perCollection[g.collection] || []);
    for (let n = g.from; n <= g.to; n++) {
      const num = String(n).padStart(2, "0");
      list.push({
        src: `images/${g.folder}/${num}.${EXT}`,
        title: g.title,
        collection: g.collection,
        n: n,
      });
    }
  });

  // Kategorije se miješaju jedna za drugom, kao na Pinterestu
  const result = [];
  const lists = COLLECTIONS.map((c) => perCollection[c] || []);
  const longest = Math.max(...lists.map((l) => l.length));
  let id = 1;
  const start = new Date("2026-12-15");

  for (let i = 0; i < longest; i++) {
    lists.forEach((list, c) => {
      const item = list[i];
      if (!item) return;
      const seed = hash(id);
      const date = new Date(start);
      date.setDate(start.getDate() - Math.floor(id / 2));
      result.push({
        id: id,
        src: item.src,
        title: item.title,
        user: USERS[hash(id + 101) % USERS.length],
        collection: item.collection,
        width: 600,
        height: HEIGHTS[seed % HEIGHTS.length],
        likes: 20 + (hash(id + 7) % 580),
        date: date.toISOString().slice(0, 10),
      });
      id++;
    });
  }
  return result;
})();
