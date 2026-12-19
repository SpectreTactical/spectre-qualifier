/* results-pdf.js – A4 landscape qualifier results as a real-text vector PDF.
   Same approach as Spectre Scoring's vpdf-pack: vendored jsPDF, embedded Barlow / Barlow Condensed TTF
   (fonts/), vector Spectre logo (vpdf-logo.js). Works offline. Never writes e-mail, ID or cell numbers. */
(function(root){
"use strict";

var FONTS = ["Barlow-Regular", "Barlow-Medium", "Barlow-SemiBold", "Barlow-Bold", "Barlow-Italic", "BarlowCondensed-Bold", "BarlowCondensed-ExtraBold"];
var C = {
  navy: "#14284b", gold: "#d6a92a", goldDeep: "#c59a1e", text: "#1b1f27", muted: "#5b6573",
  foot: "#3a4350", sub: "#d7deea", border: "#2c4570", line: "#c2c9d4", zebra: "#f4f6f9",
  red: "#b0120e", green: "#1f7a35", white: "#ffffff", why: "#444444"
};
var FONT_DATA = null, LIB = null;

function hex(c){ return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]; }
function bytesToB64(buf){
  var u = buf instanceof Uint8Array ? buf : new Uint8Array(buf), s = "", i, Csz = 0x8000;
  for(i = 0; i < u.length; i += Csz) s += String.fromCharCode.apply(null, u.subarray(i, i + Csz));
  return (typeof btoa === "function" ? btoa(s) : Buffer.from(s, "binary").toString("base64"));
}
function isNode(){ return typeof process !== "undefined" && process.versions && process.versions.node && typeof document === "undefined"; }

function loadJsPdf(){
  if(root.jspdf && root.jspdf.jsPDF) return Promise.resolve(root.jspdf.jsPDF);
  if(LIB) return LIB;
  if(isNode()){
    try{
      var pack = require("./vendor/jspdf.umd.min.js");
      var Js = (pack && pack.jsPDF) || (root.jspdf && root.jspdf.jsPDF);
      if(Js) return Promise.resolve(Js);
    }catch(e){ return Promise.reject(e); }
  }
  if(typeof document === "undefined") return Promise.reject(new Error("Could not load the PDF maker."));
  LIB = new Promise(function(ok, no){
    var s = document.createElement("script");
    s.src = "vendor/jspdf.umd.min.js";
    s.onload = function(){ if(root.jspdf && root.jspdf.jsPDF) ok(root.jspdf.jsPDF); else { LIB = null; no(new Error("Could not load the PDF maker.")); } };
    s.onerror = function(){ LIB = null; no(new Error("Could not load the PDF maker – check the signal.")); };
    document.head.appendChild(s);
  });
  return LIB;
}

function loadFonts(base){
  if(FONT_DATA) return Promise.resolve(FONT_DATA);
  base = base || "fonts/";
  if(isNode()){
    var fs = require("fs"), path = require("path"), o = {};
    FONTS.forEach(function(n){ o[n] = bytesToB64(fs.readFileSync(path.join(__dirname, "fonts", n + ".ttf"))); });
    FONT_DATA = o; return Promise.resolve(o);
  }
  return Promise.all(FONTS.map(function(n){
    return fetch(base + n + ".ttf").then(function(r){
      if(!r.ok) throw new Error("Could not load the " + n + " font – check the signal.");
      return r.arrayBuffer();
    }).then(bytesToB64);
  })).then(function(list){ var o = {}; FONTS.forEach(function(n, i){ o[n] = list[i]; }); FONT_DATA = o; return o; });
}

function fmtDate(iso){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ""))) return String(iso || "");
  var d = new Date(iso + "T12:00:00");
  if(isNaN(d)) return iso;
  return d.toLocaleDateString("en-ZA", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}
function fmtPrinted(d){
  d = d || new Date();
  return d.toLocaleString("en-ZA");
}
function looksPii(text){
  return /@[^\s"]+\.[a-z]{2,}/i.test(text) || /(^|[^0-9.])[0-9]{13}([^0-9]|$)/.test(text) || /(\+27|(^|[^0-9.])0)[6-8][0-9][ -]?[0-9]{3}[ -]?[0-9]{4}([^0-9]|$)/.test(text);
}
function clean(s){ return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }

var ARCHIVE_URL = "https://spectretactical.github.io/spectre-scoring/archive.html";
var MM = 72 / 25.4;

function loadQr(){
  if(typeof root.qrcode === "function") return root.qrcode;
  if(isNode()){
    try{ root.qrcode = require("./qrcode.js"); }catch(e){}
  }
  return typeof root.qrcode === "function" ? root.qrcode : null;
}

function shortOf(label, checks){
  var i, c;
  for(i = 0; i < (checks || []).length; i++){
    c = checks[i];
    if(label === c.label || label === c.label + " par" || String(label).indexOf(c.label) === 0) return c.short || c.label;
  }
  if(/target tally/i.test(label)) return "tally";
  return "";
}

function compactWarning(w, checks){
  w = clean(w);
  if(!w) return "";
  if(/^Still to record:/i.test(w) || /^Over par recorded/i.test(w)) return "";
  var tally = w.match(/^Hit tally is (\d+) but the course is (\d+)/i);
  if(tally) return "Hit tally: " + tally[1] + " / " + tally[2];
  var flag = w.match(/^(.+?): time ([0-9.]+) s is (over|within) par /i);
  if(flag){
    var code = shortOf(flag[1], checks) || flag[1];
    return code + ": " + flag[2] + " s marked " + (/over/i.test(flag[3]) ? "within" : "over") + " par";
  }
  var miss = w.match(/^(.+?): (negative time|not a number.*|negative count.*|not a whole number)\.?$/i);
  if(miss){
    var sc = shortOf(miss[1], checks);
    return (sc || miss[1]) + ": " + miss[2].replace(/\.$/, "");
  }
  return w.replace(/^Warning:\s*/i, "");
}

/* Compact PDF sub-row notes. Over-par prose is omitted: the red OVER cell already names the stage. */
function pdfNotes(rec, r, checks, fmtDT){
  rec = rec || {}; r = r || {}; checks = checks || [];
  var notes = [];
  if(rec.history && rec.history.length){
    notes.push("Corrected " + rec.history.map(function(e){ return typeof fmtDT === "function" ? fmtDT(e.at) : String(e.at || ""); }).filter(Boolean).join(", "));
  }
  if(r.tallied && r.minPoints != null && r.points < r.minPoints){
    notes.push("Points short: " + r.points + " / " + r.minPoints);
  }
  if(r.missing && r.missing.length){
    var codes = r.missing.map(function(m){ return shortOf(m, checks) || (/tally/i.test(m) ? "tally" : m); }).filter(Boolean);
    if(codes.length) notes.push("Missing: " + codes.join(", "));
  }
  (r.warnings || []).forEach(function(w){
    var c = compactWarning(w, checks);
    if(c) notes.push(c);
  });
  return notes;
}

/* payload = { match:{name,date,venue}, qual:{name,short,zones,pass,firearm}, checks, rounds, maxPoints, rows, printedAt }
   row = { n, name, divCat, checks:[{flag,time,par}], zones:{id:count}|null, tallied, points, result, notes:[] } */
function build(payload, opt){
  opt = opt || {};
  payload = payload || {};
  if(typeof root.vpLogo !== "function" && isNode()){
    try{ var logo = require("./vpdf-logo.js"); root.vpLogo = logo.vpLogo; }catch(e){}
  }
  loadQr();
  return Promise.all([loadJsPdf(), loadFonts(opt.fontBase)]).then(function(pair){
    return render(pair[0], pair[1], payload);
  });
}

function render(JsPDF, fonts, P){
  var doc = new JsPDF({ unit: "pt", format: "a4", orientation: "landscape", compress: true });
  FONTS.forEach(function(n){ doc.addFileToVFS(n + ".ttf", fonts[n]); doc.addFont(n + ".ttf", n, "normal"); });

  var pageW = doc.internal.pageSize.getWidth(), pageH = doc.internal.pageSize.getHeight();
  var L = 28, R = pageW - 28, W = R - L;
  var qrSize = 15 * MM, qrLabelH = 9, qrPad = 8;
  var BOT = pageH - (qrSize + qrLabelH + qrPad + 10);
  var match = P.match || {}, qual = P.qual || {}, checks = P.checks || [], zones = qual.zones || [], rows = P.rows || [];
  var title = clean(match.name || qual.name || "Qualifier");
  var qName = clean(qual.name || "");
  var venueDate = [clean(match.venue), fmtDate(match.date) || clean(match.date)].filter(Boolean).join("  |  ");
  var printed = fmtPrinted(P.printedAt ? new Date(P.printedAt) : new Date());
  var minPts = (qual.pass && qual.pass.minPoints) || 0;
  var parWord = checks.length === ((qual.stages && qual.stages.length) || checks.length) ? "stage" : "par check";

  var fill = function(c){ var h = hex(c); doc.setFillColor(h[0], h[1], h[2]); };
  var stroke = function(c, w){ var h = hex(c); doc.setDrawColor(h[0], h[1], h[2]); doc.setLineWidth(w); };
  var box = function(x, y, w, h, c){ fill(c); doc.rect(x, y, w, h, "F"); };
  var ln = function(x1, y1, x2, y2, c, w){ stroke(c, w); doc.line(x1, y1, x2, y2); };
  var font = function(f, s, c){ doc.setFont(f, "normal"); doc.setFontSize(s); var h = hex(c || C.text); doc.setTextColor(h[0], h[1], h[2]); };
  var tw = function(t, f, s){ font(f, s); return doc.getTextWidth(String(t)); };
  var txt = function(t, x, y, f, s, c, al){
    t = String(t == null ? "" : t); if(!t) return;
    font(f, s, c); var w = doc.getTextWidth(t);
    if(al === "c") x -= w / 2; else if(al === "r") x -= w;
    doc.text(t, x, y);
  };
  var fit = function(t, f, s, width){
    t = String(t == null ? "" : t); if(tw(t, f, s) <= width) return t;
    while(t.length > 1 && tw(t + "\u2026", f, s) > width) t = t.slice(0, -1);
    return t + "\u2026";
  };
  var wrap = function(t, f, s, width){
    var words = String(t).split(" "), out = [], cur = "";
    font(f, s);
    words.forEach(function(wd){
      var tr = cur ? cur + " " + wd : wd;
      if(cur && doc.getTextWidth(tr) > width){ out.push(cur); cur = wd; } else cur = tr;
    });
    if(cur) out.push(cur);
    return out.length ? out : [""];
  };
  var checkMark = function(cx, cy){
    stroke(C.green, 1.35);
    doc.line(cx - 3.4, cy + 0.2, cx - 1.0, cy + 2.6);
    doc.line(cx - 1.0, cy + 2.6, cx + 3.8, cy - 2.8);
  };

  var cols = layoutCols(checks, zones, L, R);
  var y = 0, pno = 0;

  function headLogo(leftEnd, rightStart){
    if(typeof root.vpLogo !== "function") return;
    var gap = 16, x1 = rightStart - gap, w = Math.min(108, x1 - (leftEnd + gap));
    if(w < 56) return;
    var h = w * 600 / 1750;
    root.vpLogo(doc, "navybar", x1 - w, 32 + (44 - h) / 2, w);
  }

  function drawPageChrome(){
    box(L, 28, W, 46, C.navy);
    box(L, 28, 7.2, 46, C.gold);
    box(L, 71.4, W, 2.6, C.gold);
    var titleFit = fit(title.toUpperCase(), "BarlowCondensed-ExtraBold", 18, 340);
    var subFit = fit(qName, "Barlow-Medium", 8.2, 340);
    txt(titleFit, 42, 50.5, "BarlowCondensed-ExtraBold", 18, C.white);
    txt(subFit, 42, 64.2, "Barlow-Medium", 8.2, C.sub);
    txt("SPECTRE TACTICAL SHOOTING", R - 8, 48.2, "BarlowCondensed-Bold", 11, C.gold, "r");
    txt(venueDate, R - 8, 62.4, "Barlow-Medium", 8.2, C.white, "r");
    headLogo(42 + Math.max(tw(titleFit, "BarlowCondensed-ExtraBold", 18), tw(subFit, "Barlow-Medium", 8.2)),
      (R - 8) - Math.max(tw("SPECTRE TACTICAL SHOOTING", "BarlowCondensed-Bold", 11), tw(venueDate, "Barlow-Medium", 8.2)));
  }

  function drawSummary(){
    var line1 = [qName, fmtDate(match.date) || match.date, clean(match.venue)].filter(Boolean).join("  ·  ");
    var zoneTxt = zones.map(function(z){ return clean(z.label) + " " + z.points; }).join(" / ");
    var line2 = zoneTxt + "  ·  " + (P.rounds || 0) + " rounds  ·  max " + (P.maxPoints || 0) + "  ·  PASS = " + minPts + "+ points AND within par on every " + parWord;
    txt(fit(line1, "Barlow-Medium", 8.4, W), L, 88, "Barlow-Medium", 8.4, C.text);
    var l2 = wrap(line2, "Barlow-Regular", 8.0, W);
    l2.forEach(function(ln2, i){ txt(ln2, L, 99.2 + i * 10, i === l2.length - 1 ? "Barlow-SemiBold" : "Barlow-Regular", 8.0, C.text); });
    y = 99.2 + l2.length * 10 + 6;
  }

  function drawTableHead(){
    var hh = 26;
    box(L, y, W, hh, C.navy);
    cols.forEach(function(col){
      var mid = (col.x0 + col.x1) / 2;
      if(col.kind === "par"){
        txt(col.label, mid, y + 11.2, "Barlow-Bold", 7.6, C.white, "c");
        txt(col.sub, mid, y + 21.2, "Barlow-Regular", 6.6, C.sub, "c");
      } else if(col.align === "l"){
        txt(col.label, col.x0 + 3.2, y + 16.2, "Barlow-Bold", 7.6, C.white);
      } else {
        txt(col.label, mid, y + 16.2, "Barlow-Bold", 7.6, C.white, "c");
      }
    });
    y += hh;
  }

  function newPage(cont){
    if(pno) doc.addPage("a4", "landscape");
    pno++;
    drawPageChrome();
    if(!cont) drawSummary();
    else { y = 84; txt(fit(title + "  ·  continued", "Barlow-Medium", 8.2, W), L, y, "Barlow-Medium", 8.2, C.muted); y += 12; }
    drawTableHead();
  }

  function rowHeights(row){
    var hasTime = (row.checks || []).some(function(c){ return c && c.time != null; });
    var mainH = hasTime ? 22 : 16.5;
    var notes = (row.notes || []).filter(Boolean);
    var noteLines = [];
    if(notes.length){
      noteLines = wrap(notes.join("  ·  "), "Barlow-Regular", 7.2, W - 18);
    }
    var noteH = noteLines.length ? (4 + noteLines.length * 9.2) : 0;
    return { mainH: mainH, noteH: noteH, noteLines: noteLines, total: mainH + noteH };
  }

  function drawShooter(row, idx){
    var h = rowHeights(row);
    if(y + h.total > BOT) newPage(true);
    if(idx % 2 === 1) box(L, y, W, h.total, C.zebra);
    var base = y + (h.mainH > 18 ? 11.2 : 11.4);
    cols.forEach(function(col){
      var mid = (col.x0 + col.x1) / 2, w = col.x1 - col.x0 - 5;
      if(col.kind === "n") txt(String(row.n), mid, base, "Barlow-Regular", 8.0, C.text, "c");
      else if(col.kind === "name") txt(fit(row.name, "Barlow-Bold", 8.0, w), col.x0 + 3.2, base, "Barlow-Bold", 8.0, C.text);
      else if(col.kind === "div") txt(fit(row.divCat || "–", "Barlow-Regular", 7.4, w), col.x0 + 3.2, base, "Barlow-Regular", 7.4, C.text);
      else if(col.kind === "par"){
        var ck = (row.checks || [])[col.i] || {};
        if(ck.flag === "over"){
          txt("OVER", mid, ck.time != null ? y + 10.2 : base, "Barlow-Bold", 7.4, C.red, "c");
          if(ck.time != null) txt(String(ck.time), mid, y + 19.2, "Barlow-Regular", 6.4, C.red, "c");
        } else if(ck.flag === "within"){
          checkMark(mid, ck.time != null ? y + 8.2 : y + h.mainH / 2);
          if(ck.time != null) txt(String(ck.time), mid, y + 19.2, "Barlow-Regular", 6.4, C.muted, "c");
        } else {
          txt("–", mid, base, "Barlow-Regular", 8.0, C.muted, "c");
        }
      } else if(col.kind === "zone"){
        var zv = row.tallied && row.zones ? row.zones[col.id] : null;
        txt(zv == null ? "–" : String(zv), mid, base, "Barlow-Regular", 8.0, C.text, "c");
      } else if(col.kind === "pts"){
        txt(row.tallied ? String(row.points) : "–", mid, base, "Barlow-Bold", 8.2, C.text, "c");
      } else if(col.kind === "res"){
        var res = row.result === "INCOMPLETE" ? "DNF" : row.result;
        var rc = res === "PASS" ? C.green : res === "FAIL" ? C.red : C.muted;
        txt(res, mid, base, "Barlow-Bold", 8.0, rc, "c");
      }
    });
    y += h.mainH;
    if(h.noteLines.length){
      h.noteLines.forEach(function(line, i){
        txt(line, L + 16, y + 8.4 + i * 9.2, "Barlow-Regular", 7.2, C.why);
      });
      y += h.noteH;
    }
    ln(L, y, R, y, C.line, 0.4);
  }

  /* privacy: refuse to draw a sheet that looks like it contains e-mail / ID / cell */
  var probe = JSON.stringify({ match: match, rows: rows.map(function(r){ return { name: r.name, divCat: r.divCat, notes: r.notes }; }) });
  if(looksPii(probe)) throw new Error("Not saved: the results sheet seems to contain an e-mail, ID or cell number.");

  newPage(false);
  if(!rows.length){
    txt("No shooters on this match.", L, y + 16, "Barlow-Regular", 9, C.muted);
  } else {
    rows.forEach(function(row, i){ drawShooter(row, i); });
  }

  var total = doc.getNumberOfPages();
  var legend = "within par   ·  OVER = over par (fails the course)  ·  DNF = not finished";
  var label = clean(match.name || qual.short || "Qualifier") + "  ·  Qualifier results";
  var qrX = R - qrSize, qrY = pageH - qrPad - qrLabelH - qrSize;
  for(var p = 1; p <= total; p++){
    doc.setPage(p);
    ln(L, qrY - 6, qrX - 10, qrY - 6, C.goldDeep, 1.0);
    checkMark(L + 4, qrY + 10);
    txt(legend, L + 12, qrY + 12.6, "Barlow-Italic", 6.8, C.foot);
    txt("Printed " + printed + ".", L, qrY + qrSize - 2, "Barlow-Regular", 6.6, C.muted);
    txt("RO / MD signature: ______________________", (L + qrX) / 2, qrY + qrSize - 2, "Barlow-Regular", 6.8, C.foot, "c");
    var right = label + (total > 1 ? "  ·  Page " + p + " of " + total : "");
    txt(fit(right, "Barlow-Regular", 6.6, qrX - 16 - (L + 220)), qrX - 10, qrY + qrSize - 2, "Barlow-Regular", 6.6, C.muted, "r");
    drawArchiveQr(doc, qrX, qrY, qrSize);
    txt("Results archive", qrX + qrSize / 2, qrY + qrSize + 8, "Barlow-Medium", 6.2, C.foot, "c");
  }

  doc.setProperties({
    title: title + " – Qualifier results",
    subject: "Spectre Tactical Shooting qualifier results",
    author: "Spectre Tactical Shooting",
    creator: "Spectre Qualifier"
  });
  return doc;
}

function drawArchiveQr(doc, x, y, size){
  var qrFn = loadQr();
  fillWhite(doc, x - 1.2, y - 1.2, size + 2.4, size + 2.4);
  if(!qrFn) return;
  var qr = qrFn(0, "M");
  qr.addData(ARCHIVE_URL, "Byte");
  qr.make();
  var n = qr.getModuleCount(), quiet = 2, cell = size / (n + quiet * 2);
  var h = hex(C.navy);
  doc.setFillColor(h[0], h[1], h[2]);
  for(var r = 0; r < n; r++){
    var c = 0;
    while(c < n){
      if(!qr.isDark(r, c)){ c++; continue; }
      var c0 = c;
      while(c < n && qr.isDark(r, c)) c++;
      doc.rect(x + (quiet + c0) * cell, y + (quiet + r) * cell, (c - c0) * cell, cell, "F");
    }
  }
  if(typeof doc.link === "function") doc.link(x, y, size, size, { url: ARCHIVE_URL });
}
function fillWhite(doc, x, y, w, h){
  doc.setFillColor(255, 255, 255);
  doc.rect(x, y, w, h, "F");
}

function layoutCols(checks, zones, L, R){
  var W = R - L;
  var nPar = checks.length, nZ = zones.length;
  var nW = 22, ptsW = 30, resW = 40;
  var parW = Math.max(34, Math.min(46, (W * 0.38) / Math.max(1, nPar)));
  var zW = Math.max(32, Math.min(48, (W * 0.16) / Math.max(1, nZ)));
  var used = nW + parW * nPar + zW * nZ + ptsW + resW;
  var rest = Math.max(160, W - used);
  var nameW = Math.round(rest * 0.52), divW = rest - nameW;
  var cols = [], x = L;
  function add(kind, w, extra){ var c = Object.assign({ kind: kind, x0: x, x1: x + w, align: "c" }, extra || {}); cols.push(c); x += w; }
  add("n", nW, { label: "#" });
  add("name", nameW, { label: "Name", align: "l" });
  add("div", divW, { label: "Division / category", align: "l" });
  checks.forEach(function(c, i){
    var par = typeof c.par === "number" ? (Math.round(c.par * 10) / 10).toFixed(1) + "s" : "";
    add("par", parW, { label: c.short || ("S" + (i + 1)), sub: par, i: i });
  });
  zones.forEach(function(z){ add("zone", zW, { label: String(z.label || z.id).split(" ")[0], id: z.id }); });
  add("pts", ptsW, { label: "Pts" });
  add("res", resW, { label: "Result" });
  cols[cols.length - 1].x1 = R;
  return cols;
}

function filename(match, qual){
  var s = String((match && match.name) || (qual && qual.short) || "qualifier").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "qualifier";
  return s + "-results.pdf";
}

function isIos(){
  if(typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
function isStandalone(){
  if(typeof window === "undefined") return false;
  return !!(window.navigator.standalone || (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches));
}

function save(doc, name, toast){
  name = name || "qualifier-results.pdf";
  var blob = doc.output("blob");
  if(typeof document === "undefined") return Promise.resolve({ name: name, blob: blob });
  var file;
  try{ file = new File([blob], name, { type: "application/pdf" }); }catch(e){ file = null; }
  var done = function(msg){ if(typeof toast === "function") toast(msg || ("Saved " + name)); return { name: name, blob: blob }; };

  var clickDownload = function(){
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = name; a.rel = "noopener";
    document.body.appendChild(a); a.click();
    setTimeout(function(){ URL.revokeObjectURL(url); a.remove(); }, 4000);
  };

  /* iOS Safari and installed Home Screen PWAs ignore <a download>; share sheet or open the blob. */
  if((isIos() || isStandalone()) && file && navigator.canShare && navigator.share){
    try{
      if(navigator.canShare({ files: [file] })){
        return navigator.share({ files: [file], title: name }).then(function(){ return done("Saved " + name); }, function(err){
          if(err && err.name === "AbortError") return done("Save cancelled");
          clickDownload();
          try{ window.open(URL.createObjectURL(blob), "_blank"); }catch(e){}
          return done("Saved " + name);
        });
      }
    }catch(e){}
  }
  clickDownload();
  if(isIos() || isStandalone()){
    try{ window.open(URL.createObjectURL(blob), "_blank"); }catch(e){}
  }
  return Promise.resolve(done("Saved " + name));
}

function makeAndSave(payload, toast){
  var name = filename(payload && payload.match, payload && payload.qual);
  return build(payload).then(function(doc){ return save(doc, name, toast).then(function(info){ info.doc = doc; info.pages = doc.getNumberOfPages(); return info; }); });
}

var api = { FONTS: FONTS, build: build, save: save, makeAndSave: makeAndSave, filename: filename, loadJsPdf: loadJsPdf, loadFonts: loadFonts, looksPii: looksPii, pdfNotes: pdfNotes, ARCHIVE_URL: ARCHIVE_URL };
root.SQResultsPdf = api;
if(typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
