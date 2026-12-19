/* Realistic FAM TPC sample used by the PDF test and the preview artifacts.
   Saturday 19 December 2026, Somerset West Pistol Club. No e-mail, ID or cell numbers. */
"use strict";

function allWithin(keys, times){
  var par = {};
  keys.forEach(function(k, i){ par[k] = { flag: "within" }; if(times && times[i] != null) par[k].time = times[i]; });
  return par;
}

function sampleMatch(){
  var keys = ["s1", "s2", "s3", "s4", "s5", "s6", "s7"];
  var shooters = [
    { id: "sh1", first: "Amina", last: "Daniels", div: "SSP", pf: "minor", cat: "Lady", cls: "", squad: "Squad 1" },
    { id: "sh2", first: "Pieter", last: "Botha", div: "ESP", pf: "major", cat: "Open", cls: "A", squad: "Squad 1" },
    { id: "sh3", first: "Johan", last: "van Wyk", div: "SSP", pf: "minor", cat: "Senior", cls: "", squad: "Squad 1" },
    { id: "sh4", first: "Lerato", last: "Mokoena", div: "SCP", pf: "minor", cat: "Open", cls: "", squad: "Squad 1" },
    { id: "sh5", first: "Chris", last: "Naidoo", div: "ESP", pf: "minor", cat: "Open", cls: "B", squad: "Squad 2" },
    { id: "sh6", first: "Hannah", last: "Kruger", div: "SSP", pf: "minor", cat: "Lady", cls: "", squad: "Squad 2" },
    { id: "sh7", first: "Sipho", last: "Dlamini", div: "JMB", pf: "major", cat: "Open", cls: "", squad: "Squad 2" },
    { id: "sh8", first: "Megan", last: "Fourie", div: "ECP", pf: "minor", cat: "Junior", cls: "", squad: "Squad 2" },
    { id: "sh9", first: "Willem", last: "Steyn", div: "SSP", pf: "minor", cat: "Super Senior", cls: "", squad: "Squad 2" }
  ];
  var scores = {
    /* PASS, times recorded, 141 pts */
    sh1: { saved: "2026-12-19T10:12:00.000Z", par: allWithin(keys, [3.1, 2.4, 2.8, 6.1, 3.0, 6.6, 7.4]), hits: { inner: 27, outer: 3, miss: 0 } },
    /* PASS at the 135-point line */
    sh2: { saved: "2026-12-19T10:18:00.000Z", par: allWithin(keys), hits: { inner: 27, outer: 0, miss: 3 } },
    /* FAIL over par on Stage 3, otherwise enough points */
    sh3: { saved: "2026-12-19T10:25:00.000Z", par: Object.assign(allWithin(keys, [3.0, 2.5, 3.42, 6.2, 3.1, 6.7, 7.6]), { s3: { flag: "over", time: 3.42 } }), hits: { inner: 28, outer: 2, miss: 0 } },
    /* FAIL points short, all within par */
    sh4: { saved: "2026-12-19T10:31:00.000Z", par: allWithin(keys), hits: { inner: 18, outer: 10, miss: 2 } },
    /* FAIL both over par and points short */
    sh5: { saved: "2026-12-19T10:40:00.000Z", par: Object.assign(allWithin(keys), { s6: { flag: "over", time: 7.85 } }), hits: { inner: 16, outer: 12, miss: 2 } },
    /* Corrected: Stage 4 time/flag fixed, now PASS */
    sh6: { saved: "2026-12-19T10:22:00.000Z", corrected: "2026-12-19T11:05:00.000Z",
      history: [{ at: "2026-12-19T11:05:00.000Z", changes: [{ what: "Stage 4 (Speed Reload) par", from: "over par", to: "within par" }, { what: "Stage 4 (Speed Reload) time", from: "6.9 s", to: "6.2 s" }], result: "FAIL → PASS" }],
      par: allWithin(keys, [3.2, 2.6, 2.9, 6.2, 3.2, 6.8, 7.7]), hits: { inner: 26, outer: 4, miss: 0 } },
    /* DNF: Stage 6 and 7 not recorded, no tally */
    sh7: { par: { s1: { flag: "within", time: 3.15 }, s2: { flag: "within" }, s3: { flag: "within" }, s4: { flag: "within" }, s5: { flag: "over", time: 3.6 } }, hits: null },
    /* PASS with a tally warning (29 of 30 rounds, still 136 pts) */
    sh8: { saved: "2026-12-19T11:10:00.000Z", par: allWithin(keys), hits: { inner: 26, outer: 3, miss: 0 } },
    /* DNF: no score at all */
    sh9: { par: {}, hits: null }
  };
  return {
    match: { name: "FAM TPC Qualifier", date: "2026-12-19", venue: "Somerset West Pistol Club", qualId: "fam-tpc" },
    shooters: shooters,
    scores: scores
  };
}

module.exports = { sampleMatch: sampleMatch, allWithin: allWithin };
