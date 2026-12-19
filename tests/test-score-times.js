/* Node + headless Chrome: decimal time parsing, per-string auto-sum, backward-compatible saved times, mobile Score tab. */
"use strict";
var fs = require("fs"), path = require("path"), http = require("http"), cp = require("child_process"), assert = require("assert");
var ROOT = path.join(__dirname, "..");
var E = require(path.join(ROOT, "engine.js"));
require(path.join(ROOT, "qualifiers", "fam-tpc.js"));
var Pdf = require(path.join(ROOT, "results-pdf.js"));

var ART = process.env.SQ_ARTIFACTS || "/opt/cursor/artifacts";
var OUT = path.join(ROOT, "tests", "out");

function okParse(raw, value, extra){
  var p = E.parseTime(raw);
  extra = extra || {};
  assert.strictEqual(p.ok, extra.ok !== false, "parse ok for " + JSON.stringify(raw));
  if(extra.empty) assert.ok(p.empty, "expected empty: " + raw);
  if(extra.partial) assert.ok(p.partial, "expected partial: " + raw);
  if(value === null) assert.strictEqual(p.value, null, "expected null value for " + raw);
  else if(value !== undefined) assert.strictEqual(p.value, value, "parsed " + raw);
  return p;
}

function mime(file){
  if(/\.html$/.test(file)) return "text/html; charset=utf-8";
  if(/\.js$/.test(file)) return "text/javascript; charset=utf-8";
  if(/\.css$/.test(file)) return "text/css; charset=utf-8";
  if(/\.json$/.test(file) || /\.webmanifest$/.test(file)) return "application/json";
  if(/\.png$/.test(file)) return "image/png";
  if(/\.svg$/.test(file)) return "image/svg+xml";
  if(/\.ttf$/.test(file)) return "font/ttf";
  if(/\.pdf$/.test(file)) return "application/pdf";
  return "application/octet-stream";
}

function startServer(){
  return new Promise(function(resolve){
    var srv = http.createServer(function(req, res){
      var u = decodeURIComponent((req.url || "/").split("?")[0]);
      if(u === "/") u = "/index.html";
      var file = path.normalize(path.join(ROOT, u));
      if(file.indexOf(ROOT) !== 0){ res.writeHead(403); res.end(); return; }
      fs.readFile(file, function(err, buf){
        if(err){ res.writeHead(404); res.end("not found"); return; }
        res.writeHead(200, { "Content-Type": mime(file), "Cache-Control": "no-store" });
        res.end(buf);
      });
    });
    srv.listen(0, "127.0.0.1", function(){ resolve(srv); });
  });
}

function chromePath(){
  var cands = [process.env.CHROME, "google-chrome", "chromium", "chromium-browser", "/usr/local/bin/google-chrome"];
  for(var i = 0; i < cands.length; i++){
    if(!cands[i]) continue;
    try{ cp.execFileSync(cands[i], ["--version"], { stdio: "ignore" }); return cands[i]; }catch(e){}
  }
  throw new Error("Chrome is required for the mobile Score tab test.");
}

function getJSON(url){
  return new Promise(function(resolve, reject){
    http.get(url, function(res){
      var d = ""; res.on("data", function(c){ d += c; }); res.on("end", function(){ try{ resolve(JSON.parse(d)); }catch(e){ reject(e); } });
    }).on("error", reject);
  });
}

function Cdp(wsUrl){
  this.ws = new WebSocket(wsUrl);
  this.id = 0;
  this.pending = {};
  this.ready = new Promise(function(resolve, reject){
    this.ws.addEventListener("open", resolve);
    this.ws.addEventListener("error", reject);
  }.bind(this));
  this.ws.addEventListener("message", function(ev){
    var msg = JSON.parse(typeof ev.data === "string" ? ev.data : Buffer.from(ev.data).toString());
    if(msg.id && this.pending[msg.id]){
      var p = this.pending[msg.id]; delete this.pending[msg.id];
      if(msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else p.resolve(msg.result);
    }
  }.bind(this));
}
Cdp.prototype.send = function(method, params){
  var self = this;
  return this.ready.then(function(){
    var id = ++self.id;
    return new Promise(function(resolve, reject){
      self.pending[id] = { resolve: resolve, reject: reject };
      self.ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
    });
  });
};
Cdp.prototype.eval = function(expr){
  return this.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }).then(function(r){
    if(r.exceptionDetails) throw new Error(r.exceptionDetails.text || "eval failed");
    return r.result ? r.result.value : undefined;
  });
};
Cdp.prototype.close = function(){ try{ this.ws.close(); }catch(e){} };

function wait(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }

function seedState(){
  return {
    app: "spectre-qualifier", v: 1, mid: "mscoretimes01",
    match: { name: "FAM TPC Qualifier", date: "2026-12-19", venue: "Somerset West Pistol Club", qualId: "fam-tpc" },
    shooters: [
      { id: "shLive", first: "Amina", last: "Daniels", div: "SSP", pf: "minor", cat: "Lady", cls: "", squad: "Squad 1" },
      { id: "shOld", first: "Pieter", last: "Botha", div: "ESP", pf: "major", cat: "Open", cls: "A", squad: "Squad 1" }
    ],
    scores: {
      shOld: { par: { s1: { flag: "within", time: 3.1 }, s3: { flag: "within", time: 2.8 } }, hits: null }
    },
    tab: "score"
  };
}

function engineTests(){
  var q = E.get("fam-tpc");
  okParse("1.45", 1.45);
  okParse("1,62", 1.62);
  okParse("3.42", 3.42);
  okParse("3,42", 3.42);
  okParse("3.", 3, { partial: true });
  okParse("0.", 0, { partial: true });
  okParse("3,", 3, { partial: true });
  okParse("", null, { empty: true });
  assert.strictEqual(E.parseTime("-1.2").ok, false);
  assert.strictEqual(E.parseTime("abc").ok, false);
  assert.strictEqual(E.parseTime("3.4.2").ok, false);
  assert.strictEqual(E.parseTime("3,4,2").ok, false);
  assert.strictEqual(E.sumStringTimes([1.45, 1.62]), 3.07);
  assert.strictEqual(E.sumStringTimes([1.80, 1.60]), 3.40);

  var live = { par: {
    s1: { flag: "within", strings: [1.45, 1.62], time: 3.07 },
    s2: { flag: "within" }, s3: { flag: "within", time: 2.8 }, s4: { flag: "within" },
    s5: { flag: "within", strings: [1.80, 1.60], time: 3.40 },
    s6: { flag: "within" }, s7: { flag: "within" }
  }, hits: { inner: 27, outer: 3, miss: 0 } };
  var ev = E.evaluate(q, live);
  var s1 = ev.checks.filter(function(c){ return c.key === "s1"; })[0];
  var s5 = ev.checks.filter(function(c){ return c.key === "s5"; })[0];
  assert.strictEqual(s1.time, 3.07);
  assert.deepStrictEqual(s1.strings, [1.45, 1.62]);
  assert.strictEqual(s5.time, 3.40);
  assert.ok(ev.warnings.some(function(w){ return /Stage 5/.test(w) && /3\.4/.test(w) && /3\.3/.test(w); }), "over-par warning for 1.80+1.60 vs 3.3: " + ev.warnings.join(" | "));

  var legacy = { par: { s1: { flag: "within", time: 3.1 }, s3: { flag: "within", time: 2.8 } }, hits: null };
  var evL = E.evaluate(q, legacy);
  assert.strictEqual(evL.checks.filter(function(c){ return c.key === "s1"; })[0].time, 3.1);
  assert.strictEqual(evL.checks.filter(function(c){ return c.key === "s1"; })[0].strings, undefined);
  assert.strictEqual(E.recTime(legacy.par.s1), 3.1);

  var before = { par: { s1: { flag: "within", strings: [1.45, 1.62], time: 3.07 } } };
  var after = { par: { s1: { flag: "within", strings: [1.50, 1.62], time: 3.12 } } };
  var diff = E.diffRecords(q, before, after);
  assert.ok(diff.some(function(d){ return d.key === "s1.time" && d.from === "3.07 s" && d.to === "3.12 s"; }), JSON.stringify(diff));
  assert.ok(diff.some(function(d){ return /Str 1/.test(d.what) && d.from === "1.45 s" && d.to === "1.5 s"; }), JSON.stringify(diff));

  var sameSum = E.diffRecords(q,
    { par: { s1: { flag: "within", strings: [1.45, 1.62], time: 3.07 } } },
    { par: { s1: { flag: "within", strings: [1.50, 1.57], time: 3.07 } } });
  assert.ok(!sameSum.some(function(d){ return d.key === "s1.time"; }), "combined time unchanged");
  assert.ok(sameSum.some(function(d){ return /Str 1/.test(d.what); }) && sameSum.some(function(d){ return /Str 2/.test(d.what); }), JSON.stringify(sameSum));

  var payload = {
    match: { name: "FAM TPC Qualifier", date: "2026-12-19", venue: "Somerset West Pistol Club" },
    qual: { name: q.name, short: q.short, zones: q.zones, pass: q.pass, stages: q.stages },
    checks: E.parChecks(q), rounds: E.totalRounds(q), maxPoints: E.maxPoints(q),
    rows: [{ n: 1, name: "Amina Daniels", divCat: "SSP minor · Lady",
      checks: ev.checks.map(function(c){ return { flag: c.flag, time: c.time, par: c.par }; }),
      zones: ev.zones, tallied: true, points: ev.points, result: ev.status, notes: ev.warnings.map(function(w){ return "Warning: " + w; }) }],
    printedAt: "2026-12-19T16:45:00.000Z"
  };
  return Pdf.build(payload).then(function(doc){
    var buf = Buffer.from(doc.output("arraybuffer"));
    assert.ok(buf.length > 1000);
    fs.mkdirSync(OUT, { recursive: true });
    var pdfPath = path.join(OUT, "fam-tpc-string-times.pdf");
    fs.writeFileSync(pdfPath, buf);
    var text = cp.execFileSync("pdftotext", ["-layout", pdfPath, "-"], { encoding: "utf8" });
    assert.ok(text.indexOf("3.07") >= 0, "PDF should print the auto-summed 3.07 time\n" + text);
    assert.ok(text.indexOf("3.4") >= 0, "PDF should print the auto-summed 3.4 time\n" + text);
    console.log("ok  engine parse / auto-sum / legacy / diff / PDF times");
  });
}

function uiTests(){
  var chrome = chromePath();
  var userDir = fs.mkdtempSync(path.join(require("os").tmpdir(), "sq-chrome-"));
  var dbgPort = 9222 + Math.floor(Math.random() * 200);
  return startServer().then(function(srv){
    var port = srv.address().port;
    var proc = cp.spawn(chrome, [
      "--headless=new", "--disable-gpu", "--no-sandbox", "--disable-dev-shm-usage",
      "--remote-debugging-port=" + dbgPort, "--user-data-dir=" + userDir,
      "--window-size=390,844", "about:blank"
    ], { stdio: ["ignore", "ignore", "pipe"] });
    var killed = false;
    function stop(){
      if(killed) return; killed = true;
      try{ proc.kill("SIGKILL"); }catch(e){}
      try{ srv.close(); }catch(e){}
      try{ fs.rmSync(userDir, { recursive: true, force: true }); }catch(e){}
    }
    function ready(){
      var n = 0;
      function tryOnce(){
        return getJSON("http://127.0.0.1:" + dbgPort + "/json/version").catch(function(){
          if(++n > 40) throw new Error("Chrome debugger did not start");
          return wait(150).then(tryOnce);
        });
      }
      return tryOnce();
    }
    return ready().then(function(){
      return getJSON("http://127.0.0.1:" + dbgPort + "/json/list");
    }).then(function(tabs){
      var page = tabs.filter(function(t){ return t.type === "page"; })[0] || tabs[0];
      var cdp = new Cdp(page.webSocketDebuggerUrl);
      return cdp.send("Page.enable").then(function(){ return cdp.send("Runtime.enable"); }).then(function(){
        return cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      }).then(function(){
        return cdp.send("Page.navigate", { url: "http://127.0.0.1:" + port + "/index.html" });
      }).then(function(){ return wait(400); }).then(function(){
        return cdp.eval("localStorage.clear(); localStorage.setItem('spectreQualifier.v1', " + JSON.stringify(JSON.stringify(seedState())) + "); location.reload(); true");
      }).then(function(){ return wait(500); }).then(function(){
        return cdp.eval("document.querySelector('[data-sh=\"shLive\"]').click(); true");
      }).then(function(){ return wait(200); }).then(function(){
        return cdp.eval([
          "(function(){",
          "  var s1 = document.querySelector('.stage[data-key=\"s1\"]');",
          "  var s3 = document.querySelector('.stage[data-key=\"s3\"]');",
          "  if(!s1 || !s3) throw new Error('missing stages');",
          "  if(s1.querySelector('[data-time]')) throw new Error('stage 1 should use string inputs');",
          "  if(!s3.querySelector('[data-time]')) throw new Error('stage 3 should keep a single time input');",
          "  if(s3.querySelector('[data-str]')) throw new Error('stage 3 should not show string inputs');",
          "  var t1 = s1.querySelector('[data-str=\"0\"]'), t2 = s1.querySelector('[data-str=\"1\"]');",
          "  if(t1.type !== 'text' || t1.getAttribute('inputmode') !== 'decimal') throw new Error('string input type');",
          "  if(s3.querySelector('[data-time]').type !== 'text') throw new Error('stage 3 type');",
          "  s1.querySelector('[data-flag=\"within\"]').click();",
          "  function type(el, v){ el.focus(); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }",
          "  type(t1, '1,45'); type(t2, '1.62');",
          "  var tot = s1.querySelector('[data-total]').textContent;",
          "  if(tot.indexOf('3.07') < 0) throw new Error('live total not 3.07: ' + tot);",
          "  var rec = JSON.parse(localStorage.getItem('spectreQualifier.v1')).scores.shLive.par.s1;",
          "  if(rec.time !== 3.07) throw new Error('stored time ' + rec.time);",
          "  if(!rec.strings || rec.strings[0] !== 1.45 || rec.strings[1] !== 1.62) throw new Error('stored strings ' + JSON.stringify(rec.strings));",
          "  var s5 = document.querySelector('.stage[data-key=\"s5\"]');",
          "  s5.querySelector('[data-flag=\"within\"]').click();",
          "  type(s5.querySelector('[data-str=\"0\"]'), '1.80'); type(s5.querySelector('[data-str=\"1\"]'), '1,60');",
          "  var rec5 = JSON.parse(localStorage.getItem('spectreQualifier.v1')).scores.shLive.par.s5;",
          "  if(rec5.time !== 3.4) throw new Error('s5 time ' + rec5.time);",
          "  var banners = Array.prototype.map.call(document.querySelectorAll('.banner'), function(b){ return b.textContent; }).join(' ');",
          "  if(banners.indexOf('3.4') < 0 || banners.indexOf('3.3') < 0) throw new Error('banner missing over-par warning: ' + banners);",
          "  type(s3.querySelector('[data-time]'), '2,80');",
          "  var rec3 = JSON.parse(localStorage.getItem('spectreQualifier.v1')).scores.shLive.par.s3;",
          "  if(!rec3 || rec3.time !== 2.8) throw new Error('stage 3 comma time ' + JSON.stringify(rec3));",
          "  var keep = t1.value; t1.value = '1.'; t1.dispatchEvent(new Event('input', { bubbles: true }));",
          "  if(t1.value !== '1.') throw new Error('partial decimal was rewritten: ' + t1.value);",
          "  t1.value = keep; t1.dispatchEvent(new Event('input', { bubbles: true }));",
          "  var overflow = document.documentElement.scrollWidth > 390;",
          "  if(overflow) throw new Error('horizontal overflow ' + document.documentElement.scrollWidth);",
          "  return { tot: tot, overflow: overflow };",
          "})()"
        ].join("\n"));
      }).then(function(){
        return cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 1100, deviceScaleFactor: 2, mobile: true });
      }).then(function(){
        return cdp.eval("window.scrollTo(0,0); true");
      }).then(function(){ return wait(150); }).then(function(){
        return cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      }).then(function(shot){
        fs.mkdirSync(ART, { recursive: true });
        fs.mkdirSync(OUT, { recursive: true });
        var light = Buffer.from(shot.data, "base64");
        fs.writeFileSync(path.join(ART, "score-tab-mobile-light.png"), light);
        fs.writeFileSync(path.join(OUT, "score-tab-mobile-light.png"), light);
        return cdp.eval("document.getElementById('themeB').click(); document.documentElement.getAttribute('data-theme')");
      }).then(function(theme){
        assert.strictEqual(theme, "dark");
        return cdp.eval("localStorage.getItem('spectreQualifier.theme')");
      }).then(function(saved){
        assert.strictEqual(saved, "dark");
        return cdp.eval("window.scrollTo(0,0); true");
      }).then(function(){ return wait(150); }).then(function(){
        return cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      }).then(function(shot){
        var dark = Buffer.from(shot.data, "base64");
        fs.writeFileSync(path.join(ART, "score-tab-mobile-dark.png"), dark);
        fs.writeFileSync(path.join(OUT, "score-tab-mobile-dark.png"), dark);
        return cdp.eval("location.reload(); true");
      }).then(function(){ return wait(500); }).then(function(){
        return cdp.eval("document.documentElement.getAttribute('data-theme')");
      }).then(function(theme){
        assert.strictEqual(theme, "dark", "dark mode should persist across reload");
        return cdp.eval("document.querySelector('[data-sh=\"shOld\"]').click(); true");
      }).then(function(){ return wait(200); }).then(function(){
        return cdp.eval([
          "(function(){",
          "  var s1 = document.querySelector('.stage[data-key=\"s1\"]');",
          "  var tot = s1.querySelector('[data-total]').textContent;",
          "  if(tot.indexOf('3.10') < 0 && tot.indexOf('3.1') < 0) throw new Error('legacy total missing: ' + tot);",
          "  if(s1.querySelector('[data-str=\"0\"]').value) throw new Error('legacy string fields should stay empty');",
          "  var rec = JSON.parse(localStorage.getItem('spectreQualifier.v1')).scores.shOld.par.s1;",
          "  if(rec.time !== 3.1 || rec.strings) throw new Error('legacy record mutated: ' + JSON.stringify(rec));",
          "  var s3 = document.querySelector('.stage[data-key=\"s3\"] [data-time]');",
          "  if(!s3 || String(s3.value) !== '2.8') throw new Error('legacy stage 3 time ' + (s3 && s3.value));",
          "  return true;",
          "})()"
        ].join("\n"));
      }).then(function(){
        cdp.close(); stop();
        console.log("ok  mobile Score tab  screenshots in " + ART);
      }, function(err){ cdp.close(); stop(); throw err; });
    }, function(err){ stop(); throw err; });
  });
}

engineTests().then(uiTests).catch(function(e){ console.error(e && e.stack || e); process.exit(1); });
