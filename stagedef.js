/* stagedef.js – import a Stage Designer briefing (kind "stagedef", v 1).
   Briefing only: never changes qualifier scoring configs, never stores shooter PII.
   Hash links use the same Z/P + base64url + deflate-raw packing as the Stage Designer / Scoring QR packs. */
(function(root){
  "use strict";

  var KIND = "stagedef", VER = 1, MAX_JSON = 400000, MAX_SVG = 250000;
  var PII_KEY = /^(email|emails|e-?mail|idno|idnum|idnumber|id_?number|said|rsaid|identity|identitynumber|passport|cell|cellno|cellphone|mobile|phone|tel|telephone|contact|contactno|msisdn|whatsapp|tok|token|shooters|shooter|entries|private)$/i;
  var ALLOW = {
    svg: 1, g: 1, defs: 1, symbol: 1, use: 1, path: 1, rect: 1, circle: 1, ellipse: 1, line: 1,
    polyline: 1, polygon: 1, text: 1, tspan: 1, title: 1, desc: 1, clippath: 1, mask: 1,
    lineargradient: 1, radialgradient: 1, stop: 1, marker: 1, pattern: 1
  };
  var DROP = {
    script: 1, foreignobject: 1, iframe: 1, object: 1, embed: 1, image: 1, audio: 1, video: 1,
    animate: 1, animatetransform: 1, animatemotion: 1, set: 1, handler: 1, a: 1, style: 1,
    link: 1, meta: 1, base: 1, form: 1, input: 1, button: 1, textarea: 1, select: 1
  };

  function looksPii(text){
    text = String(text == null ? "" : text);
    return /@[^\s"]+\.[a-z]{2,}/i.test(text) || /(^|[^0-9.])[0-9]{13}([^0-9]|$)/.test(text) || /(\+27|(^|[^0-9.])0)[6-8][0-9][ -]?[0-9]{3}[ -]?[0-9]{4}([^0-9]|$)/.test(text);
  }
  function scrubText(s){
    s = String(s == null ? "" : s);
    if(!s) return "";
    s = s.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[removed]");
    s = s.replace(/(\+27|(^|[^0-9.])0)[6-8][0-9][ -]?[0-9]{3}[ -]?[0-9]{4}(?![0-9])/g, function(m, p1, p2){ return (p2 || "") + "[removed]"; });
    s = s.replace(/(^|[^0-9.])[0-9]{13,}(?![0-9])/g, "$1[removed]");
    return s;
  }
  function clip(s, n){ s = scrubText(s).replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n) : s; }
  function asBool(v){ return v === true || v === "true" || v === 1 || v === "1"; }
  function asNum(v){
    if(typeof v === "number" && isFinite(v)) return v;
    if(typeof v === "string" && v.trim() && isFinite(+v)) return +v;
    return null;
  }
  function asList(v){
    if(Array.isArray(v)) return v.map(function(x){ return clip(x, 80); }).filter(Boolean).slice(0, 20);
    if(v == null || v === "") return [];
    return [clip(v, 80)].filter(Boolean);
  }
  function asRules(v){
    if(Array.isArray(v)) return v.map(function(x){ return clip(typeof x === "string" ? x : (x && (x.text || x.rule || x.title)) || "", 400); }).filter(Boolean).slice(0, 40);
    if(v && typeof v === "object") return asRules(v.items || v.lines || v.notes || []);
    var s = clip(v, 2000);
    return s ? [s] : [];
  }

  function decodeEntities(s){
    return String(s).replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, function(_, e){
      if(e.charAt(0) === "#"){
        var n = e.charAt(1).toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return isFinite(n) ? String.fromCharCode(n) : "";
      }
      var m = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
      return m[e.toLowerCase()] || "";
    });
  }
  function attrUnsafe(name, value){
    var n = String(name || "").toLowerCase(), v = decodeEntities(String(value || "")).replace(/[\s\u0000-\u001f]+/g, "").toLowerCase();
    if(!n || /^on/.test(n)) return true;
    if(n === "href" || n === "xlink:href" || n === "src" || n === "xlink:src"){
      return v.charAt(0) !== "#";
    }
    if(/javascript:|vbscript:|data:|https?:|\/\//.test(v) && (n === "href" || n === "xlink:href" || n === "src" || n.indexOf("href") >= 0)) return true;
    if(n === "style" && /url\s*\(|expression|javascript:|@import|behavior|-moz-binding/i.test(decodeEntities(value))) return true;
    if(n.indexOf("href") >= 0 && v.charAt(0) !== "#") return true;
    return false;
  }
  function parseAttrs(src){
    var out = [], i = 0, n = src.length;
    while(i < n){
      while(i < n && /\s/.test(src.charAt(i))) i++;
      if(i >= n) break;
      var ns = i;
      while(i < n && !/[\s=/>]/.test(src.charAt(i))) i++;
      var name = src.slice(ns, i);
      while(i < n && /\s/.test(src.charAt(i))) i++;
      var value = "";
      if(src.charAt(i) === "="){
        i++;
        while(i < n && /\s/.test(src.charAt(i))) i++;
        var q = src.charAt(i);
        if(q === '"' || q === "'"){
          i++; var vs = i; while(i < n && src.charAt(i) !== q) i++;
          value = src.slice(vs, i); if(src.charAt(i) === q) i++;
        } else {
          var us = i; while(i < n && !/[\s>]/.test(src.charAt(i))) i++;
          value = src.slice(us, i);
        }
      }
      if(name) out.push({ name: name, value: value });
    }
    return out;
  }
  function serializeOpen(name, attrs, selfClose){
    var h = "<" + name;
    attrs.forEach(function(a){
      if(attrUnsafe(a.name, a.value)) return;
      h += " " + a.name + '="' + String(a.value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;") + '"';
    });
    return h + (selfClose ? "/>" : ">");
  }

  /* Allow-list SVG sanitizer: drops script / foreignObject / event handlers / external hrefs. */
  function sanitizeSvg(raw){
    var s = String(raw == null ? "" : raw);
    if(!s || s.length > MAX_SVG) return "";
    s = s.replace(/^\uFEFF/, "").replace(/<\?xml[\s\S]*?\?>/gi, "").replace(/<!DOCTYPE[\s\S]*?>/gi, "").replace(/<!--[\s\S]*?-->/g, "");
    var i = 0, n = s.length, out = "", skip = 0, sawSvg = false, stack = [];
    while(i < n){
      var lt = s.indexOf("<", i);
      if(lt < 0){ if(!skip) out += scrubText(s.slice(i)); break; }
      if(!skip) out += scrubText(s.slice(i, lt));
      if(s.substr(lt, 2) === "</"){
        var gt = s.indexOf(">", lt + 2); if(gt < 0) break;
        var cname = s.slice(lt + 2, gt).replace(/\s+/g, "").toLowerCase();
        if(skip){ if(DROP[cname] || !ALLOW[cname]) skip = Math.max(0, skip - 1); }
        else if(ALLOW[cname]){ out += "</" + cname + ">"; if(stack.length) stack.pop(); }
        i = gt + 1; continue;
      }
      if(s.charAt(lt + 1) === "!" || s.charAt(lt + 1) === "?"){
        var g2 = s.indexOf(">", lt + 1); i = g2 < 0 ? n : g2 + 1; continue;
      }
      var gt2 = s.indexOf(">", lt + 1); if(gt2 < 0) break;
      var inner = s.slice(lt + 1, gt2);
      var selfClose = /\/\s*$/.test(inner);
      inner = inner.replace(/\/\s*$/, "");
      var sp = inner.search(/\s/);
      var name = (sp < 0 ? inner : inner.slice(0, sp)).toLowerCase().replace(/[^a-z0-9:-]/g, "");
      var attrs = parseAttrs(sp < 0 ? "" : inner.slice(sp));
      i = gt2 + 1;
      if(!name) continue;
      if(DROP[name] || !ALLOW[name]){
        if(!selfClose) skip++;
        continue;
      }
      if(skip){ if(!selfClose) skip++; continue; }
      if(name === "svg") sawSvg = true;
      out += serializeOpen(name, attrs, selfClose);
      if(!selfClose) stack.push(name);
    }
    while(stack.length) out += "</" + stack.pop() + ">";
    if(!sawSvg) return "";
    if(/<script|on[a-z]+\s*=|javascript:|xlink:href\s*=\s*["']?\s*(https?:|\/\/|data:)/i.test(out)) return "";
    return out;
  }

  function stripPiiDeep(o){
    if(Array.isArray(o)) return o.map(stripPiiDeep);
    if(o && typeof o === "object"){
      var r = {}, k;
      for(k in o){
        if(!Object.prototype.hasOwnProperty.call(o, k)) continue;
        if(PII_KEY.test(String(k).replace(/[\s_-]/g, ""))) continue;
        r[k] = stripPiiDeep(o[k]);
      }
      return r;
    }
    return typeof o === "string" ? scrubText(o) : o;
  }

  function parseObject(raw){
    if(!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("That is not a stage definition.");
    raw = stripPiiDeep(raw);
    if(raw.kind !== KIND) throw new Error('This file is not a stage definition (kind must be "stagedef").');
    if(+raw.v !== VER) throw new Error("This stage definition version is not supported (need v: 1).");
    var st = raw.stage && typeof raw.stage === "object" && !Array.isArray(raw.stage) ? raw.stage : {};
    var sum = raw.summary && typeof raw.summary === "object" && !Array.isArray(raw.summary) ? raw.summary : {};
    var tg = sum.targets && typeof sum.targets === "object" && !Array.isArray(sum.targets) ? sum.targets : {};
    var title = clip(st.title, 120);
    if(!title) throw new Error("The stage definition has no title.");
    var def = {
      kind: KIND, v: VER,
      stage: {
        title: title,
        subtitle: clip(st.subtitle, 200),
        firearms: asList(st.firearms),
        parTime: asNum(st.parTime),
        limited: st.limited == null ? null : asBool(st.limited),
        cover: st.cover == null ? null : asBool(st.cover)
      },
      summary: {
        targets: {
          paper: asNum(tg.paper) || 0,
          steel: asNum(tg.steel) || 0,
          noshoot: asNum(tg.noshoot) || 0
        },
        rounds: asNum(sum.rounds),
        roundsNote: clip(sum.roundsNote, 200)
      },
      rules: asRules(raw.rules),
      thumb: sanitizeSvg(raw.thumb)
    };
    var packed = JSON.stringify(def);
    if(packed.length > MAX_JSON) throw new Error("The stage definition is too large.");
    if(looksPii(packed)) throw new Error("The stage definition looks like it contains an e-mail, ID or cell number. Those are not kept in this app.");
    return def;
  }

  function parseJSON(txt){
    txt = String(txt || "");
    if(!txt.trim()) throw new Error("The file is empty.");
    if(txt.length > MAX_JSON) throw new Error("The file is too large.");
    var raw;
    try{ raw = JSON.parse(txt); }catch(e){ throw new Error("The file is not valid JSON."); }
    return parseObject(raw);
  }

  function b64u(bytes){
    var s = "", i;
    if(typeof Buffer !== "undefined" && bytes instanceof Buffer) return bytes.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    for(i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray ? bytes.subarray(i, i + 0x8000) : bytes.slice(i, i + 0x8000));
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function unb64u(s){
    s = String(s || "").replace(/-/g, "+").replace(/_/g, "/");
    while(s.length % 4) s += "=";
    if(typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(s, "base64"));
    var b = atob(s), u = new Uint8Array(b.length), i;
    for(i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return u;
  }
  function utf8Decode(bytes){
    if(typeof TextDecoder !== "undefined") return new TextDecoder().decode(bytes);
    return Buffer.from(bytes).toString("utf8");
  }
  function utf8Encode(str){
    if(typeof TextEncoder !== "undefined") return new TextEncoder().encode(str);
    return new Uint8Array(Buffer.from(String(str), "utf8"));
  }
  function inflateRaw(bytes){
    if(typeof DecompressionStream !== "undefined"){
      var cs = new DecompressionStream("deflate-raw"), w = cs.writable.getWriter();
      w.write(bytes); w.close();
      return new Response(cs.readable).arrayBuffer().then(function(ab){ return new Uint8Array(ab); });
    }
    if(typeof require === "function"){
      try{ return Promise.resolve(new Uint8Array(require("zlib").inflateRawSync(Buffer.from(bytes)))); }catch(e){ return Promise.reject(e); }
    }
    return Promise.reject(new Error("This phone cannot unpack a compressed stage link – use the file instead."));
  }
  function deflateRaw(bytes){
    if(typeof CompressionStream !== "undefined"){
      var cs = new CompressionStream("deflate-raw"), w = cs.writable.getWriter();
      w.write(bytes); w.close();
      return new Response(cs.readable).arrayBuffer().then(function(ab){ return new Uint8Array(ab); });
    }
    if(typeof require === "function"){
      try{ return Promise.resolve(new Uint8Array(require("zlib").deflateRawSync(Buffer.from(bytes)))); }catch(e){ return Promise.reject(e); }
    }
    return Promise.reject(new Error("compress unavailable"));
  }

  function payloadFromHash(hash){
    hash = String(hash || "");
    if(hash.charAt(0) === "#") hash = hash.slice(1);
    var m = /^stagedef=(.*)$/i.exec(hash);
    if(!m) return "";
    var p = m[1];
    try{ p = decodeURIComponent(p); }catch(e){}
    return p;
  }

  function decodePayload(payload){
    payload = String(payload || "").trim();
    if(!payload) return Promise.reject(new Error("The stage link is empty."));
    if(payload.charAt(0) === "{") return Promise.resolve(parseJSON(payload));
    var mode = payload.charAt(0), bytes;
    try{ bytes = unb64u(payload.slice(1)); }catch(e){ return Promise.reject(new Error("The stage link is not readable.")); }
    var go = mode === "Z" ? inflateRaw(bytes) : mode === "P" ? Promise.resolve(bytes) : Promise.reject(new Error("The stage link is not a Stage Designer export."));
    return go.then(function(out){ return parseJSON(utf8Decode(out)); });
  }

  function decodeHash(hash){
    var p = payloadFromHash(hash);
    if(!p) return Promise.reject(new Error("That link is not a stage definition."));
    return decodePayload(p);
  }

  function encodeHash(def){
    var json = JSON.stringify(parseObject(def));
    var bytes = utf8Encode(json);
    return deflateRaw(bytes).then(function(c){ return "#stagedef=Z" + b64u(c); }).catch(function(){
      return "#stagedef=P" + b64u(bytes);
    });
  }

  function firearmsText(list){ return (list || []).join(", "); }
  function yn(v, yes, no){ return v == null ? "" : (v ? yes : no); }

  function briefingHTML(def, esc){
    esc = esc || function(s){ return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){ return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
    if(!def) return "";
    var st = def.stage || {}, sum = def.summary || {}, tg = sum.targets || {};
    var chips = [];
    if(st.firearms && st.firearms.length) chips.push(esc(firearmsText(st.firearms)));
    if(st.parTime != null) chips.push("Par " + esc(st.parTime) + " s");
    if(st.limited != null) chips.push(st.limited ? "Limited" : "Unlimited");
    if(st.cover != null) chips.push(st.cover ? "Cover" : "No cover");
    var h = '<div class="brief" id="stageBrief">';
    h += "<h2>" + esc(st.title) + "</h2>";
    if(st.subtitle) h += '<div class="small muted">' + esc(st.subtitle) + "</div>";
    if(chips.length) h += '<div class="small" style="margin-top:6px">' + chips.map(function(c){ return '<span class="chip">' + c + "</span>"; }).join(" ") + "</div>";
    h += '<div class="small" style="margin-top:8px"><b>' + esc(tg.paper || 0) + "</b> paper · <b>" + esc(tg.steel || 0) + "</b> steel · <b>" + esc(tg.noshoot || 0) + "</b> no-shoot";
    if(sum.rounds != null) h += " · <b>" + esc(sum.rounds) + "</b> rounds";
    h += "</div>";
    if(sum.roundsNote) h += '<p class="tiny muted">' + esc(sum.roundsNote) + "</p>";
    if(def.rules && def.rules.length) h += '<ul class="plain small" style="margin-top:6px">' + def.rules.map(function(r){ return "<li>" + esc(r) + "</li>"; }).join("") + "</ul>";
    if(def.thumb) h += '<div class="briefdiag" id="stageThumb">' + def.thumb + "</div>";
    h += '<p class="tiny muted">Imported stage briefing only. Scoring still uses the verified qualifier course on this phone.</p></div>';
    return h;
  }

  var api = {
    KIND: KIND, VER: VER,
    parseJSON: parseJSON, parseObject: parseObject, sanitizeSvg: sanitizeSvg,
    decodeHash: decodeHash, encodeHash: encodeHash, payloadFromHash: payloadFromHash,
    briefingHTML: briefingHTML, stripPiiDeep: stripPiiDeep, looksPii: looksPii, scrubText: scrubText
  };
  root.SQStageDef = api;
  if(typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
