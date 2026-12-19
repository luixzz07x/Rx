#!/usr/bin/env node
/* ================================================================
   test-puente-app.js — el flujo COMPLETO del puente, sin internet
   ================================================================
   Simula exactamente lo que hará la app Rx Pro:

     1. GET  /v1/ultra/find?q=…          (servidor: index/direct/serp/puente)
     2. [modo puente] la "app" abre la búsqueda del plan con SU IP
        (aquí: el mock-eco local hace de web del ecosistema)
     3. POST /v1/ultra/parse-search      (la app le pasa el HTML)
     4. GET  /v1/ultra/find otra vez     → modo INDEX: el servidor ya sabe
     5. harvest.js contra el mock        → pre-siembra el índice en lote

   Uso: node test-puente-app.js    (arranca todo solo y limpia al salir)
   ================================================================ */
"use strict";
const { spawn, execSync } = require("child_process");
const http = require("http");
const fs = require("fs");
const path = require("path");

const HERE = __dirname;
const PORT = 8792, MOCK = 8951;
const TMP = "/tmp/rx-puente-test";
let pass = 0, fail = 0;
function chk(label, ok, extra) {
  console.log("  " + (ok ? "✓" : "✗") + " " + label + (extra ? " · " + extra : ""));
  ok ? pass++ : fail++;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

function get(port, p, ms) {
  return new Promise(res => {
    const req = http.get({ host: "127.0.0.1", port, path: p, timeout: ms || 8000 }, r => {
      let b = "";
      r.on("data", c => b += c);
      r.on("end", () => { try { res({ status: r.statusCode, json: JSON.parse(b), body: b }); } catch (e) { res({ status: r.statusCode, json: null, body: b }); } });
    });
    req.on("error", () => res({ status: 0, json: null, body: "" }));
    req.on("timeout", () => { req.destroy(); res({ status: 0, json: null, body: "" }); });
  });
}
function post(port, p, obj, ms) {
  return new Promise(res => {
    const data = JSON.stringify(obj);
    const req = http.request({ host: "127.0.0.1", port, path: p, method: "POST",
      headers: { "content-type": "application/json", "content-length": Buffer.byteLength(data) }, timeout: ms || 8000 }, r => {
      let b = "";
      r.on("data", c => b += c);
      r.on("end", () => { try { res({ status: r.statusCode, json: JSON.parse(b) }); } catch (e) { res({ status: r.statusCode, json: null }); } });
    });
    req.on("error", () => res({ status: 0, json: null }));
    req.on("timeout", () => { req.destroy(); res({ status: 0, json: null }); });
    req.end(data);
  });
}

(async () => {
  console.log("── test-puente-app · flujo completo app ⇄ servidor ⇄ web (mock) ──\n");
  /* entorno limpio: el índice de la prueba es el del zip (limpio) */
  execSync("rm -rf " + TMP + " && mkdir -p " + TMP);
  fs.copyFileSync(path.join(HERE, "ultra-index.json"), path.join(TMP, "ultra-index.json"));

  const mock = spawn(process.execPath, [path.join(HERE, "mock-eco.js"), String(MOCK)], { stdio: "inherit" });
  await sleep(400);
  const srv = spawn(process.execPath, [path.join(HERE, "server.js")], { cwd: TMP, stdio: "ignore",
    env: Object.assign({}, process.env, { PORT: String(PORT) }) });
  /* anti-zombis: mata todo aunque el test reviente */
  const killers = [];
  const hardKill = p => { try { p.kill("SIGKILL"); } catch (e) { } };
  process.on("exit", () => { hardKill(srv); hardKill(mock); killers.forEach(hardKill); });
  await sleep(1200);

  try {
    let r = await get(PORT, "/v1/health");
    chk("servidor arriba (v" + (r.json && r.json.v) + ")", r.status === 200 && r.json && r.json.v === "6.2.3");

    /* ── A. el ejemplo de Sofi: rent a girlfriend (ya está en el índice del zip) ── */
    r = await get(PORT, "/v1/ultra/find?q=" + encodeURIComponent("rent a girlfriend") + "&ep=1");
    chk("su ejemplo «rent a girlfriend» → modo index", r.json && r.json.mode === "index");
    chk("URL EXACTA con el ID real y episodio /1",
      r.json && r.json.items && r.json.items[0] && r.json.items[0].url === "https://latino.solo-latino.com/es/detail/drama/FHlVhWt6O4KFZJnoMQejq-Rent-a-Girlfriend/1",
      r.json.items && r.json.items[0] && r.json.items[0].url);
    chk("…y las 9 webs traen la misma ficha", r.json && r.json.items[0] && r.json.items[0].urls && Object.keys(r.json.items[0].urls).length === 9);

    /* ── B. título NUEVO (solo lo conoce el mock → determinista):
       find → puente → la app abre la búsqueda → POST → index ── */
    const Q2 = "xyzwq prueba puente";
    r = await get(PORT, "/v1/ultra/find?q=" + encodeURIComponent(Q2) + "&ep=2", 30000);
    chk("desconocido «" + Q2 + "» → modo puente con plan", r.json && r.json.mode === "puente" && r.json.plan && r.json.plan.searchUrls.length === 9,
      "modo: " + (r.json && r.json.mode));
    const planUrl = r.json.plan.searchUrls[0];
    chk("plan apunta a la web bandera (SoloLatino)", /latino\.solo-latino\.com/.test(planUrl.url), planUrl.url);

    /* la "app": su WebView oculta abre la búsqueda (aquí: el mock) y saca el HTML */
    const appHtml = await new Promise(res => {
      http.get({ host: "127.0.0.1", port: MOCK, path: "/es/search?q=" + encodeURIComponent(Q2), timeout: 6000 }, r2 => {
        let b = "";
        r2.on("data", c => b += c); r2.on("end", () => res(b));
      }).on("error", () => res(""));
    });
    chk("la app extrajo el HTML de búsqueda del mock", appHtml.includes("/es/detail/"), appHtml.length + " bytes");

    const p = await post(PORT, "/v1/ultra/parse-search", { q: Q2, host: "127.0.0.1:" + MOCK, html: appHtml, ep: 2 });
    chk("POST parse-search → ok", p.json && p.json.ok === true, "total: " + (p.json && p.json.total));
    chk("items[0].url = ficha EXACTA con /2", p.json && p.json.items && p.json.items[0] &&
      p.json.items[0].url === "https://latino.solo-latino.com/es/detail/drama/PuenteTst7777777777-Prueba-Puente/2", p.json && p.json.items && p.json.items[0].url);

    r = await get(PORT, "/v1/ultra/find?q=" + encodeURIComponent(Q2) + "&ep=5", 30000);
    chk("2ª búsqueda → modo INDEX (el servidor ya sabe)", r.json && r.json.mode === "index");
    chk("URL regenerada para el episodio /5", r.json && r.json.items && r.json.items[0] &&
      r.json.items[0].url === "https://latino.solo-latino.com/es/detail/drama/PuenteTst7777777777-Prueba-Puente/5", r.json && r.json.items[0].url);

    /* ── C. HTML de bloqueo de Cloudflare: error claro, no silencio ── */
    const cf = "<html><head><title>Just a moment...</title></head><body>Attention Required! | cf-browser-verification</body></html>";
    const p2 = await post(PORT, "/v1/ultra/parse-search", { q: "x", host: "127.0.0.1:" + MOCK, html: cf, ep: 1 });
    chk("HTML de bloqueo detectado con mensaje claro", p2.json && p2.json.ok === false && /Cloudflare/.test(p2.json.error || ""), (p2.json && p2.json.error || "").slice(0, 50));

    /* ── D. harvest.js: pre-siembra en lote contra el mock ── */
    const lista = path.join(TMP, "lista-test.json");
    fs.writeFileSync(lista, JSON.stringify({ queries: ["one piece", "demon slayer", "frieren", "kaiju no 8", "zzz inexistente"] }));
    const out = await new Promise(res => {
      const h = spawn(process.execPath, [path.join(HERE, "harvest.js"),
        "--flagship", "http://127.0.0.1:" + MOCK, "--sites", "1", "--delay", "250",
        "--file", lista, "--out", path.join(TMP, "ultra-index.json")], { stdio: "pipe" });
      let b = "";
      h.stdout.on("data", c => b += c); h.stderr.on("data", c => b += c);
      h.on("close", () => res(b));
    });
    console.log("\n" + out.trim().split("\n").map(l => "    │ " + l).join("\n"));
    const idx = JSON.parse(fs.readFileSync(path.join(TMP, "ultra-index.json")));
    const keys = idx.entries.map(e => e.key);
    chk("harvest grabó «demon slayer» con su ID del mock", keys.includes("demon slayer kimetsu no yaiba"));
    chk("harvest grabó «sousou no frieren»", keys.includes("sousou no frieren"));
    chk("harvest grabó «kaiju no 8»", keys.includes("kaiju no 8"));
    chk("harvest NO sobrescribió el «one piece» ya existente", idx.entries.some(e => e.key === "one piece" && e.id.startsWith("MdpUkP2oMneAfFppRBkY4")), "preserva lo aprendido");
    chk("harvest NO grabó el título inexistente", !keys.some(k => k.includes("zzz")));

    /* el índice sembrado alimenta al servidor al REARRANCAR (bridge.js
       cachea el índice en memoria por proceso: el archivo se lee al inicio) */
    hardKill(srv);                                   // SIGKILL: sin zombis
    await new Promise(r => (srv.on("exit", r), setTimeout(r, 800)));
    const srv2 = spawn(process.execPath, [path.join(HERE, "server.js")], { cwd: TMP, stdio: "ignore",
      env: Object.assign({}, process.env, { PORT: String(PORT) }) });
    killers.push(srv2);
    await sleep(1200);
    try {
      r = await get(PORT, "/v1/health");
      chk("servidor rearrancado con el índice sembrado", r.json && r.json.ok === true);
      r = await get(PORT, "/v1/ultra/find?q=" + encodeURIComponent("kaiju no 8") + "&ep=1", 30000);
      chk("tras harvest+reinicio, «kaiju no 8» responde modo index", r.json && r.json.mode === "index", r.json && r.json.items[0].url);
      chk("…con la URL EXACTA del ID cosechado", r.json && r.json.items[0] &&
        r.json.items[0].url === "https://latino.solo-latino.com/es/detail/drama/KaijuNo84444444444-Kaiju-No-8/1");
    } finally {
      hardKill(srv2);
      await new Promise(r => (srv2.on("exit", r), setTimeout(r, 400)));
    }
  } finally {
    srv.kill(); mock.kill();
    try { execSync("rm -rf " + TMP); } catch (e) { }
  }
  console.log("\nPUENTE-APP: " + pass + " ✓ · " + fail + " ✗");
  process.exit(fail ? 1 : 0);
})();
