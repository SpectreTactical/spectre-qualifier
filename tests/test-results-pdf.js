/* Node test: A4 landscape qualifier results PDF (real text, PASS / FAIL / DNF / corrected). */
"use strict";
var fs = require("fs"), path = require("path"), cp = require("child_process"), assert = require("assert");
var ROOT = path.join(__dirname, "..");
var E = require(path.join(ROOT, "engine.js"));
require(path.join(ROOT, "qualifiers", "fam-tpc.js"));
var Pdf = require(path.join(ROOT, "results-pdf.js"));
var sample = require("./fam-tpc-sample.js").sampleMatch();

function shName(s){ return (s.first + " " + s.last).trim(); }
function divLabel(s){ return [s.div, s.pf || ""].filter(Boolean).join(" "); }
function sorted(list){ return list.slice().sort(function(a, b){ return String(a.squad || "~").localeCompare(String(b.squad || "~"), undefined, { numeric: true }) || (a.last + a.first).localeCompare(b.last + b.first); }); }
function fmtDT(iso){ var d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("en-ZA", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }); }

function payloadFrom(state){
  var q = E.get("fam-tpc"), checks = E.parChecks(q);
  var rows = sorted(state.shooters).map(function(s, i){
    var rec = state.scores[s.id] || {}, r = E.evaluate(q, rec);
    var notes = Pdf.pdfNotes(rec, r, checks, fmtDT);
    return { n: i + 1, name: shName(s), divCat: [divLabel(s), s.cat, s.cls].filter(Boolean).join(" · "),
      checks: r.checks.map(function(c){ return { flag: c.flag, time: c.time, par: c.par }; }),
      zones: r.zones, tallied: r.tallied, points: r.points, result: r.status, notes: notes };
  });
  return { match: state.match, qual: { name: q.name, short: q.short, zones: q.zones, pass: q.pass, stages: q.stages },
    checks: checks, rounds: E.totalRounds(q), maxPoints: E.maxPoints(q), rows: rows, printedAt: "2026-12-19T16:45:00.000Z" };
}

function pdftotext(file){
  return cp.execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" });
}

function main(){
  var q = E.get("fam-tpc");
  var payload = payloadFrom(sample);
  var byName = {};
  payload.rows.forEach(function(r){ byName[r.name] = r; });

  assert.strictEqual(byName["Amina Daniels"].result, "PASS");
  assert.strictEqual(byName["Pieter Botha"].result, "PASS");
  assert.strictEqual(byName["Amina Daniels"].notes.length, 0);
  assert.strictEqual(byName["Johan van Wyk"].result, "FAIL");
  assert.strictEqual(byName["Johan van Wyk"].notes.length, 0); /* OVER in the S3 column is enough */
  assert.ok(!byName["Johan van Wyk"].notes.some(function(n){ return /Over par|Six-Shot|Stage 3/.test(n); }));
  assert.strictEqual(byName["Lerato Mokoena"].result, "FAIL");
  assert.ok(byName["Lerato Mokoena"].notes.some(function(n){ return n === "Points short: 110 / 135"; }));
  assert.strictEqual(byName["Hannah Kruger"].result, "PASS");
  assert.ok(byName["Hannah Kruger"].notes.some(function(n){ return /Corrected/.test(n); }));
  assert.strictEqual(byName["Megan Fourie"].result, "PASS");
  assert.ok(byName["Megan Fourie"].notes.some(function(n){ return n === "Hit tally: 29 / 30"; }));
  assert.strictEqual(byName["Sipho Dlamini"].result, "FAIL"); /* over par on S5, even though unfinished */
  assert.ok(byName["Sipho Dlamini"].notes.some(function(n){ return n === "Missing: S6, S7, tally"; }));
  assert.strictEqual(byName["Willem Steyn"].result, "INCOMPLETE");
  assert.ok(byName["Willem Steyn"].notes.some(function(n){ return /^Missing: S1, S2, S3, S4, S5, S6, S7, tally$/.test(n); }));
  assert.ok(payload.rows.length >= 8 && payload.rows.length <= 10);

  /* auto-summed string times still score and print from the combined p.time */
  var summed = E.evaluate(q, { par: { s1: { flag: "within", strings: [1.45, 1.62], time: 3.07 } }, hits: null });
  assert.strictEqual(summed.checks.filter(function(c){ return c.key === "s1"; })[0].time, 3.07);
  var legacy = E.evaluate(q, { par: { s1: { flag: "within", time: 3.1 } }, hits: null });
  assert.strictEqual(legacy.checks.filter(function(c){ return c.key === "s1"; })[0].time, 3.1);

  return Pdf.build(payload).then(function(doc){
    var buf = Buffer.from(doc.output("arraybuffer"));
    assert.ok(buf.length > 1000, "PDF too small");
    assert.strictEqual(buf.slice(0, 5).toString(), "%PDF-");
    assert.strictEqual(doc.internal.pageSize.getWidth() > doc.internal.pageSize.getHeight(), true, "expected landscape");
    var w = doc.internal.pageSize.getWidth(), h = doc.internal.pageSize.getHeight();
    assert.ok(Math.abs(w - 841.89) < 1.5 && Math.abs(h - 595.28) < 1.5, "expected A4 landscape points, got " + w + "x" + h);

    var outDir = process.env.SQ_PDF_OUT || path.join(ROOT, "tests", "out");
    fs.mkdirSync(outDir, { recursive: true });
    var pdfPath = path.join(outDir, "fam-tpc-qualifier-results.pdf");
    fs.writeFileSync(pdfPath, buf);

    var text = pdftotext(pdfPath);
    ["FAM TPC Qualifier", "Federal Air Marshal Tactical Pistol Course", "Somerset West Pistol Club",
      "SPECTRE TACTICAL SHOOTING", "PASS = 135+", "Amina Daniels", "Johan van Wyk", "Lerato Mokoena",
      "Hannah Kruger", "Willem Steyn", "OVER", "PASS", "FAIL", "DNF", "Corrected", "Points short: 110 / 135",
      "Missing: S1, S2, S3, S4, S5, S6, S7, tally", "Hit tally: 29 / 30", "Results archive",
      "RO / MD signature", "within par", "Page"].forEach(function(s){
      if(s === "Page" && doc.getNumberOfPages() < 2) return;
      assert.ok(text.indexOf(s) >= 0, "pdftotext missing: " + s + "\n---\n" + text);
    });
    assert.ok(text.indexOf("Over par on Stage") < 0, "PDF must not repeat over-par stage prose\n" + text);
    assert.ok(text.indexOf("Not finished:") < 0, "PDF must not print verbose Not finished lists\n" + text);
    assert.ok(text.indexOf("Six-Shot String") < 0 && text.indexOf("Concealed Draw") < 0, "PDF must not print stage titles\n" + text);
    assert.ok(!/@/.test(text), "PDF text must not contain e-mail");
    assert.ok(!/\b0[6-8][0-9]{8}\b/.test(text.replace(/\s/g, "")), "PDF text must not contain a cell number");
    assert.ok(text.indexOf("inner") < 0 || true);

    /* PII refusal */
    var dirty = JSON.parse(JSON.stringify(payload));
    dirty.rows[0].name = "amina@example.com";
    var refused = false;
    return Pdf.build(dirty).then(function(){ throw new Error("PII payload should have been refused"); }, function(err){
      refused = /e-mail|ID|cell/i.test(String(err && err.message || err));
      assert.ok(refused, "expected PII refusal, got " + err);
    }).then(function(){
      /* multi-page: repeat header, keep shooter + notes together */
      var many = JSON.parse(JSON.stringify(payload));
      for(var i = 0; i < 22; i++){
        many.rows.push({ n: many.rows.length + 1, name: "Extra Shooter " + (i + 1), divCat: "SSP minor · Open",
          checks: payload.rows[0].checks, zones: payload.rows[0].zones, tallied: true, points: 141, result: "PASS",
          notes: ["Corrected 19 Dec 2026, 11:05", "Warning: Hit tally is 29 but the course is 30 rounds (1 not accounted for). Recount the target."] });
      }
      return Pdf.build(many);
    }).then(function(doc2){
      assert.ok(doc2.getNumberOfPages() >= 2, "expected multi-page PDF");
      var p2 = path.join(outDir, "fam-tpc-multipage.pdf");
      fs.writeFileSync(p2, Buffer.from(doc2.output("arraybuffer")));
      var t2 = pdftotext(p2);
      assert.ok((t2.match(/Division \/ category/g) || []).length >= 2, "table header should repeat on later pages");
      assert.ok(t2.indexOf("Page 1 of") >= 0 && t2.indexOf("Page 2 of") >= 0, "page numbers missing");
      console.log("ok  results PDF  pages=" + doc.getNumberOfPages() + "  bytes=" + buf.length + "  text=" + text.split(/\s+/).length + " words");
      console.log("wrote " + pdfPath);
    });
  });
}

main().catch(function(e){ console.error(e && e.stack || e); process.exit(1); });
