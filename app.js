/* Quiz Specie — logica dell'app (JavaScript semplice, nessuna libreria) */
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $("#app");
let M = null;              // manifest dal server
let Q = null;              // stato del quiz in corso
const perId = new Map();
const STATICO = !!window.QS_STATICO;  // versione web (GitHub Pages): niente server, niente pagina Aree

/* ------------------------------------------------------------ utilità */

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function norm(s) {
  return String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[’']/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  let prec = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prec[j] + 1, cur[j - 1] + 1, prec[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prec = cur;
  }
  return prec[n];
}

const caso = (arr) => arr[Math.floor(Math.random() * arr.length)];
function mescola(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const archivio = {
  leggi(k, def) { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } },
  scrivi(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* privato */ } },
};
const CHIAVE_STAT = "qs-statistiche-v1";
const CHIAVE_IMPOST = "qs-impostazioni-v1";
let STAT = archivio.leggi(CHIAVE_STAT, {});
// set personali di specie, salvati nel browser: [{ nome, specie: [id…] }]
const CHIAVE_SET = "qs-set-v1";
let SET = archivio.leggi(CHIAVE_SET, []);
const salvaSet = () => archivio.scrivi(CHIAVE_SET, SET);
const SITO_ONLINE = "https://lucasantinieco.github.io/Wild-Guess/";   // i link di condivisione puntano sempre al sito

/* ------------------------------------------------------------ lingua (italiano / inglese) */
const CHIAVE_LINGUA = "qs-lingua";
let LINGUA = archivio.leggi(CHIAVE_LINGUA, "it");
const L = (it, en) => (LINGUA === "en" ? en : it);
const GRUPPI_EN = { Uccelli: "Birds", Mammiferi: "Mammals", Rettili: "Reptiles", Anfibi: "Amphibians" };
const nomeGruppo = (g) => L(g, GRUPPI_EN[g] || g);
// i nomi delle specie: s.comune è sempre quello della lingua scelta (se manca l'inglese resta l'italiano)
function applicaLingua() {
  for (const s of M?.specie || []) {
    if (s.it === undefined) s.it = s.comune;
    s.comune = LINGUA === "en" && s.en ? s.en : s.it;
    s.alt = LINGUA === "en" ? s.it : s.en || "";   // l'altro nome viene comunque accettato come risposta
  }
  document.documentElement.lang = LINGUA;
  const titolo = L("Wild Guess – Tetrapodi d'Italia", "Wild Guess – Tetrapods of Italy");
  document.title = titolo;
  const logo = $("header .logo");
  if (logo) logo.innerHTML = `🪶 <strong>Wild Guess</strong> <span class="sottotitolo">– ${L("Tetrapodi d'Italia", "Tetrapods of Italy")}</span>`;
  const nav = { home: ["Gioca", "Play"], esplora: ["Studia", "Study"], aree: ["Aree", "Areas"], statistiche: ["Statistiche", "Stats"], crediti: ["Crediti", "Credits"] };
  $$("nav button[data-vai]").forEach((b) => (b.textContent = L(...nav[b.dataset.vai])));
  if (STATICO) $('nav button[data-vai="aree"]')?.remove();
  const bl = $("#lingua");
  if (bl) { bl.textContent = LINGUA === "en" ? "🌐 IT" : "🌐 EN"; bl.title = L("Switch to English", "Passa all'italiano"); }
}
function cambiaLingua() {
  LINGUA = LINGUA === "en" ? "it" : "en";
  archivio.scrivi(CHIAVE_LINGUA, LINGUA);
  applicaLingua();
  if (!Q) vai($("nav button.attivo")?.dataset.vai || "home");
}

function registra(id, giusta) {
  const s = STAT[id] || { v: 0, g: 0, serie: 0, u: 0 };
  s.v++; if (giusta) { s.g++; s.serie++; } else s.serie = 0;
  s.u = Date.now();
  STAT[id] = s;
  archivio.scrivi(CHIAVE_STAT, STAT);
}

/* peso per la scelta "adattiva": più errori => compare più spesso */
function peso(id) {
  const s = STAT[id];
  if (!s || !s.v) return 2.5;
  const err = 1 - s.g / s.v;
  return Math.max(0.25, 1 + 4 * err - 0.25 * Math.min(s.serie, 4));
}

/* ------------------------------------------------------------ moduli */

function moduli() {
  const out = [{ val: "tutto", nome: L("Tutte le specie", "All species") }];
  M.gruppi.forEach((g) => out.push({ val: "g:" + g, nome: nomeGruppo(g), tipo: L("Gruppi", "Groups") }));
  M.aree.forEach((a) => out.push({ val: "a:" + a.nome, nome: a.nome, tipo: L("Aree", "Areas") }));
  SET.forEach((x) => out.push({ val: "p:" + x.nome, nome: "⭐ " + x.nome, tipo: L("I miei set", "My sets") }));
  return out;
}

function specieDi(mod) {
  if (!mod || mod === "tutto") return M.specie;
  if (mod.startsWith("g:")) { const g = mod.slice(2); return M.specie.filter((s) => s.gruppi.includes(g)); }
  if (mod.startsWith("a:")) {
    const a = M.aree.find((x) => x.nome === mod.slice(2));
    return a ? a.specie.map((id) => perId.get(id)).filter(Boolean) : [];
  }
  if (mod.startsWith("p:")) {
    const x = SET.find((y) => y.nome === mod.slice(2));
    return x ? x.specie.map((id) => perId.get(id)).filter(Boolean) : [];
  }
  return [];
}

const CLASSI_IT = { Aves: "Uccelli", Mammalia: "Mammiferi", Reptilia: "Rettili", Amphibia: "Anfibi" };
const CLASSI_EN = { Aves: "Birds", Mammalia: "Mammals", Reptilia: "Reptiles", Amphibia: "Amphibians" };
const nomeClasse = (c) => L(CLASSI_IT[c], CLASSI_EN[c]) || c;
// "Cetartiodactyla (cetacei)" -> "Cetartiodactyla (cetaceans)" in inglese
const nomeOrdine = (o) => LINGUA === "it" ? o : String(o).replace("(cetacei)", "(cetaceans)").replace("(ungulati)", "(ungulates)");

/* ---- risposta con un livello tassonomico più alto (solo "Scrivo il nome"): punti parziali ---- */
const PUNTI_LIVELLO = { genere: 0.75, famiglia: 0.5, ordine: 0.25, classe: 0.1 };
const ORDINI_ALIAS = {
  Passeriformes: ["passeriformi", "passeracei", "passerines", "songbirds"],
  Strigiformes: ["strigiformi", "rapaci notturni", "owls"],
  Accipitriformes: ["accipitriformi", "rapaci diurni", "raptors"],
  Falconiformes: ["falconiformi", "falchi", "falcons"],
  Anseriformes: ["anseriformi", "waterfowl"],
  Piciformes: ["piciformi", "picchi", "woodpeckers"],
  Charadriiformes: ["caradriiformi", "shorebirds", "waders"],
  Columbiformes: ["columbiformi", "pigeons and doves"],
  Galliformes: ["galliformi", "gamebirds"],
  Rodentia: ["roditori", "rodents"],
  Chiroptera: ["chirotteri", "pipistrelli", "bats"],
  Carnivora: ["carnivori", "carnivores"],
  "Cetartiodactyla (ungulati)": ["artiodactyla", "artiodattili", "cetartiodattili", "ungulati", "even-toed ungulates", "ungulates"],
  "Cetartiodactyla (cetacei)": ["artiodactyla", "cetartiodattili", "cetacea", "cetacei", "cetaceans", "whales and dolphins"],
  Eulipotyphla: ["insettivori", "eulipotifli", "insectivores"],
  Lagomorpha: ["lagomorfi", "lagomorphs"],
  Squamata: ["squamati", "squamates"],
  Testudines: ["testuggini", "cheloni", "tartarughe", "turtles", "tortoises"],
  Anura: ["anuri", "rane e rospi", "frogs", "frogs and toads", "anurans"],
  Caudata: ["urodeli", "caudati", "salamandre e tritoni", "salamanders", "urodeles"],
};
const CLASSI_ALIAS = {
  Aves: ["aves", "uccelli", "uccello", "birds", "bird"],
  Mammalia: ["mammalia", "mammiferi", "mammifero", "mammals", "mammal"],
  Reptilia: ["reptilia", "rettili", "rettile", "reptiles", "reptile"],
  Amphibia: ["amphibia", "anfibi", "anfibio", "amphibians", "amphibian"],
};
function nomiTaxon(livello, nome) {
  if (!nome) return [];
  if (livello === "genere") return [norm(nome)];
  if (livello === "famiglia") return [nome, nome.replace(/idae$/i, "idi"), nome.replace(/idae$/i, "ids")].map(norm);
  if (livello === "ordine") { const base = nome.replace(/ \(.*\)$/, ""); return [base, base.replace(/iformes$/i, "iformi"), ...(ORDINI_ALIAS[nome] || [])].map(norm); }
  return (CLASSI_ALIAS[nome] || [nome]).map(norm);
}
const taxonDi = (s) => ({ genere: (s.sci || "").split(" ")[0], famiglia: s.famiglia, ordine: s.ordine, classe: classe(s) });
const simileA = (t, n) => t === n || (n.length >= 6 && levenshtein(t, n) <= 1);
// il testo è il genere, la famiglia, l'ordine o la classe della specie? (il livello più basso vince)
function livelloTaxon(t, s, esatto) {
  const tx = taxonDi(s);
  for (const liv of ["genere", "famiglia", "ordine", "classe"])
    if (nomiTaxon(liv, tx[liv]).some((n) => esatto ? t === n : simileA(t, n))) return { livello: liv, nome: liv === "classe" ? nomeClasse(tx[liv]) : tx[liv] };
  return null;
}
function taxonQualsiasi(t, esatto) {
  for (const o of M.specie) { const r = livelloTaxon(t, o, esatto); if (r) return r; }
  return null;
}
// prima i nomi scritti giusti (così «Corvidae» non diventa «Cervidae»), poi con un errore di battitura
function taxonRisposta(t, s) {
  const mio = livelloTaxon(t, s, true);
  if (mio) return { mio };
  const altro = taxonQualsiasi(t, true);
  if (altro) return { altro };
  return { mio: livelloTaxon(t, s, false), altro: taxonQualsiasi(t, false) };
}
const LIVELLO_IT = { genere: ["Genere giusto!", "il genere", "un genere, ma non quello giusto"], famiglia: ["Famiglia giusta!", "la famiglia", "una famiglia, ma non quella giusta"], ordine: ["Ordine giusto!", "l'ordine", "un ordine, ma non quello giusto"], classe: ["Classe giusta!", "la classe", "una classe, ma non quella giusta"] };
const LIVELLO_EN = { genere: ["Right genus!", "the genus", "a genus, but not the right one"], famiglia: ["Right family!", "the family", "a family, but not the right one"], ordine: ["Right order!", "the order", "an order, but not the right one"], classe: ["Right class!", "the class", "a class, but not the right one"] };
const testoLivello = (liv, k) => L(LIVELLO_IT[liv][k], LIVELLO_EN[liv][k]);
const numero = (x) => (+x).toLocaleString(LINGUA === "it" ? "it-IT" : "en-GB", { maximumFractionDigits: 2 });

/* ---- qualifica finale in base alla percentuale di punti (soglie minime, dalla più alta) ---- */
const QUALIFICHE = [
  { min: 99, img: "img/darwin.svg",
    it: ["Reincarnazione di Darwin", "Hai appena aggiunto un capitolo all'«Origine delle specie». Il Beagle ti aspetta in porto."],
    en: ["Darwin Reincarnated", "You just added a chapter to «On the Origin of Species». The Beagle is waiting for you in the harbour."] },
  { min: 90, img: "img/wallace.svg",
    it: ["Wallace, l'eterno secondo", "Bravissimo, ma la gloria se l'è presa un altro. Storia già vista."],
    en: ["Wallace, the Eternal Runner-up", "Brilliant, but someone else took the glory. We've seen this story before."] },
  { min: 80, img: "img/linneo.svg",
    it: ["Linneo in persona", "Dai un nome in latino anche alle briciole sul tavolo."],
    en: ["Linnaeus in the Flesh", "You give Latin names even to the crumbs on the table."] },
  { min: 65, img: "img/naturalista.svg",
    it: ["Apprendista naturalista", "Taccuino pieno di appunti e qualche punto interrogativo: ancora un paio di uscite sul campo e Darwin ti prende a bordo del Beagle."],
    en: ["Apprentice Naturalist", "A notebook full of notes and a few question marks: a couple more field trips and Darwin will take you aboard the Beagle."] },
  { min: 50, img: "img/escursionista.svg",
    it: ["Escursionista appassionato", "Per te ogni uccellino è un passero e ogni rapace è un'aquila."],
    en: ["Keen Hiker", "To you every little bird is a sparrow and every raptor is an eagle."] },
  { min: 35, img: "img/turista.svg",
    it: ["Turista in infradito", "Almeno il gabbiano che ti ha rubato il panino l'hai riconosciuto."],
    en: ["Tourist in Flip-flops", "At least you recognised the gull that stole your sandwich."] },
  { min: 20, img: "img/piccione.svg",
    it: ["Tutto è un piccione", "Per te ogni uccello è un piccione e ogni mammifero è «tipo un cane, ma strano»."],
    en: ["Everything Is a Pigeon", "To you every bird is a pigeon and every mammal is «like a dog, but weird»."] },
  { min: 0, img: "img/talpa.svg",
    it: ["Cieco come una talpa", "Hai giocato a occhi chiusi?"],
    en: ["Blind as a Mole", "Did you play with your eyes shut?"] },
];
const qualificaPer = (perc) => QUALIFICHE.find((q) => perc >= q.min) || QUALIFICHE[QUALIFICHE.length - 1];
function immagineQualifica(q) {
  if (q.img && !q.fonte) return { src: q.img, credito: "" };   // illustrazioni disegnate per l'app
  if (q.img) return { src: q.img, pos: q.pos, credito: `<div class="credito">🖼️ ${L("Ritratto in pubblico dominio", "Public-domain portrait")} · <a href="${q.fonte}" target="_blank" rel="noopener">Wikimedia Commons</a></div>` };
  const s = perId.get(q.specie);
  if (!s?.foto.length) return null;
  return { src: s.foto[0], credito: creditoFoto(s.foto[0]) };
}
// toglie dal modulo le specie degli ordini esclusi
function filtraOrdini(pool, esclusi) {
  if (!esclusi?.length) return pool;
  const ex = new Set(esclusi);
  return pool.filter((s) => !ex.has(s.ordine || "?"));
}

function selectModuli(id, valore) {
  const gruppi = {};
  moduli().forEach((m) => { (gruppi[m.tipo || ""] ||= []).push(m); });
  let html = `<select id="${id}">`;
  for (const [tipo, lista] of Object.entries(gruppi)) {
    if (tipo) html += `<optgroup label="${esc(tipo)}">`;
    for (const m of lista) {
      const n = specieDi(m.val).length;
      html += `<option value="${esc(m.val)}" ${m.val === valore ? "selected" : ""}>${esc(m.nome)} (${n})</option>`;
    }
    if (tipo) html += `</optgroup>`;
  }
  return html + `</select>`;
}

/* ------------------------------------------------------------ navigazione */

const pagine = { home, esplora, aree, statistiche, crediti, set: paginaSet };
if (STATICO) delete pagine.aree;
function vai(p, ...arg) {
  Q = p === "quiz" ? Q : null;
  $$("nav button").forEach((b) => b.classList.toggle("attivo", b.dataset.vai === p));
  window.scrollTo(0, 0);
  (pagine[p] || home)(...arg);
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-vai]");
  if (b) { e.preventDefault(); vai(b.dataset.vai); }
});

// foto sparita (rinominata o cancellata con la pagina aperta): rilegge le cartelle e la sostituisce
let ricaricaInCorso = null;
document.addEventListener("error", async (e) => {
  const im = e.target;
  if (im.tagName !== "IMG" || !(im.getAttribute("src") || "").startsWith("/media/") || im.dataset.riprovata) return;
  im.dataset.riprovata = "1";
  ricaricaInCorso = ricaricaInCorso || carica().finally(() => setTimeout(() => (ricaricaInCorso = null), 5000));
  await ricaricaInCorso;
  const d = Q?.domande?.[Q.i];
  const nuova = d && M.specie.find((x) => x.id === d.s.id);
  if (im.closest("#media") && nuova?.foto.length) {
    d.s = nuova;
    const url = caso(nuova.foto);
    if (d.tipo === "both") d.media.img = url; else d.media = url;
    im.src = url;
  } else {
    im.remove();
  }
}, true);

async function carica() {
  try {
    M = await fetch(STATICO ? "manifest.json" : "/api/manifest").then((r) => r.json());
  } catch (e) {
    app.innerHTML = L(`<div class="card"><h1>Server non raggiungibile</h1><p>Avvia l'app con <code>python3 avvia.py</code>.</p></div>`,
      `<div class="card"><h1>Server not reachable</h1><p>Start the app with <code>python3 avvia.py</code>.</p></div>`);
    return false;
  }
  perId.clear();
  M.specie.forEach((s) => perId.set(s.id, s));
  applicaLingua();
  return true;
}

/* ------------------------------------------------------------ HOME */

function home() {
  if (M.errore) { app.innerHTML = `<div class="card"><h1>${L("Problema", "Problem")}</h1><p>${esc(M.errore)}</p></div>`; return; }
  // impostazioni salvate sopra quelle predefinite (alcune pagine salvano solo il modulo scelto)
  const imp = { modulo: "tutto", tipo: "foto", risposta: "scrivi", n: "20", adattivo: true, aiuto: false, ripeti: true, difficolta: "alta", ...archivio.leggi(CHIAVE_IMPOST, {}) };
  if (!moduli().some((m) => m.val === imp.modulo)) imp.modulo = "tutto";
  const nFoto = M.specie.reduce((a, s) => a + s.foto.length, 0);
  const nSuoni = M.specie.reduce((a, s) => a + s.suoni.length, 0);

  app.innerHTML = `
    <h1>${L("Allenati a riconoscere le specie", "Practise identifying species")}</h1>
    <p class="muto">${M.specie.length} ${L("specie", "species")} · ${nFoto} ${L("foto", "photos")} · ${nSuoni} ${L("suoni", "sounds")}</p>
    <div class="card" style="margin-top:16px">
      <div class="campo"><span class="etichetta">${L("Modulo", "Module")}</span>${selectModuli("modulo", imp.modulo)}
        <div class="piccolo" style="margin-top:6px"><a href="#" data-vai="set">⭐ ${SET.length ? L(`I miei set (${SET.length})`, `My sets (${SET.length})`) : L("Crea un set di specie su misura", "Create your own species set")}</a></div></div>
      <div class="campo" id="campo-ordini"></div>
      <div class="campo"><span class="etichetta">${L("Cosa riconoscere", "What to identify")}</span>
        <div class="scelte" id="tipo">
          ${pill("tipo", "foto", L("📷 Foto", "📷 Photos"), imp.tipo)}${pill("tipo", "suoni", L("🔊 Suoni (uccelli)", "🔊 Sounds (birds)"), imp.tipo)}${pill("tipo", "insieme", L("📷+🔊 Foto + suono (se c'è)", "📷+🔊 Photo + sound (if any)"), imp.tipo)}${pill("tipo", "misto", L("🔀 Misto", "🔀 Mixed"), imp.tipo)}
        </div><div class="muto piccolo" id="info-tipo" style="margin-top:6px"></div></div>
      <div class="campo"><span class="etichetta">${L("Come rispondere", "How to answer")}</span>
        <div class="scelte">
          ${pill("risposta", "scrivi", L("⌨️ Scrivo il nome", "⌨️ Type the name"), imp.risposta)}${pill("risposta", "scelta", L("🔘 Scelta multipla", "🔘 Multiple choice"), imp.risposta)}
        </div><div class="muto piccolo" style="margin-top:6px">${L("Puoi scrivere il nome comune o quello scientifico; piccoli errori di battitura sono tollerati. Se non sai la specie, scrivi il genere (0,75 punti), la famiglia (0,5), l'ordine (0,25) o la classe (0,1).",
       "You can type the common or the scientific name; small typos are tolerated. If you don't know the species, type the genus (0.75 points), family (0.5), order (0.25) or class (0.1).")}</div></div>
      <div class="campo" id="campo-diff"><span class="etichetta">${L("Difficoltà della scelta multipla", "Multiple-choice difficulty")}</span>
        <div class="scelte">
          ${pill("difficolta", "altissima", L("🔥🔥 Altissima", "🔥🔥 Very hard"), imp.difficolta || "alta")}${pill("difficolta", "alta", L("🔥 Alta", "🔥 Hard"), imp.difficolta || "alta")}${pill("difficolta", "media", L("⚖️ Media", "⚖️ Medium"), imp.difficolta || "alta")}${pill("difficolta", "bassa", L("🌱 Bassa", "🌱 Easy"), imp.difficolta || "alta")}
        </div><div class="muto piccolo" id="info-diff" style="margin-top:6px"></div></div>
      <div class="campo"><span class="etichetta">${L("Numero di domande", "Number of questions")}</span>
        <div class="scelte">${["10", "20", "40", "tutte"].map((n) => pill("n", n, n === "tutte" ? L("Tutte le specie", "All species") : n, imp.n)).join("")}</div></div>
      <div class="campo scelte">
        <label><input type="checkbox" id="ripeti" ${imp.ripeti !== false ? "checked" : ""}> ${L("🔁 Riproponi le specie sbagliate finché non le indovino", "🔁 Repeat missed species until I get them right")}</label>
        <label><input type="checkbox" id="adattivo" ${imp.adattivo ? "checked" : ""}> ${L("🧠 Ripeti più spesso le specie che sbaglio", "🧠 Show the species I miss more often")}</label>
        <label><input type="checkbox" id="aiuto" ${imp.aiuto ? "checked" : ""}> ${L("💡 Suggerimenti mentre scrivo", "💡 Suggestions while typing")}</label>
      </div>
      <div class="riga"><button class="primario grande" id="inizia">${L("Inizia", "Start")}</button><span class="spazio"></span>
        <button id="ricarica" title="${L("Rileggi le cartelle (dopo aver aggiunto foto o suoni)", "Re-read the folders (after adding photos or sounds)")}">${L("↻ Rileggi cartelle", "↻ Reload folders")}</button></div>
    </div>
    ${M.ignorati?.length ? `<p class="muto piccolo">⚠️ ${M.ignorati.length} ${L("file ignorati perché in formato non leggibile dal browser (es. .tif)", "files skipped because the browser can't read their format (e.g. .tif)")}: ${M.ignorati.map(esc).join(", ")}</p>` : ""}
  `;

  let esclusi = new Set(imp.ordiniEsclusi || []);
  // pannello degli ordini presenti nel modulo, divisi per classe
  const disegnaOrdini = () => {
    const tutto = specieDi($("#modulo").value);
    const perClasse = {};
    for (const s of tutto) {
      const c = classe(s), o = s.ordine || "?";
      (perClasse[c] ||= {})[o] = (perClasse[c][o] || 0) + 1;
    }
    const nOrdini = Object.values(perClasse).reduce((a, x) => a + Object.keys(x).length, 0);
    const box = $("#campo-ordini");
    box.hidden = nOrdini < 2;
    if (box.hidden) return;
    const aperto = box.querySelector("details")?.open;
    const classi = Object.keys(perClasse).sort((a, b) => nomeClasse(a).localeCompare(nomeClasse(b)));
    box.innerHTML = `<details ${aperto ? "open" : ""}><summary class="etichetta" style="cursor:pointer">${L("Ordini", "Orders")}: <span id="riass-ordini" class="muto" style="font-weight:400"></span></summary>
      <div class="riga" style="margin:8px 0"><button type="button" id="ord-tutti">${L("Tutti", "All")}</button><button type="button" id="ord-nessuno">${L("Nessuno", "None")}</button></div>
      ${classi.map((c) => `<div style="margin:12px 0 6px"><label style="cursor:pointer"><input type="checkbox" class="ord-classe" data-c="${esc(c)}"> <strong>${esc(nomeClasse(c))}</strong></label></div>
        <div class="scelte">${Object.entries(perClasse[c]).sort((a, b) => a[0].localeCompare(b[0])).map(([o, n]) =>
          `<label class="piccolo"><input type="checkbox" class="ord" data-c="${esc(c)}" value="${esc(o)}" ${esclusi.has(o) ? "" : "checked"}>${esc(nomeOrdine(o))} <span class="muto">${n}</span></label>`).join("")}</div>`).join("")}
    </details>`;
    const leggi = () => { $$("#campo-ordini .ord").forEach((el) => el.checked ? esclusi.delete(el.value) : esclusi.add(el.value)); aggiorna(); };
    $$("#campo-ordini .ord").forEach((el) => (el.onchange = leggi));
    $$("#campo-ordini .ord-classe").forEach((el) => (el.onchange = () => {
      $$("#campo-ordini .ord").filter((o) => o.dataset.c === el.dataset.c).forEach((o) => (o.checked = el.checked)); leggi();
    }));
    $("#ord-tutti").onclick = () => { $$("#campo-ordini .ord").forEach((o) => (o.checked = true)); leggi(); };
    $("#ord-nessuno").onclick = () => { $$("#campo-ordini .ord").forEach((o) => (o.checked = false)); leggi(); };
  };

  const aggiorna = () => {
    const tuttoModulo = specieDi($("#modulo").value);
    const pool = filtraOrdini(tuttoModulo, [...esclusi]);
    if (!$("#campo-ordini").hidden) {
      const ord = $$("#campo-ordini .ord"), sel = ord.filter((o) => o.checked).length;
      $("#riass-ordini").textContent = sel === ord.length ? L(`tutti (${ord.length}) — clicca per sceglierne solo alcuni`, `all (${ord.length}) — click to pick only some`)
        : L(`${sel} di ${ord.length} · ${pool.length} specie`, `${sel} of ${ord.length} · ${pool.length} species`);
      $$("#campo-ordini .ord-classe").forEach((c) => {
        const figli = ord.filter((o) => o.dataset.c === c.dataset.c), on = figli.filter((o) => o.checked).length;
        c.checked = on === figli.length; c.indeterminate = on > 0 && on < figli.length;
      });
    }
    $("#inizia").disabled = !pool.length;
    const conFoto = pool.filter((s) => s.foto.length).length;
    const conSuoni = pool.filter((s) => s.suoni.length).length;
    const tipoSel = $("input[name=tipo]:checked")?.value;
    $("#info-tipo").textContent = L(`${conFoto} specie con foto · ${conSuoni} con suoni in questo modulo`, `${conFoto} species with photos · ${conSuoni} with sounds in this module`)
      + (tipoSel === "suoni" && conSuoni < pool.length ? L(` — con questa scelta compaiono solo le ${conSuoni} specie che hanno suoni (gli uccelli)`, ` — with this choice only the ${conSuoni} species with sounds (the birds) appear`) : "")
      + (tipoSel === "insieme" && conSuoni ? L(" — tutte le specie con la foto; per quelle che hanno suoni (gli uccelli) parte anche il verso", " — every species with its photo; for those with sounds (the birds) the call plays too") : "");
    $('input[name=tipo][value=suoni]').disabled = !conSuoni;
    $('input[name=tipo][value=foto]').disabled = !conFoto;
    $('input[name=tipo][value=insieme]').disabled = !conFoto;
    if ($('input[name=tipo]:checked')?.disabled) $('input[name=tipo]:not(:disabled)').checked = true;
    // difficoltà: visibile solo con la scelta multipla; "bassa" solo se il modulo ha più classi
    $("#campo-diff").hidden = $("input[name=risposta]:checked").value !== "scelta";
    const piuOrdini = new Set(pool.map((s) => s.ordine)).size >= 4;   // servono 4 ordini diversi per le 4 opzioni
    $('input[name=difficolta][value=bassa]').disabled = !piuOrdini;
    if ($('input[name=difficolta]:checked')?.disabled) $('input[name=difficolta][value=media]').checked = true;
    const spieg = {
      altissima: L("Le alternative sono specie dello stesso genere o, se non bastano, della stessa famiglia.", "The options are species of the same genus or, if there aren't enough, of the same family."),
      alta: L("Le alternative sono specie della stessa famiglia, possibilmente di generi diversi.", "The options are species of the same family, if possible from different genera."),
      media: L("Le alternative sono della stessa classe (uccelli con uccelli, mammiferi con mammiferi…), ma ognuna di una famiglia diversa.", "The options are of the same class (birds with birds, mammals with mammals…), but each from a different family."),
      bassa: L("Le alternative sono specie del modulo di qualunque classe, ognuna di un ordine diverso.", "The options are species from the module of any class, each from a different order."),
    };
    $("#info-diff").textContent = spieg[$("input[name=difficolta]:checked").value]
      + (piuOrdini ? "" : L(" (Bassa è disponibile solo nei moduli con almeno 4 ordini.)", " (Easy is only available in modules with at least 4 orders.)"));
  };
  $("#modulo").onchange = () => { disegnaOrdini(); aggiorna(); };
  document.querySelectorAll("input[name=risposta], input[name=difficolta], input[name=tipo]").forEach((el) => (el.onchange = aggiorna));
  disegnaOrdini();
  aggiorna();

  if (STATICO) $("#ricarica").remove();
  else $("#ricarica").onclick = async () => { await carica(); home(); };
  $("#inizia").onclick = () => {
    const opz = {
      modulo: $("#modulo").value,
      tipo: $("input[name=tipo]:checked").value,
      risposta: $("input[name=risposta]:checked").value,
      n: $("input[name=n]:checked").value,
      adattivo: $("#adattivo").checked,
      ripeti: $("#ripeti").checked,
      aiuto: $("#aiuto").checked,
      difficolta: $("input[name=difficolta]:checked").value,
      ordiniEsclusi: [...esclusi],
    };
    archivio.scrivi(CHIAVE_IMPOST, opz);
    iniziaQuiz(opz);
  };
}

function pill(nome, val, testo, sel) {
  return `<label><input type="radio" name="${nome}" value="${esc(val)}" ${val === sel ? "checked" : ""}>${testo}</label>`;
}

/* ------------------------------------------------------------ QUIZ */

function iniziaQuiz(opz, soloSpecie = null) {
  const pool = filtraOrdini(specieDi(opz.modulo), opz.ordiniEsclusi);
  const ok = (s) => opz.tipo === "foto" ? s.foto.length : opz.tipo === "suoni" ? s.suoni.length
    : opz.tipo === "insieme" ? s.foto.length : s.foto.length || s.suoni.length;
  let candidati = (soloSpecie || pool).filter(ok);
  if (!candidati.length) { alert(L("Nessuna specie disponibile con queste impostazioni.", "No species available with these settings.")); return; }

  const n = opz.n === "tutte" || soloSpecie ? candidati.length : Math.min(+opz.n, candidati.length);
  // campionamento pesato senza reinserimento (Efraimidis–Spirakis), bilanciato fra classi e ordini
  const strati = pesiStratificati(candidati);
  const scelti = candidati
    .map((s) => ({ s, k: Math.pow(Math.random(), 1 / (strati.get(s.id) * (opz.adattivo ? peso(s.id) : 1))) }))
    .sort((a, b) => b.k - a.k).slice(0, n).map((x) => x.s);

  const domande = mescola(scelti).map((s) => {
    let tipo = { suoni: "snd", foto: "img", insieme: s.suoni.length ? "both" : "img" }[opz.tipo] || null;
    if (!tipo) tipo = s.foto.length && s.suoni.length ? caso(["img", "snd"]) : s.foto.length ? "img" : "snd";
    return { s, tipo, media: nuovoMedia(s, tipo) };
  });
  Q = { opz, pool: pool.length >= 4 ? pool : M.specie, domande, i: 0, giuste: 0, punti: 0, errori: [], fase: "domanda" };
  vai("quiz");
  mostraDomanda();
}
pagine.quiz = () => {};

/* Pesi per un campione stratificato: senza, con «Tutte le specie» metà delle domande sarebbero uccelli e un quarto passeriformi.
   Ogni classe riceve una quota proporzionale alla radice quadrata del suo numero di specie, e dentro la classe ogni ordine
   lo stesso: le classi e gli ordini grandi compaiono ancora più spesso, ma molto meno di prima
   (con tutte le specie: uccelli ~40% invece del 57%, passeriformi ~8% invece del 27%). */
function pesiStratificati(lista) {
  const chiaveOrd = (s) => classe(s) + "|" + (s.ordine || "?");
  const nClasse = {}, nOrdine = {}, radOrdini = {};
  for (const s of lista) { nClasse[classe(s)] = (nClasse[classe(s)] || 0) + 1; nOrdine[chiaveOrd(s)] = (nOrdine[chiaveOrd(s)] || 0) + 1; }
  for (const [o, n] of Object.entries(nOrdine)) { const c = o.split("|")[0]; radOrdini[c] = (radOrdini[c] || 0) + Math.sqrt(n); }
  const pesi = lista.map((s) => { const c = classe(s), no = nOrdine[chiaveOrd(s)]; return Math.sqrt(nClasse[c]) * Math.sqrt(no) / radOrdini[c] / no; });
  const media = pesi.reduce((a, x) => a + x, 0) / pesi.length;   // (normalizzati a media 1: la scala non cambia il campione)
  return new Map(lista.map((s, i) => [s.id, pesi[i] / media]));
}

/* sceglie foto/suono per una domanda, possibilmente diversi da quelli già mostrati */
function nuovoMedia(s, tipo, prima) {
  const altro = (lista, x) => { const a = lista.filter((y) => y !== x); return a.length ? caso(a) : caso(lista); };
  if (tipo === "img") return altro(s.foto, prima);
  if (tipo === "snd") return altro(s.suoni, prima);
  return { img: altro(s.foto, prima?.img), snd: altro(s.suoni, prima?.snd) };
}

function mostraDomanda() {
  const d = Q.domande[Q.i];
  Q.fase = "domanda";
  const tot = Q.domande.length;
  const mediaHtml = d.tipo === "both"
    ? `<div class="media" id="media"><img src="${d.media.img}" alt="${L("Foto da riconoscere", "Photo to identify")}"></div>
       <div class="riga" style="justify-content:center;margin-top:10px"><audio id="audio" controls autoplay src="${d.media.snd.url}" style="width:min(460px,100%)"></audio></div>`
    : d.tipo === "img"
    ? `<div class="media" id="media"><img src="${d.media}" alt="${L("Foto da riconoscere", "Photo to identify")}"></div>`
    : `<div class="media suono"><div class="icona">🔊</div><audio id="audio" controls autoplay src="${d.media.url}"></audio>
         <div class="muto piccolo">${L("Ascolta: di che specie si tratta?", "Listen: which species is it?")}</div></div>`;

  let risposta;
  if (Q.opz.risposta === "scelta") {
    d.opzioni = d.opzioni || opzioniPer(d.s);
    risposta = `<div class="opzioni">${d.opzioni.map((o, k) =>
      `<button data-k="${k}"><span class="n">${k + 1}</span>${esc(o.comune)} ${o.sci ? `<span class="nome-sci piccolo">${esc(o.sci)}</span>` : ""}</button>`).join("")}</div>
      <div class="riga" style="margin-top:10px"><span class="spazio"></span><button id="nonso">${L("Non lo so", "I don't know")}</button></div>`;
  } else {
    risposta = `<form id="f" autocomplete="off">
        <input type="text" id="r" placeholder="${L("Nome comune o scientifico (o genere, famiglia, ordine…)", "Common or scientific name (or genus, family, order…)")}" ${Q.opz.aiuto ? 'list="nomi"' : ""} autocapitalize="off" spellcheck="false">
        <button class="primario">${L("Rispondi", "Answer")}</button><button type="button" id="nonso">${L("Non lo so", "I don't know")}</button>
      </form>${Q.opz.aiuto ? `<datalist id="nomi">${nomiSuggeriti()}</datalist>` : ""}`;
  }

  app.innerHTML = `
    <div class="riga"><strong>${L("Domanda", "Question")} ${Q.i + 1} ${L("di", "of")} ${tot}</strong>${d.ripetizione ? `<span class="badge">🔁 ${L("ripasso", "review")}</span>` : ""}<span class="spazio"></span>
      <span class="muto">✓ ${Q.giuste} · ✗ ${Q.errori.length}${Q.punti !== Q.giuste ? ` · ⭐ ${numero(Q.punti)}` : ""}${Q.opz.ripeti ? ` · 🔁 ${L("da rifare", "to redo")}: ${Q.domande.slice(Q.i).filter((x) => x.ripetizione).length}` : ""}</span>
      <button id="esci" title="${L("Termina il quiz", "End the quiz")}">${L("Termina", "End")}</button></div>
    <div class="barra"><div style="width:${(Q.i / tot) * 100}%"></div></div>
    ${mediaHtml}
    <div class="risposta" id="zona">${risposta}</div>
    <div class="tasti">${Q.opz.risposta === "scelta" ? L("<kbd>1</kbd>–<kbd>4</kbd> per scegliere · ", "<kbd>1</kbd>–<kbd>4</kbd> to choose · ") : ""}${L("<kbd>Invio</kbd> per confermare e passare alla prossima", "<kbd>Enter</kbd> to confirm and go to the next one")}${d.tipo !== "snd" ? L(" · clic sulla foto per ingrandirla", " · click the photo to enlarge it") : ""}</div>`;

  $("#esci").onclick = () => fineQuiz();
  $("#media img")?.addEventListener("click", (e) => e.currentTarget.parentElement.classList.toggle("zoom"));
  $("#nonso").onclick = () => rispondi(null);
  if (Q.opz.risposta === "scelta") {
    $$(".opzioni button").forEach((b) => (b.onclick = () => rispondi(d.opzioni[+b.dataset.k])));
  } else {
    $("#f").onsubmit = (e) => { e.preventDefault(); const v = $("#r").value; if (v.trim()) rispondi(v); };
    setTimeout(() => $("#r")?.focus(), 30);
  }
}

// suggerimenti mentre scrivi: nomi comuni (italiano e inglese), scientifici, generi, famiglie, ordini e classi del modulo
function nomiSuggeriti() {
  const voci = new Map();   // valore -> etichetta
  const metti = (v, etichetta = "") => { if (v && !voci.has(v)) voci.set(v, etichetta); };
  for (const s of Q.pool) { metti(s.comune); metti(s.alt); metti(s.sci); }
  for (const s of Q.pool) {
    metti((s.sci || "").split(" ")[0], L("genere", "genus"));
    metti(s.famiglia, L("famiglia", "family"));
    metti((s.ordine || "").replace(/ \(.*\)$/, ""), L("ordine", "order"));
    metti(nomeClasse(classe(s)), L("classe", "class"));
  }
  return [...voci].map(([v, e]) => `<option value="${esc(v)}"${e ? ` label="${esc(e)}"` : ""}>`).join("");
}

let classePerGruppo = null;
function classe(x) {
  if (x.classe) return x.classe;
  // specie senza classe da GBIF (es. nome scientifico mancante o vecchio): usa la classe più comune del suo gruppo
  if (!classePerGruppo || classePerGruppo.M !== M) {
    const conta = {};
    for (const s of M.specie) if (s.classe) for (const g of s.gruppi) {
      conta[g] = conta[g] || {}; conta[g][s.classe] = (conta[g][s.classe] || 0) + 1;
    }
    classePerGruppo = { M, mappa: Object.fromEntries(Object.entries(conta).map(([g, c]) =>
      [g, Object.entries(c).sort((a, b) => b[1] - a[1])[0][0]])) };
  }
  return classePerGruppo.mappa[x.gruppi[0]] || "g:" + x.gruppi[0];
}

function opzioniPer(s) {
  const genere = (x) => (x.sci || "").split(" ")[0];
  const nelModulo = Q.pool.filter((x) => x.id !== s.id);
  const tutte = M.specie.filter((x) => x.id !== s.id);
  const stessaClasse = (x) => classe(x) === classe(s);
  const diff = Q.opz.difficolta || "alta";
  // livelli da cui pescare le alternative, in ordine: si passa al successivo solo se il precedente non basta
  let livelli;
  const stessaFam = (x) => s.famiglia && x.famiglia === s.famiglia;
  const stessoOrd = (x) => s.ordine && x.ordine === s.ordine;
  if (diff === "altissima") {
    // congeneri, poi confamiliari (anche fuori dal modulo); poi, solo se proprio mancano, stesso ordine e classe
    livelli = [
      [nelModulo, (x) => genere(s) && genere(x) === genere(s)],
      [tutte, (x) => genere(s) && genere(x) === genere(s)],
      [nelModulo, (x) => s.famiglia && x.famiglia === s.famiglia],
      [tutte, (x) => s.famiglia && x.famiglia === s.famiglia],
      [nelModulo, (x) => s.ordine && x.ordine === s.ordine],
      [tutte, (x) => s.ordine && x.ordine === s.ordine],
      [nelModulo, stessaClasse],
      [tutte, stessaClasse],
    ];
  } else if (diff === "alta") {
    // stessa famiglia, ma se possibile ognuna delle 4 opzioni di un genere diverso; poi stesso ordine e classe
    const genDiverso = (x, y) => genere(x) !== genere(y);
    livelli = [
      [nelModulo, stessaFam, genDiverso], [tutte, stessaFam, genDiverso],
      [nelModulo, stessaFam], [tutte, stessaFam],
      [nelModulo, stessoOrd], [tutte, stessoOrd],
      [nelModulo, stessaClasse], [tutte, stessaClasse],
    ];
  } else if (diff === "media") {
    // stessa classe, ma ognuna delle 4 opzioni di una famiglia diversa
    const famDiversa = (x, y) => (x.famiglia || x.id) !== (y.famiglia || y.id);
    livelli = [[nelModulo, stessaClasse, famDiversa], [tutte, stessaClasse, famDiversa], [nelModulo, stessaClasse], [tutte, stessaClasse]];
  } else {
    // qualunque classe, ma ognuna delle 4 opzioni di un ordine diverso
    const ordDiverso = (x, y) => (x.ordine || x.id) !== (y.ordine || y.id);
    livelli = [[nelModulo, () => true, ordDiverso]];
  }
  livelli.push([nelModulo, () => true], [tutte, () => true]);  // ultima risorsa
  const dis = [];
  for (const [lista, simile, distinta] of livelli) {
    for (const x of mescola(lista.filter(simile))) {
      if (dis.length >= 3) break;
      if (dis.includes(x)) continue;
      if (distinta && ![s, ...dis].every((y) => distinta(x, y))) continue;
      dis.push(x);
    }
  }
  return mescola([s, ...dis]);
}

function valuta(testo, s) {
  const t = norm(testo);
  if (!t) return { esito: "no" };
  const nomi = [norm(s.comune), norm(s.sci), norm(s.alt)].filter(Boolean);
  if (nomi.includes(t)) return { esito: "ok" };
  const { mio: tx, altro: sb } = taxonRisposta(t, s);
  if (tx) return { esito: "parziale", ...tx, punti: PUNTI_LIVELLO[tx.livello] };
  const altra = M.specie.find((o) => o.id !== s.id && (norm(o.comune) === t || (o.alt && norm(o.alt) === t) || (o.sci && norm(o.sci) === t)));
  if (altra) return { esito: "no", altra };
  for (const n of nomi) {
    const toll = n.length <= 4 ? 0 : n.length <= 8 ? 1 : 2;
    if (levenshtein(t, n) <= toll) return { esito: "quasi" };
  }
  if (sb) return { esito: "no", nota: `${sb.nome} ${L("è", "is")} ${testoLivello(sb.livello, 2)}.` };
  return { esito: "no" };
}

function rispondi(r) {
  if (Q.fase !== "domanda") return;
  Q.fase = "esito";
  const d = Q.domande[Q.i];
  let v;
  if (r === null) v = { esito: "no", nonso: true };
  else if (typeof r === "object") v = r.id === d.s.id ? { esito: "ok" } : { esito: "no", altra: r };
  else v = valuta(r, d.s);
  d.risposta = typeof r === "string" ? r : r?.comune;
  const giusta = v.esito === "ok" || v.esito === "quasi";   // genere/famiglia/… danno punti, ma la specie resta da imparare
  registra(d.s.id, giusta);
  if (!d.ripetizione) { Q.punti += giusta ? 1 : v.punti || 0; if (giusta) Q.giuste++; else Q.errori.push(d); }
  let riproposta = false;
  if (!giusta && Q.opz.ripeti) {
    // la stessa specie torna fra 3–5 domande (o in fondo), possibilmente con un'altra foto/registrazione
    const restanti = Q.domande.length - Q.i - 1;
    const pos = restanti < 3 ? Q.domande.length : Q.i + 3 + Math.floor(Math.random() * Math.min(3, restanti - 2));
    Q.domande.splice(pos, 0, { s: d.s, tipo: d.tipo, media: nuovoMedia(d.s, d.tipo, d.media), ripetizione: true });
    riproposta = true;
  }

  if (Q.opz.risposta === "scelta") {
    $$(".opzioni button").forEach((b) => {
      const o = d.opzioni[+b.dataset.k];
      b.disabled = true;
      if (o.id === d.s.id) b.classList.add("giusta");
      else if (r && o.id === r.id) b.classList.add("sbagliata");
    });
    $("#nonso").remove();
  } else {
    $("#f").innerHTML = `<input type="text" value="${esc(r || "")}" disabled>`;
  }

  const titolo = { ok: L("✅ Giusto!", "✅ Correct!"), quasi: L("✅ Quasi perfetto", "✅ Almost perfect"),
    parziale: v.livello ? `🟡 ${testoLivello(v.livello, 0)} ${d.ripetizione ? "" : `+${numero(v.punti)} ${L("punti", "points")}`}` : "", no: v.nonso ? L("🤔 Ecco la risposta", "🤔 Here's the answer") : L("❌ Sbagliato", "❌ Wrong") }[v.esito];
  let note = "";
  if (v.esito === "quasi") note = `<div class="piccolo">${L("Attenzione all'ortografia: si scrive", "Watch the spelling: it's")} <strong>${esc(d.s.comune)}</strong>${d.s.sci ? ` / <em>${esc(d.s.sci)}</em>` : ""}.</div>`;
  if (v.altra) note = `<div class="piccolo">${L("Hai risposto", "You answered")} <strong>${esc(v.altra.comune)}</strong>${v.altra.sci ? ` (<em>${esc(v.altra.sci)}</em>)` : ""}: ${L("è un'altra specie.", "that's a different species.")} <a href="#" id="confronta">${L("Confrontale", "Compare them")}</a></div>`;
  if (v.esito === "parziale") note = `<div class="piccolo">${L("Hai indicato", "You named")} ${testoLivello(v.livello, 1)} <em>${esc(v.nome)}</em>${d.ripetizione ? "" : ` (${L("vale", "worth")} ${numero(v.punti)} ${L("invece di 1", "instead of 1")})`}. ${L("La specie è quella qui sopra.", "The species is shown above.")}</div>`;
  if (v.nota) note = `<div class="piccolo">${esc(v.nota)}</div>`;

  // solo suono: dopo la risposta compare la foto al posto dell'icona, sopra la barra dell'audio
  let fotoSuono = null;
  if (d.tipo === "snd" && d.s.foto.length) {
    fotoSuono = caso(d.s.foto);
    const box = $(".media.suono");
    box.querySelector(".icona")?.remove();
    box.querySelector(".muto")?.remove();
    box.classList.add("con-foto");
    box.insertAdjacentHTML("afterbegin", `<img src="${fotoSuono}" alt="${esc(d.s.comune)}" id="foto-suono">`);
    $("#foto-suono").onclick = () => apriDettaglio(d.s, fotoSuono);
  }
  const fotoMostrata = d.tipo === "both" ? d.media.img : d.tipo === "snd" ? fotoSuono : d.media;
  const altreFoto = d.s.foto.filter((f) => f !== fotoMostrata);
  const suono = d.tipo === "img" && d.s.suoni.length ? caso(d.s.suoni) : null;
  const div = document.createElement("div");
  div.className = "esito " + v.esito;
  div.innerHTML = `
    <div class="titolo">${titolo}</div>
    <div style="font-size:1.25rem;margin-top:4px"><strong>${esc(d.s.comune)}</strong> ${d.s.sci ? `<span class="nome-sci">${esc(d.s.sci)}</span>` : ""}</div>
    ${note}
    ${fotoMostrata ? creditoFoto(fotoMostrata) : ""}
    ${riproposta ? `<div class="piccolo">${L("🔁 Te la riproporrò tra poco.", "🔁 It will come back shortly.")}</div>` : ""}
    ${d.tipo === "snd" ? creditoHtml(d.media) : d.tipo === "both" ? creditoHtml(d.media.snd) : ""}
    ${altreFoto.length ? `<div class="miniature">${altreFoto.map((f) => `<img src="${f}" loading="lazy" alt="">`).join("")}</div>` : ""}
    ${suono ? `<div style="margin-top:10px"><div class="piccolo muto">${L("Il suo verso:", "Its call:")}</div><audio controls src="${suono.url}" style="width:min(420px,100%)"></audio>${creditoHtml(suono)}</div>` : ""}
    <div class="riga" style="margin-top:12px"><button class="primario" id="avanti">${Q.i + 1 < Q.domande.length ? L("Avanti →", "Next →") : L("Vedi risultati", "See results")}</button></div>`;
  $("#zona").appendChild(div);
  $$(".miniature img", div).forEach((im) => (im.onclick = () => apriDettaglio(d.s, im.getAttribute("src"))));
  $("#confronta")?.addEventListener("click", (e) => { e.preventDefault(); confronta(d.s, v.altra); });
  $("#avanti").onclick = avanti;
  document.activeElement?.blur();
  div.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function avanti() {
  if (!Q || Q.fase !== "esito") return;
  $("#audio")?.pause();
  Q.i++;
  if (Q.i >= Q.domande.length) fineQuiz(); else mostraDomanda();
}

document.addEventListener("keydown", (e) => {
  if (!Q || $(".velo")) return;
  if (e.key === "Enter" && Q.fase === "esito") { e.preventDefault(); if (!e.repeat) avanti(); return; }
  if (Q.fase === "domanda" && Q.opz.risposta === "scelta" && /^[1-4]$/.test(e.key)) {
    const o = Q.domande[Q.i].opzioni?.[+e.key - 1];
    if (o) rispondi(o);
  }
});

function fineQuiz() {
  const fatte = Q.domande.slice(0, Q.fase === "esito" ? Q.i + 1 : Q.i);
  const tot = fatte.filter((d) => !d.ripetizione).length;  // il punteggio conta solo il primo tentativo
  const ripassi = fatte.length - tot;
  const punti = Q.punti, giuste = Q.giuste;
  const perc = tot ? Math.round((punti / tot) * 1000) / 10 : 0;   // es. 87,5
  const opz = Q.opz;
  const errori = Q.errori;
  Q = null;
  const q = tot ? qualificaPer(perc) : null;
  const im = q && immagineQualifica(q);
  app.innerHTML = `
    <div class="card centro">
      ${q ? `<div class="qualifica">
        ${im ? `<img class="ritratto" src="${im.src}" alt=""${im.pos ? ` style="object-position:${im.pos}"` : ""}>` : ""}
        <div class="nome-qualifica">${esc(L(q.it[0], q.en[0]))}</div>
        <div class="battuta">${esc(L(q.it[1], q.en[1]))}</div>
        ${im?.credito || ""}
      </div>` : ""}
      <div class="risultato-grande">${tot ? `${numero(perc)}%` : "–"}</div>
      <p class="muto">${punti !== giuste ? L(`${numero(punti)} punti su ${tot} · `, `${numero(punti)} points out of ${tot} · `) : ""}${L(`${giuste} giuste al primo colpo su ${tot}`, `${giuste} right first time out of ${tot}`)}${ripassi ? L(` · ${ripassi} ${ripassi === 1 ? "ripasso" : "ripassi"} per sistemare gli errori`, ` · ${ripassi} ${ripassi === 1 ? "review" : "reviews"} to fix the mistakes`) : ""}</p>
      <div class="riga" style="justify-content:center">
        ${errori.length ? `<button class="primario" id="ripeti">${L("Ripassa gli errori", "Review mistakes")} (${errori.length})</button>` : ""}
        <button id="ancora">${L("Nuovo quiz", "New quiz")}</button><button data-vai="home">${L("Cambia impostazioni", "Change settings")}</button>
      </div>
      ${q ? `<details class="scala"><summary>${L("Tutte le qualifiche", "All ranks")}</summary>
        <ol>${QUALIFICHE.map((x, k) => `<li${x === q ? ' class="tua"' : ""}><strong>${esc(L(x.it[0], x.en[0]))}</strong> <span class="muto">${k ? `${x.min}–${QUALIFICHE[k - 1].min}%` : `≥ ${x.min}%`}</span></li>`).join("")}</ol></details>` : ""}
    </div>
    ${errori.length ? `<h2>${L("Da ripassare", "To review")}</h2><div class="griglia">${errori.map((d) => schedaHtml(d.s, false, d.risposta)).join("")}</div>` : ""}`;
  $("#ancora").onclick = () => iniziaQuiz(opz);
  $("#ripeti")?.addEventListener("click", () => iniziaQuiz(opz, [...new Set(errori.map((d) => d.s))]));
  collegaSchede();
}

/* ------------------------------------------------------------ STUDIA */

function esplora() {
  const imp = archivio.leggi(CHIAVE_IMPOST, { modulo: "tutto" });
  app.innerHTML = `
    <h1>${L("Studia", "Study")}</h1>
    <p class="muto">${L(`Sfoglia le specie di un modulo. Con "Nascondi i nomi" puoi usarle come flashcard: clicca una scheda per vedere la risposta.`, `Browse the species of a module. With "Hide names" you can use them as flashcards: click a card to see the answer.`)}</p>
    <div class="riga" style="margin:12px 0">
      <div style="flex:1;min-width:200px">${selectModuli("modulo", imp.modulo)}</div>
      <input type="search" id="filtro" placeholder="${L("Cerca…", "Search…")}" style="flex:1;min-width:160px">
      <label class="scelte"><label><input type="checkbox" id="nascondi"> ${L("🙈 Nascondi i nomi", "🙈 Hide names")}</label></label>
      <button data-vai="set">⭐ ${L("I miei set", "My sets")}${SET.length ? ` (${SET.length})` : ""}</button>
    </div>
    <div class="griglia" id="griglia"></div>`;
  const disegna = () => {
    const f = norm($("#filtro").value);
    const nasc = $("#nascondi").checked;
    const lista = specieDi($("#modulo").value).filter((s) => !f || norm(s.comune + " " + s.alt + " " + s.sci).includes(f));
    $("#griglia").innerHTML = lista.map((s) => schedaHtml(s, nasc)).join("") || `<p class="muto">${L("Nessuna specie.", "No species.")}</p>`;
    collegaSchede();
  };
  $("#modulo").onchange = disegna; $("#filtro").oninput = disegna; $("#nascondi").onchange = disegna;
  disegna();
}

function schedaHtml(s, nascondi, risposta) {
  const foto = s.foto[0];
  return `<div class="scheda" data-id="${esc(s.id)}" data-nascosto="${nascondi ? 1 : 0}">
    <div class="foto" style="${foto ? `background-image:url('${foto.replace(/'/g, "%27")}')` : ""}">${foto ? "" : "🔊"}</div>
    <div class="testo">${nascondi ? `<span class="nascosto">? ? ?</span>` : `<strong>${esc(s.comune)}</strong><br><span class="nome-sci piccolo">${esc(s.sci)}</span>`}
      ${risposta ? `<div class="piccolo" style="color:var(--no)">${L("Tua risposta", "Your answer")}: ${esc(risposta)}</div>` : ""}
      <div style="margin-top:4px">${s.foto.length ? `<span class="badge">📷 ${s.foto.length}</span>` : ""}${s.suoni.length ? `<span class="badge">🔊 ${s.suoni.length}</span>` : ""}</div></div></div>`;
}

function collegaSchede() {
  $$(".scheda").forEach((el) => (el.onclick = () => apriDettaglio(perId.get(el.dataset.id), null, el.dataset.nascosto === "1")));
}

// codice di licenza (come lo dà iNaturalist, es. "cc-by-nc") -> link alla licenza
function urlLicenza(cod) {
  if (!cod) return "";
  if (/^https?:/.test(cod)) return cod;
  const c = String(cod).toLowerCase();
  if (c === "cc0") return "https://creativecommons.org/publicdomain/zero/1.0/";
  if (c === "pd") return "https://creativecommons.org/publicdomain/mark/1.0/";
  if (c.startsWith("cc-")) return `https://creativecommons.org/licenses/${c.slice(3)}/4.0/`;
  return "";
}
function nomeLicenza(cod) {
  if (!cod) return "";
  const m = String(cod).match(/(?:licenses|publicdomain)\/([a-z-]+)\/([\d.]+)/i);
  if (m) return m[1] === "zero" ? "CC0" : `CC ${m[1].toUpperCase()} ${m[2]}`;
  const c = String(cod).toLowerCase();
  return c === "pd" ? L("Pubblico dominio", "Public domain") : c === "cc0" ? "CC0" : c.replace(/^cc-/, "CC ").toUpperCase();
}
const linkLicenza = (cod) => urlLicenza(cod)
  ? `<a href="${esc(urlLicenza(cod))}" target="_blank" rel="noopener">${esc(nomeLicenza(cod))}</a>` : esc(nomeLicenza(cod));

function creditoFoto(url) {
  const c = M.crediti_foto?.[String(url).split("?")[0]];
  if (!c) return "";
  return `<div class="credito">📷 ${esc(c.autore || "")}${c.fonte ? ` · <a href="${esc(c.fonte)}" target="_blank" rel="noopener">${esc(c.id || L("fonte", "source"))}</a>` : ""}${c.licenza ? ` · ${linkLicenza(c.licenza)}` : ""}</div>`;
}

function creditoHtml(snd) {
  const c = snd?.credito;
  if (!c) return "";
  return `<div class="credito">🎙️ ${esc(c.autore || "")}${c.fonte ? ` · <a href="${esc(c.fonte)}" target="_blank" rel="noopener">${esc(c.id || L("fonte", "source"))}</a>` : ""}${c.licenza ? ` · ${linkLicenza(c.licenza)}` : ""}</div>`;
}

function apriDettaglio(s, fotoIniziale, nascondi = false) {
  const velo = document.createElement("div");
  velo.className = "velo";
  const principale = fotoIniziale || s.foto[0];
  velo.innerHTML = `<div class="finestra">
    <div class="riga"><div id="nome">${nascondi ? `<button id="rivela" class="primario">${L("Mostra il nome", "Show the name")}</button>` : nomeHtml(s)}</div><span class="spazio"></span><button id="chiudi">✕</button></div>
    ${principale ? `<div class="media" style="margin-top:12px"><img id="grande" src="${principale}" alt=""></div><div id="cred-foto">${creditoFoto(principale)}</div>` : ""}
    ${s.foto.length > 1 ? `<div class="miniature">${s.foto.map((f) => `<img src="${f}" loading="lazy" alt="">`).join("")}</div>` : ""}
    ${s.suoni.map((x) => `<div style="margin-top:10px"><audio controls preload="none" src="${x.url}" style="width:min(460px,100%)"></audio>${creditoHtml(x)}</div>`).join("")}
    <div class="muto piccolo" style="margin-top:10px">${s.famiglia ? `${L("Famiglia", "Family")}: <em>${esc(s.famiglia)}</em> · ${L("Ordine", "Order")}: <em>${esc(nomeOrdine(s.ordine || "?"))}</em> · ` : ""}${L("Gruppi", "Groups")}: ${s.gruppi.map((g) => esc(nomeGruppo(g))).join(", ")}${s.alt ? ` · ${L("in inglese", "in Italian")}: ${esc(s.alt)}` : ""}${STAT[s.id] ? ` · ${L("le tue risposte", "your answers")}: ${STAT[s.id].g}/${STAT[s.id].v} ${L("giuste", "right")}` : ""}</div>
  </div>`;
  document.body.appendChild(velo);
  const chiudi = () => { $$("audio", velo).forEach((a) => a.pause()); velo.remove(); document.removeEventListener("keydown", esc_); };
  const esc_ = (e) => { if (e.key === "Escape") chiudi(); };
  document.addEventListener("keydown", esc_);
  velo.onclick = (e) => { if (e.target === velo) chiudi(); };
  $("#chiudi", velo).onclick = chiudi;
  $("#rivela", velo)?.addEventListener("click", () => ($("#nome", velo).innerHTML = nomeHtml(s)));
  $$(".miniature img", velo).forEach((im) => (im.onclick = () => { $("#grande", velo).src = im.getAttribute("src"); $("#cred-foto", velo).innerHTML = creditoFoto(im.getAttribute("src")); }));
}
const nomeHtml = (s) => `<span style="font-size:1.3rem;font-weight:700">${esc(s.comune)}</span> <span class="nome-sci">${esc(s.sci)}</span>`;

function confronta(a, b) {
  const velo = document.createElement("div");
  velo.className = "velo";
  const col = (s) => `<div style="flex:1;min-width:240px">${nomeHtml(s)}
    <div class="miniature" style="flex-wrap:wrap">${s.foto.map((f) => `<img src="${f}" style="height:140px" alt="">`).join("")}</div>
    ${s.suoni.slice(0, 2).map((x) => `<audio controls preload="none" src="${x.url}" style="width:100%;margin-top:6px"></audio>`).join("")}</div>`;
  velo.innerHTML = `<div class="finestra"><div class="riga"><strong>${L("Confronto", "Comparison")}</strong><span class="spazio"></span><button id="chiudi">✕</button></div>
    <div class="riga" style="align-items:flex-start;margin-top:10px;gap:20px">${col(a)}${col(b)}</div></div>`;
  document.body.appendChild(velo);
  const chiudi = () => velo.remove();
  velo.onclick = (e) => { if (e.target === velo) chiudi(); };
  $("#chiudi", velo).onclick = chiudi;
}

/* ------------------------------------------------------------ AREE */

function aree() {
  app.innerHTML = `
    <h1>${L("Aree", "Areas")}</h1>
    <p class="muto">${L(`Un'area è un modulo con solo le specie presenti in un luogo (es. una riserva, un lago, il tuo parco).
      Ogni area è un file di testo nella cartella <code>Aree/</code>, con una specie per riga: puoi crearle qui o a mano.`,
      `An area is a module with only the species found in one place (e.g. a reserve, a lake, your park).
      Each area is a text file in the <code>Aree/</code> folder, one species per line: you can create them here or by hand.`)}</p>
    <div class="riga" style="margin:14px 0"><button class="primario" id="nuova">${L("+ Nuova area", "+ New area")}</button></div>
    ${M.aree.length ? `<table><thead><tr><th>${L("Area", "Area")}</th><th>${L("Specie", "Species")}</th><th></th></tr></thead><tbody>
      ${M.aree.map((a, k) => `<tr><td><strong>${esc(a.nome)}</strong>
        ${a.mancanti.length ? `<div class="piccolo" style="color:var(--quasi)">${a.mancanti.length} ${L("nomi senza foto/suoni", "names without photos/sounds")}: ${a.mancanti.map(esc).join(", ")}</div>` : ""}</td>
        <td>${a.specie.length}</td>
        <td style="text-align:right;white-space:nowrap"><button data-gioca="${k}">${L("Gioca", "Play")}</button> <button data-modifica="${k}">${L("Modifica", "Edit")}</button></td></tr>`).join("")}
      </tbody></table>` : `<p class="muto">${L("Nessuna area ancora.", "No areas yet.")}</p>`}`;
  $("#nuova").onclick = () => editorArea(null);
  $$("[data-modifica]").forEach((b) => (b.onclick = () => editorArea(M.aree[+b.dataset.modifica])));
  $$("[data-gioca]").forEach((b) => (b.onclick = () => {
    const imp = archivio.leggi(CHIAVE_IMPOST, {});
    imp.modulo = "a:" + M.aree[+b.dataset.gioca].nome;
    archivio.scrivi(CHIAVE_IMPOST, imp);
    vai("home");
  }));
}

function editorArea(area) {
  const sel = new Set(area ? area.specie : []);
  app.innerHTML = `
    <h1>${area ? L("Modifica area", "Edit area") : L("Nuova area", "New area")}</h1>
    <div class="card">
      <div class="campo"><span class="etichetta">${L("Nome dell'area", "Area name")}</span><input type="text" id="nome" value="${esc(area?.nome || "")}" placeholder="${L("es. Riserva di Castelporziano", "e.g. Castelporziano Reserve")}"></div>
      <div class="campo"><span class="etichetta">${L("Specie presenti", "Species present")} <span class="muto" id="conta"></span></span>
        <div class="riga" style="margin-bottom:8px"><input type="search" id="filtro" placeholder="${L("Cerca…", "Search…")}" style="flex:1;min-width:160px">
          <button id="tutte">${L("Seleziona visibili", "Select visible")}</button><button id="nessuna">${L("Deseleziona visibili", "Deselect visible")}</button></div>
        <div class="lista-check" id="lista"></div></div>
      <div class="campo"><span class="etichetta">${L("Oppure incolla una lista di nomi", "Or paste a list of names")}</span>
        <textarea id="incolla" rows="4" style="width:100%;font:inherit;padding:10px;border-radius:10px;border:1px solid var(--bordo);background:var(--card);color:var(--testo)"
          placeholder="${L("Un nome per riga (comune o scientifico), es. da una checklist. I nomi di specie di cui non hai ancora foto vengono conservati e si attiveranno quando aggiungerai le foto.", "One name per line (common or scientific), e.g. from a checklist. Names of species you don't have photos for yet are kept and will activate once you add photos.")}">${esc((area?.mancanti || []).join("\n"))}</textarea></div>
      <div class="riga"><button class="primario" id="salva">${L("Salva area", "Save area")}</button><button data-vai="aree">${L("Annulla", "Cancel")}</button><span class="spazio"></span>
        ${area ? `<button class="pericolo" id="elimina">${L("Elimina area", "Delete area")}</button>` : ""}</div>
    </div>`;

  const disegna = () => {
    const f = norm($("#filtro").value);
    let html = "";
    for (const g of M.gruppi) {
      const lista = M.specie.filter((s) => s.gruppi[0] === g && (!f || norm(s.comune + " " + s.alt + " " + s.sci).includes(f)));
      if (!lista.length) continue;
      html += `<h3>${esc(nomeGruppo(g))}</h3>` + lista.map((s) => `<label><input type="checkbox" value="${esc(s.id)}" ${sel.has(s.id) ? "checked" : ""}>
        ${esc(s.comune)} <span class="nome-sci piccolo">${esc(s.sci)}</span></label>`).join("");
    }
    $("#lista").innerHTML = html || `<p class="muto">${L("Nessuna specie trovata.", "No species found.")}</p>`;
    $$("#lista input").forEach((c) => (c.onchange = () => { c.checked ? sel.add(c.value) : sel.delete(c.value); conta(); }));
    conta();
  };
  const conta = () => ($("#conta").textContent = `(${sel.size} ${L("selezionate", "selected")})`);
  $("#filtro").oninput = disegna;
  $("#tutte").onclick = () => { $$("#lista input").forEach((c) => sel.add(c.value)); disegna(); };
  $("#nessuna").onclick = () => { $$("#lista input").forEach((c) => sel.delete(c.value)); disegna(); };
  disegna();

  const invia = async (corpo) => {
    const r = await fetch("/api/area", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) }).then((x) => x.json());
    if (r.errore) { alert(r.errore); return; }
    await carica();
    vai("aree");
  };
  $("#salva").onclick = () => {
    const nome = $("#nome").value.trim();
    if (!nome) { alert(L("Dai un nome all'area.", "Give the area a name.")); return; }
    const righe = [...sel].map((id) => perId.get(id)).map((s) => (s.sci ? `${s.it} - ${s.sci}` : s.it));
    $("#incolla").value.split("\n").map((x) => x.trim()).filter(Boolean).forEach((x) => righe.push(x));
    invia({ nome, vecchio_nome: area?.nome, righe });
  };
  $("#elimina")?.addEventListener("click", () => { if (confirm(L(`Eliminare l'area "${area.nome}"? (le foto non vengono toccate)`, `Delete the area "${area.nome}"? (photos are not touched)`))) invia({ nome: area.nome, elimina: true }); });
}

/* ------------------------------------------------------------ I MIEI SET */

function paginaSet() {
  app.innerHTML = `
    <h1>⭐ ${L("I miei set", "My sets")}</h1>
    <p class="muto">${L(`Un set è un gruppo di specie scelto da te (es. «Rapaci notturni», «Esame di zoologia»): compare tra i moduli quando giochi o studi.
      I set restano salvati in questo browser; con 🔗 Condividi ottieni un link che apre il set su qualunque computer (utile anche come copia di riserva).`,
      `A set is a group of species you choose (e.g. "Owls", "Zoology exam"): it shows up among the modules when you play or study.
      Sets are saved in this browser; 🔗 Share gives you a link that opens the set on any computer (also handy as a backup).`)}</p>
    <div class="riga" style="margin:14px 0"><button class="primario" id="nuovo">${L("+ Nuovo set", "+ New set")}</button></div>
    ${SET.length ? `<table><thead><tr><th>${L("Set", "Set")}</th><th>${L("Specie", "Species")}</th><th></th></tr></thead><tbody>
      ${SET.map((x, k) => `<tr><td><strong>${esc(x.nome)}</strong></td><td>${x.specie.filter((id) => perId.has(id)).length}</td>
        <td style="text-align:right;white-space:nowrap"><button data-gioca="${k}">${L("Gioca", "Play")}</button> <button data-studia="${k}">${L("Studia", "Study")}</button>
        <button data-modifica="${k}">${L("Modifica", "Edit")}</button> <button data-condividi="${k}">🔗 ${L("Condividi", "Share")}</button></td></tr>`).join("")}
      </tbody></table>` : `<p class="muto">${L("Non hai ancora nessun set.", "You have no sets yet.")}</p>`}`;
  const usa = (k, pagina) => {
    const imp = archivio.leggi(CHIAVE_IMPOST, {});
    imp.modulo = "p:" + SET[k].nome;
    archivio.scrivi(CHIAVE_IMPOST, imp);
    vai(pagina);
  };
  $("#nuovo").onclick = () => editorSet(null);
  $$("[data-gioca]").forEach((b) => (b.onclick = () => usa(+b.dataset.gioca, "home")));
  $$("[data-studia]").forEach((b) => (b.onclick = () => usa(+b.dataset.studia, "esplora")));
  $$("[data-modifica]").forEach((b) => (b.onclick = () => editorSet(SET[+b.dataset.modifica])));
  $$("[data-condividi]").forEach((b) => (b.onclick = () => condividiSet(SET[+b.dataset.condividi], b)));
}

// da una riga di testo (nome comune italiano/inglese, scientifico, «Nome - Nome scientifico", elenco puntato…) alla specie
function trovaSpecie(riga) {
  const t = String(riga).replace(/^\s*(?:[-*•·]|\d+[.)])\s*/, "").replace(/\s*\(.*?\)\s*/g, " ").trim();
  if (!t) return null;
  const prove = [t, ...t.split(/\s+[-–—]\s+|\t|;|,/)].map(norm).filter(Boolean);
  const nomi = (x) => [x.it, x.en, x.sci].filter(Boolean).map(norm);
  for (const n of prove) { const s = M.specie.find((x) => nomi(x).includes(n)); if (s) return s; }
  const bin = t.match(/\b[A-Z][a-z]+ [a-z]{3,}\b/);   // un binomio dentro una frase
  if (bin) { const s = M.specie.find((x) => norm(x.sci) === norm(bin[0])); if (s) return s; }
  for (const n of prove) {   // «Barbagianni» -> «Barbagianni comune», se è l'unica specie che inizia così
    const c = M.specie.filter((x) => nomi(x).some((y) => y.startsWith(n + " ")));
    if (c.length === 1) return c[0];
  }
  for (const n of prove) {
    if (n.length < 7) continue;
    const s = M.specie.find((x) => nomi(x).some((y) => levenshtein(n, y) <= 1));
    if (s) return s;
  }
  return null;
}

function editorSet(set, proposta) {
  const sel = new Set(set ? set.specie.filter((id) => perId.has(id)) : proposta?.specie || []);
  app.innerHTML = `
    <h1>${set ? L("Modifica set", "Edit set") : L("Nuovo set", "New set")}</h1>
    <div class="card">
      <div class="campo"><span class="etichetta">${L("Nome del set", "Set name")}</span>
        <input type="text" id="nome" value="${esc(set?.nome || proposta?.nome || "")}" placeholder="${L("es. Rapaci notturni", "e.g. Owls")}"></div>
      <div class="campo"><span class="etichetta">${L("Specie", "Species")} <span class="muto" id="conta"></span></span>
        <p class="muto piccolo" style="margin:0 0 8px">${L("Clicca le schede per aggiungerle o toglierle. Usa il modulo e la ricerca per trovarle più in fretta.", "Click the cards to add or remove them. Use the module and the search box to find them faster.")}</p>
        <div class="riga" style="margin-bottom:10px">
          <div style="flex:1;min-width:180px">${selectModuli("fonte", "tutto")}</div>
          <input type="search" id="filtro" placeholder="${L("Cerca (nome, genere, famiglia…)", "Search (name, genus, family…)")}" style="flex:1;min-width:160px">
          <label class="piccolo"><input type="checkbox" id="solo-scelte"> ${L("solo quelle scelte", "selected only")}</label>
        </div>
        <div class="riga" style="margin-bottom:10px"><button id="tutte">${L("Aggiungi tutte quelle visibili", "Add all visible")}</button><button id="nessuna">${L("Togli tutte quelle visibili", "Remove all visible")}</button></div>
        <div class="griglia" id="griglia"></div></div>
      <div class="campo"><span class="etichetta">${L("Oppure incolla un elenco di nomi", "Or paste a list of names")}</span>
        <textarea id="incolla" rows="4" style="width:100%;font:inherit;padding:10px;border-radius:10px;border:1px solid var(--bordo);background:var(--card);color:var(--testo)"
          placeholder="${L("Un nome per riga, comune o scientifico (es. Allocco, Strix aluco)", "One name per line, common or scientific (e.g. Tawny Owl, Strix aluco)")}"></textarea>
        <div class="riga" style="margin-top:6px"><button id="aggiungi-elenco">${L("Aggiungi dall'elenco", "Add from list")}</button><span class="piccolo" id="esito-elenco"></span></div></div>
      <div class="riga"><button class="primario" id="salva">${L("Salva set", "Save set")}</button><button data-vai="set">${L("Annulla", "Cancel")}</button><span class="spazio"></span>
        ${set ? `<button class="pericolo" id="elimina">${L("Elimina set", "Delete set")}</button>` : ""}</div>
    </div>`;

  const conta = () => ($("#conta").textContent = `(${sel.size} ${L("scelte", "selected")})`);
  const visibili = () => {
    const f = norm($("#filtro").value);
    return specieDi($("#fonte").value).filter((s) => (!$("#solo-scelte").checked || sel.has(s.id))
      && (!f || norm([s.comune, s.alt, s.sci, s.famiglia, s.ordine].join(" ")).includes(f)));
  };
  const disegna = () => {
    const lista = visibili();
    $("#griglia").innerHTML = lista.map((s) => schedaHtml(s, false).replace('class="scheda"', `class="scheda selezionabile${sel.has(s.id) ? " scelta" : ""}"`)).join("")
      || `<p class="muto">${L("Nessuna specie.", "No species.")}</p>`;
    $$("#griglia .scheda").forEach((el) => (el.onclick = () => {
      const id = el.dataset.id;
      sel.has(id) ? sel.delete(id) : sel.add(id);
      el.classList.toggle("scelta", sel.has(id));
      conta();
      if ($("#solo-scelte").checked && !sel.has(id)) el.remove();
    }));
    conta();
  };
  $("#fonte").onchange = disegna; $("#filtro").oninput = disegna; $("#solo-scelte").onchange = disegna;
  if (proposta) $("#solo-scelte").checked = true;   // set condiviso: mostra subito le sue specie
  $("#tutte").onclick = () => { visibili().forEach((s) => sel.add(s.id)); disegna(); };
  $("#nessuna").onclick = () => { visibili().forEach((s) => sel.delete(s.id)); disegna(); };
  $("#aggiungi-elenco").onclick = () => {
    const righe = $("#incolla").value.split("\n").map((x) => x.trim()).filter(Boolean);
    const mancanti = [];
    let n = 0;
    for (const r of righe) { const s = trovaSpecie(r); if (s) { if (!sel.has(s.id)) n++; sel.add(s.id); } else mancanti.push(r); }
    $("#incolla").value = mancanti.join("\n");
    $("#esito-elenco").innerHTML = `✅ ${n} ${L("aggiunte", "added")}` + (mancanti.length
      ? ` · <span style="color:var(--no)">${mancanti.length} ${L("non trovate (rimaste nel riquadro)", "not found (left in the box)")}</span>` : "");
    $("#solo-scelte").checked = true;
    disegna();
  };
  disegna();

  $("#salva").onclick = () => {
    const nome = $("#nome").value.trim();
    if (!nome) { alert(L("Dai un nome al set.", "Give the set a name.")); $("#nome").focus(); return; }
    if (!sel.size) { alert(L("Scegli almeno una specie.", "Pick at least one species.")); return; }
    const altro = SET.find((x) => x.nome === nome && x !== set);
    if (altro && !confirm(L(`Esiste già un set "${nome}": sostituirlo?`, `A set called "${nome}" already exists: replace it?`))) return;
    SET = SET.filter((x) => x !== altro);
    const nuovo = { nome, specie: [...sel] };
    const i = set ? SET.indexOf(set) : -1;
    if (i >= 0) SET[i] = nuovo; else SET.push(nuovo);
    salvaSet();
    const imp = archivio.leggi(CHIAVE_IMPOST, {});
    if (set && imp.modulo === "p:" + set.nome) { imp.modulo = "p:" + nome; archivio.scrivi(CHIAVE_IMPOST, imp); }
    vai("set");
  };
  $("#elimina")?.addEventListener("click", () => {
    if (!confirm(L(`Eliminare il set "${set.nome}"?`, `Delete the set "${set.nome}"?`))) return;
    SET = SET.filter((x) => x !== set);
    salvaSet();
    vai("set");
  });
}

// il link contiene il nome del set e i nomi scientifici delle specie: funziona sul sito online (e anche in locale)
function linkSet(set) {
  const sci = set.specie.map((id) => perId.get(id)?.sci).filter(Boolean);
  return SITO_ONLINE + "#set=" + encodeURIComponent(set.nome) + "&specie=" + sci.map((s) => encodeURIComponent(s).replace(/%20/g, "+")).join(",");
}
async function condividiSet(set, bottone) {
  const url = linkSet(set);
  try {
    await navigator.clipboard.writeText(url);
    const prima = bottone.textContent;
    bottone.textContent = "✅ " + L("Link copiato!", "Link copied!");
    setTimeout(() => (bottone.textContent = prima), 2500);
  } catch {
    prompt(L("Copia questo link:", "Copy this link:"), url);
  }
}
// all'avvio: un link #set=… propone di importare il set
function importaDaLink() {
  const h = location.hash.slice(1);
  if (!h.startsWith("set=")) return false;
  const par = new URLSearchParams(h);
  const nome = par.get("set") || L("Set condiviso", "Shared set");
  const ids = (par.get("specie") || "").split(",").map((x) => "s:" + norm(x)).filter((id) => perId.has(id));
  history.replaceState(null, "", location.pathname + location.search);
  if (!ids.length) return false;
  editorSet(null, { nome, specie: ids });
  app.insertAdjacentHTML("afterbegin", `<div class="avviso" style="margin-bottom:12px">🔗 ${L(`Ti hanno condiviso il set «${esc(nome)}» con ${ids.length} specie: controllalo e premi «Salva set» per tenerlo.`, `Someone shared the set "${esc(nome)}" with ${ids.length} species: check it and press "Save set" to keep it.`)}</div>`);
  return true;
}

/* ------------------------------------------------------------ CREDITI */

function crediti() {
  const tutte = [...M.specie].sort((a, b) => a.comune.localeCompare(b.comune));
  const conta = {};
  for (const s of tutte) {
    for (const f of s.foto) { const c = M.crediti_foto?.[String(f).split("?")[0]]; const k = nomeLicenza(c?.licenza).replace(/ [\d.]+$/, "") || "?"; conta[k] = (conta[k] || 0) + 1; }
    for (const x of s.suoni) { const k = nomeLicenza(x.credito?.licenza).replace(/ [\d.]+$/, "") || "?"; conta[k] = (conta[k] || 0) + 1; }
  }
  app.innerHTML = `
    <h1>${L("Crediti", "Credits")}</h1>
    <div class="card" style="margin:10px 0 16px">🪶 <strong>Wild Guess</strong> ${L("è stato ideato e realizzato da", "was conceived and created by")} <strong>Luca Santini</strong>
      (<a href="https://ecaslab.com" target="_blank" rel="noopener">ecaslab.com</a>).
      <div class="piccolo muto" style="margin-top:6px">© 2026 Luca Santini — ${L("tutti i diritti riservati. Il codice dell'app e le illustrazioni non possono essere copiati, modificati o ridistribuiti senza autorizzazione. Foto e suoni restano dei rispettivi autori e sono usati secondo le licenze indicate qui sotto.",
        "all rights reserved. The app's code and illustrations may not be copied, modified or redistributed without permission. Photos and sounds belong to their authors and are used under the licences listed below.")}</div></div>
    <p class="muto">${L(`Tutte le foto vengono da <a href="https://www.inaturalist.org" target="_blank" rel="noopener">iNaturalist</a> e tutti i suoni da
      <a href="https://xeno-canto.org" target="_blank" rel="noopener">xeno-canto</a>. Restano dei rispettivi autori e sono usati secondo le loro
      licenze Creative Commons, indicate qui sotto per ogni file. Le foto sono state solo ridimensionate e i suoni convertiti di formato, senza altre modifiche.
      Le illustrazioni delle qualifiche finali sono state disegnate per quest'app.
      Questo è un progetto didattico senza scopo di lucro.`,
      `All photos come from <a href="https://www.inaturalist.org" target="_blank" rel="noopener">iNaturalist</a> and all sounds from
      <a href="https://xeno-canto.org" target="_blank" rel="noopener">xeno-canto</a>. They belong to their authors and are used under their
      Creative Commons licences, listed below for each file. Photos were only resized and sounds only converted to another format, with no other changes.
      The illustrations of the final ranks were drawn for this app.
      This is a non-commercial educational project.`)}</p>
    <p class="muto piccolo">${Object.entries(conta).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${esc(k)}: ${n}`).join(" · ")}</p>
    <input type="search" id="filtro" placeholder="${L("Cerca una specie o un autore…", "Search a species or an author…")}" style="margin:10px 0 14px">
    <div id="lista-crediti"></div>`;
  const riga = (icona, autore, fonte, id, lic) => `<div class="piccolo">${icona} ${esc(autore || "?")}${fonte ? ` · <a href="${esc(fonte)}" target="_blank" rel="noopener">${esc(id || L("fonte", "source"))}</a>` : ""}${lic ? ` · ${linkLicenza(lic)}` : ""}</div>`;
  const disegna = () => {
    const f = norm($("#filtro").value);
    $("#lista-crediti").innerHTML = tutte.map((s) => {
      const righe = s.foto.map((u) => { const c = M.crediti_foto?.[String(u).split("?")[0]] || {}; return riga("📷", c.autore, c.fonte, c.id, c.licenza); })
        .concat(s.suoni.map((x) => { const c = x.credito || {}; return riga("🎙️", c.autore, c.fonte, c.id, c.licenza); }));
      const testo = s.comune + " " + s.alt + " " + s.sci + " " + righe.join(" ");
      if (f && !norm(testo).includes(f)) return "";
      return `<div style="margin-bottom:12px"><strong>${esc(s.comune)}</strong> <span class="nome-sci piccolo">${esc(s.sci)}</span>${righe.join("")}</div>`;
    }).join("") || `<p class="muto">${L("Nessun risultato.", "No results.")}</p>`;
  };
  $("#filtro").oninput = disegna;
  disegna();
}

/* ------------------------------------------------------------ STATISTICHE */

function statistiche() {
  const righe = Object.entries(STAT).map(([id, s]) => ({ sp: perId.get(id), ...s })).filter((r) => r.sp)
    .sort((a, b) => a.g / a.v - b.g / b.v || b.v - a.v);
  const tv = righe.reduce((a, r) => a + r.v, 0), tg = righe.reduce((a, r) => a + r.g, 0);
  app.innerHTML = `
    <h1>${L("Statistiche", "Stats")}</h1>
    <p class="muto">${L(`${righe.length} specie viste su ${M.specie.length} · ${tv} risposte, ${tv ? Math.round((tg / tv) * 100) : 0}% giuste.
      Le specie più difficili sono in cima: con l'opzione 🧠 compaiono più spesso nei quiz.`,
      `${righe.length} of ${M.specie.length} species seen · ${tv} answers, ${tv ? Math.round((tg / tv) * 100) : 0}% right.
      The hardest species are at the top: with the 🧠 option they come up more often in quizzes.`)}</p>
    ${righe.length ? `<table><thead><tr><th>${L("Specie", "Species")}</th><th>${L("Risposte giuste", "Right answers")}</th><th>${L("Di fila", "In a row")}</th></tr></thead><tbody>
      ${righe.map((r) => `<tr><td><a href="#" data-id="${esc(r.sp.id)}">${esc(r.sp.comune)}</a> <span class="nome-sci piccolo">${esc(r.sp.sci)}</span></td>
        <td><span class="perc"><div style="width:${(r.g / r.v) * 100}%"></div></span>${r.g}/${r.v}</td><td>${r.serie}</td></tr>`).join("")}
    </tbody></table>
    <p style="margin-top:20px"><button class="pericolo" id="azzera">${L("Azzera statistiche", "Reset stats")}</button></p>` : `<p>${L("Gioca qualche quiz per vedere i tuoi progressi.", "Play a few quizzes to see your progress.")}</p>`}`;
  $$("a[data-id]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); apriDettaglio(perId.get(a.dataset.id)); }));
  $("#azzera")?.addEventListener("click", () => { if (confirm(L("Cancellare tutte le statistiche?", "Delete all stats?"))) { STAT = {}; archivio.scrivi(CHIAVE_STAT, STAT); statistiche(); } });
}

/* ------------------------------------------------------------ battito
   La pagina avvisa il server che è ancora aperta (l'app lanciata dall'icona si spegne
   da sola quando la pagina resta chiusa). Se il server non risponde, mostra un avviso. */
if (!STATICO) setInterval(async () => {
  try {
    await fetch("/api/ping", { cache: "no-store" });
    $("#spenta")?.remove();
  } catch {
    if (!$("#spenta")) {
      const d = document.createElement("div");
      d.id = "spenta"; d.className = "avviso";
      d.style.cssText = "position:fixed;bottom:16px;left:16px;right:16px;z-index:30;text-align:center";
      d.textContent = L("L'app è stata chiusa: riaprila dall'icona Quiz Specie (o con Avvia Quiz.command).", "The app was closed: reopen it from the Quiz Specie icon (or with Avvia Quiz.command).");
      document.body.appendChild(d);
    }
  }
}, 60000);

/* ------------------------------------------------------------ avvio */
$("#lingua").onclick = cambiaLingua;
carica().then((ok) => ok && !importaDaLink() && vai("home"));
window.addEventListener("hashchange", () => { if (M && !Q) importaDaLink(); });
