/* Node + headless Chrome: stagedef file/hash import, SVG sanitization, briefing render, verified scoring unchanged. */
"use strict";
var fs = require("fs"), path = require("path"), http = require("http"), cp = require("child_process"), assert = require("assert"), zlib = require("zlib");
var ROOT = path.join(__dirname, "..");
var E = require(path.join(ROOT, "engine.js"));
require(path.join(ROOT, "qualifiers", "fam-tpc.js"));
require(path.join(ROOT, "qualifiers", "fbi-pistol.todo.js"));
require(path.join(ROOT, "qualifiers", "fbi-shotgun.todo.js"));
var SD = require(path.join(ROOT, "stagedef.js"));
var SAMPLE = JSON.parse(fs.readFileSync(path.join(__dirname, "stagedef-sample.json"), "utf8"));
var ART = process.env.SQ_ARTIFACTS || "/opt/cursor/artifacts";
var OUT = path.join(ROOT, "tests", "out");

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
  throw new Error("Chrome is required for the stagedef UI test.");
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
    if(r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text || "eval failed");
    return r.result ? r.result.value : undefined;
  });
};
Cdp.prototype.close = function(){ try{ this.ws.close(); }catch(e){} };
function wait(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }

function famSnap(){
  var q = E.get("fam-tpc");
  return JSON.stringify({
    id: q.id, status: q.status, version: q.version, totalRounds: q.totalRounds, maxPoints: q.maxPoints,
    pass: q.pass, zones: q.zones, stages: q.stages, firearm: q.firearm
  });
}

function nodeTests(){
  var before = famSnap();
  var def = SD.parseJSON(JSON.stringify(SAMPLE));
  assert.strictEqual(def.kind, "stagedef");
  assert.strictEqual(def.v, 1);
  assert.strictEqual(def.stage.title, "Bay 3 – Draw and move");
  assert.strictEqual(def.summary.targets.paper, 4);
  assert.strictEqual(def.summary.rounds, 12);
  assert.ok(def.thumb.indexOf("<svg") >= 0);
  assert.ok(def.rules.length === 3);

  assert.throws(function(){ SD.parseJSON(JSON.stringify({ kind: "stage", v: 1, stage: { title: "X" } })); }, /stagedef/);
  assert.throws(function(){ SD.parseJSON(JSON.stringify({ kind: "stagedef", v: 2, stage: { title: "X" } })); }, /v: 1/);
  assert.throws(function(){ SD.parseJSON("{"); }, /JSON/);

  var dirty = SD.sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)" viewBox="0 0 10 10"><script>alert(1)</script><rect x="1" y="1" width="4" height="4" onclick="steal()"/><a href="https://evil.example/x"><circle cx="2" cy="2" r="1"/></a><use href="https://evil.example/s.svg#x"/><use href="#ok"/><image href="https://evil.example/p.png"/></svg>');
  assert.ok(dirty.indexOf("<svg") >= 0, dirty);
  assert.ok(!/script/i.test(dirty), dirty);
  assert.ok(!/\son[a-z]+\s*=/i.test(dirty), dirty);
  assert.ok(!/evil\.example/i.test(dirty), dirty);
  assert.ok(!/<image/i.test(dirty), dirty);
  assert.ok(dirty.indexOf('href="#ok"') >= 0, dirty);
  assert.ok(dirty.indexOf("<rect") >= 0, dirty);

  var pii = JSON.parse(JSON.stringify(SAMPLE));
  pii.email = "shooter@example.com";
  pii.idNumber = "8001015009087";
  pii.cell = "0821234567";
  pii.stage.subtitle = "Call 082 123 4567 or mail shooter@example.com";
  pii.shooters = [{ first: "A", last: "B", email: "a@b.com" }];
  var cleaned = SD.parseObject(pii);
  var packed = JSON.stringify(cleaned);
  assert.ok(packed.indexOf("shooter@example.com") < 0, packed);
  assert.ok(packed.indexOf("8001015009087") < 0, packed);
  assert.ok(packed.indexOf("0821234567") < 0, packed);
  assert.ok(packed.indexOf("082 123 4567") < 0, packed);
  assert.ok(!cleaned.email && !cleaned.shooters && !cleaned.idNumber);

  var html = SD.briefingHTML(def, function(s){ return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){ return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); });
  assert.ok(html.indexOf("Bay 3") >= 0);
  assert.ok(html.indexOf("4</b> paper") >= 0);
  assert.ok(html.indexOf("<svg") >= 0);
  assert.ok(html.indexOf("does not change") < 0);
  assert.ok(html.indexOf("Scoring still uses the verified qualifier") >= 0);

  var q = E.get("fam-tpc");
  var rec = { par: { s1: { flag: "within" }, s2: { flag: "within" }, s3: { flag: "within" }, s4: { flag: "within" }, s5: { flag: "within" }, s6: { flag: "within" }, s7: { flag: "within" } }, hits: { inner: 27, outer: 3, miss: 0 } };
  var ev = E.evaluate(q, rec);
  assert.strictEqual(ev.status, "PASS");
  assert.strictEqual(ev.points, 141);
  assert.strictEqual(E.totalRounds(q), 30);
  assert.strictEqual(q.pass.minPoints, 135);
  assert.strictEqual(famSnap(), before, "verified FAM TPC config mutated");
  assert.strictEqual(E.get("fbi-pistol").status, "todo");
  assert.strictEqual(E.validate(E.get("fam-tpc")).runnable, true);

  var payloadZ = "Z" + zlib.deflateRawSync(Buffer.from(JSON.stringify(SAMPLE), "utf8")).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return SD.decodeHash("#stagedef=" + payloadZ).then(function(fromHash){
    assert.strictEqual(fromHash.stage.title, def.stage.title);
    var payloadP = "P" + Buffer.from(JSON.stringify(SAMPLE), "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return SD.decodeHash("#stagedef=" + payloadP);
  }).then(function(plain){
    assert.strictEqual(plain.summary.rounds, 12);
    return SD.encodeHash(SAMPLE);
  }).then(function(hash){
    assert.ok(/^#stagedef=[ZP]/.test(hash), hash);
    return SD.decodeHash(hash);
  }).then(function(round){
    assert.strictEqual(round.stage.title, SAMPLE.stage.title);
    assert.strictEqual(famSnap(), before);
    console.log("ok  stagedef parse / hash / sanitize / PII / FAM TPC unchanged");
  });
}

function uiTests(){
  var chrome = chromePath();
  var userDir = fs.mkdtempSync(path.join(require("os").tmpdir(), "sq-stagedef-"));
  var dbgPort = 9333 + Math.floor(Math.random() * 200);
  var samplePath = path.join(__dirname, "stagedef-sample.json");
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
    var cdp;
    return ready().then(function(){
      return getJSON("http://127.0.0.1:" + dbgPort + "/json/list");
    }).then(function(tabs){
      var page = tabs.filter(function(t){ return t.type === "page"; })[0] || tabs[0];
      cdp = new Cdp(page.webSocketDebuggerUrl);
      return cdp.send("Page.enable").then(function(){ return cdp.send("Runtime.enable"); }).then(function(){ return cdp.send("DOM.enable"); });
    }).then(function(){
      return cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: "window.SQ_TEST_HOOKS = true;" });
    }).then(function(){
      return cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    }).then(function(){
      return cdp.send("Page.navigate", { url: "http://127.0.0.1:" + port + "/index.html" });
    }).then(function(){ return wait(500); }).then(function(){
      return cdp.eval("localStorage.clear(); location.reload(); true");
    }).then(function(){ return wait(500); }).then(function(){
      return cdp.eval("!!window.SQAPP && !!window.SQStageDef && !!document.getElementById('sdLoad')");
    }).then(function(ok){
      assert.ok(ok, "app hooks / import button missing");
      return cdp.send("Runtime.evaluate", { expression: "document.getElementById('sdFile')" });
    }).then(function(r){
      var objectId = r.result.objectId;
      return cdp.send("DOM.setFileInputFiles", { files: [samplePath], objectId: objectId });
    }).then(function(){
      return cdp.eval("document.getElementById('sdFile').dispatchEvent(new Event('change', { bubbles: true })); true");
    }).then(function(){ return wait(400); }).then(function(){
      return cdp.eval([
        "(function(){",
        "  var brief = document.getElementById('stageBrief');",
        "  if(!brief) throw new Error('briefing missing after file import');",
        "  var t = brief.textContent;",
        "  if(t.indexOf('Bay 3') < 0) throw new Error('title missing: ' + t);",
        "  if(t.indexOf('Handgun') < 0) throw new Error('firearms missing');",
        "  if(t.indexOf('12.5') < 0) throw new Error('par missing');",
        "  if(t.indexOf('Limited') < 0) throw new Error('limited missing');",
        "  if(t.indexOf('Cover') < 0) throw new Error('cover missing');",
        "  if(t.indexOf('paper') < 0 || t.indexOf('steel') < 0 || t.indexOf('no-shoot') < 0) throw new Error('targets missing');",
        "  if(t.indexOf('12') < 0) throw new Error('rounds missing');",
        "  if(t.indexOf('Cover bonus applies') < 0) throw new Error('rules missing');",
        "  if(!document.querySelector('#stageThumb svg')) throw new Error('diagram missing');",
        "  var st = JSON.parse(localStorage.getItem('spectreQualifier.v1'));",
        "  if(!st.briefing || st.briefing.stage.title.indexOf('Bay 3') < 0) throw new Error('briefing not stored');",
        "  if(st.match.qualId !== 'fam-tpc') throw new Error('qualId changed');",
        "  var q = SQEngine.get('fam-tpc');",
        "  if(q.pass.minPoints !== 135 || SQEngine.totalRounds(q) !== 30 || q.stages[0].par !== 3.3) throw new Error('FAM TPC scoring config changed');",
        "  if(document.body.textContent.indexOf('30 rounds') < 0) throw new Error('verified course summary missing');",
        "  return true;",
        "})()"
      ].join("\n"));
    }).then(function(){
      return cdp.eval("document.querySelector('nav button[data-tab=\"score\"]').click(); true");
    }).then(function(){ return wait(200); }).then(function(){
      return cdp.eval("document.getElementById('scoreBrief') && document.getElementById('scoreBrief').textContent.indexOf('Bay 3') >= 0 && !!document.querySelector('#scoreBrief svg')");
    }).then(function(ok){
      assert.ok(ok, "Score tab briefing missing");
      return SD.encodeHash(SAMPLE);
    }).then(function(hash){
      return cdp.eval("localStorage.clear(); true").then(function(){
        return cdp.send("Page.navigate", { url: "about:blank" });
      }).then(function(){ return wait(150); }).then(function(){
        return cdp.send("Page.navigate", { url: "http://127.0.0.1:" + port + "/index.html" + hash });
      }).then(function(){ return wait(700); }).then(function(){
        return cdp.eval([
          "(function(){",
          "  var brief = document.getElementById('stageBrief');",
          "  if(!brief || brief.textContent.indexOf('Bay 3') < 0) throw new Error('hash import failed: ' + (brief && brief.textContent));",
          "  if(!document.querySelector('#stageThumb svg')) throw new Error('hash diagram missing');",
          "  if(location.hash) throw new Error('hash should be cleared after import');",
          "  return true;",
          "})()"
        ].join("\n"));
      });
    }).then(function(){
      var evil = JSON.parse(JSON.stringify(SAMPLE));
      evil.thumb = '<svg xmlns="http://www.w3.org/2000/svg" onload="window.__xss=1" viewBox="0 0 10 10"><script>window.__xss=1</script><rect width="10" height="10" fill="#ccc"/></svg>';
      evil.email = "hidden@example.com";
      evil.stage.subtitle = "ID 8001015009087 cell 0821234567";
      return cdp.eval("window.SQAPP.importStageText(" + JSON.stringify(JSON.stringify(evil)) + ", 'file'); true");
    }).then(function(){ return wait(250); }).then(function(){
      return cdp.eval([
        "(function(){",
        "  if(window.__xss) throw new Error('SVG script ran');",
        "  var html = document.getElementById('stageBrief').innerHTML;",
        "  if(/<script/i.test(html) || /onload=/i.test(html)) throw new Error('unsafe SVG remained: ' + html);",
        "  var stored = localStorage.getItem('spectreQualifier.v1');",
        "  if(stored.indexOf('hidden@example.com') >= 0) throw new Error('email stored');",
        "  if(stored.indexOf('8001015009087') >= 0) throw new Error('ID stored');",
        "  if(stored.indexOf('0821234567') >= 0) throw new Error('cell stored');",
        "  if(document.body.textContent.indexOf('hidden@example.com') >= 0) throw new Error('email displayed');",
        "  if(document.body.textContent.indexOf('8001015009087') >= 0) throw new Error('ID displayed');",
        "  var q = SQEngine.get('fam-tpc');",
        "  if(q.status !== 'verified' || q.pass.minPoints !== 135) throw new Error('verified config changed after import');",
        "  return true;",
        "})()"
      ].join("\n"));
    }).then(function(){
      return cdp.eval("window.SQAPP.importStageText(" + JSON.stringify(JSON.stringify(SAMPLE)) + ", 'file'); true");
    }).then(function(){ return wait(200); }).then(function(){
      return cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 1100, deviceScaleFactor: 2, mobile: true });
    }).then(function(){
      return cdp.eval("document.querySelector('nav button[data-tab=\"match\"]').click(); var b = document.getElementById('briefCard'); if(b) b.scrollIntoView(); true");
    }).then(function(){ return wait(200); }).then(function(){
      return cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    }).then(function(shot){
      fs.mkdirSync(ART, { recursive: true });
      fs.mkdirSync(OUT, { recursive: true });
      var buf = Buffer.from(shot.data, "base64");
      fs.writeFileSync(path.join(ART, "stagedef-briefing-match.png"), buf);
      fs.writeFileSync(path.join(OUT, "stagedef-briefing-match.png"), buf);
      return cdp.eval("document.querySelector('nav button[data-tab=\"score\"]').click(); var b = document.getElementById('scoreBrief'); if(b) b.scrollIntoView(); true");
    }).then(function(){ return wait(200); }).then(function(){
      return cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    }).then(function(shot){
      var buf = Buffer.from(shot.data, "base64");
      fs.writeFileSync(path.join(ART, "stagedef-briefing-score.png"), buf);
      fs.writeFileSync(path.join(OUT, "stagedef-briefing-score.png"), buf);
      cdp.close(); stop();
      console.log("ok  stagedef UI file/hash/briefing/XSS/PII  screenshot in " + ART);
    }, function(err){ if(cdp) cdp.close(); stop(); throw err; });
  });
}

nodeTests().then(uiTests).catch(function(e){ console.error(e && e.stack || e); process.exit(1); });
