/* Diagnóstico WiFi — lógica del sitio (sin APIs de paga, sin secretos) */
(() => {
  "use strict";

  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

  const CF_DOWN = "https://speed.cloudflare.com/__down?bytes=";
  const CF_UP = "https://speed.cloudflare.com/__up";
  const CF_TRACE = "https://speed.cloudflare.com/cdn-cgi/trace";
  const IPWHO = "https://ipwho.is/";
  const IPV4 = "https://api.ipify.org?format=json";
  const IPV6 = "https://ipv6.icanhazip.com/";

  const STORE_PLAN = "dw-plan-mbps";
  const STORE_HIST = "dw-history";
  const STORE_PLACES = "dw-places";
  const MAX_HIST = 60;

  const DNS_PROVIDERS = [
    {
      id: "cloudflare",
      name: "Cloudflare",
      host: "1.1.1.1",
      android: "one.one.one.one",
      kind: "wire",
      url: (host) => `https://cloudflare-dns.com/dns-query?dns=${dnsB64(host)}`
    },
    {
      id: "google",
      name: "Google",
      host: "8.8.8.8",
      android: "dns.google",
      kind: "json",
      url: (host) => `https://dns.google/resolve?name=${host}&type=A`
    },
    {
      id: "quad9",
      name: "Quad9",
      host: "9.9.9.9",
      android: "dns.quad9.net",
      kind: "wire",
      url: (host) => `https://dns.quad9.net/dns-query?dns=${dnsB64(host)}`
    },
    {
      id: "adguard",
      name: "AdGuard",
      host: "94.140.14.14",
      android: "dns.adguard-dns.com",
      kind: "opaque",
      url: (host) => `https://dns.adguard-dns.com/resolve?name=${host}&type=A`
    }
  ];

  const SERVICES = [
    { id: "google", name: "Google", url: "https://www.google.com/generate_204" },
    { id: "youtube", name: "YouTube", url: "https://www.youtube.com/generate_204" },
    { id: "whatsapp", name: "WhatsApp", url: "https://www.whatsapp.com/" },
    { id: "meta", name: "Facebook / Meta", url: "https://www.facebook.com/favicon.ico" },
    { id: "freefire", name: "Free Fire (Garena)", url: "https://cdngarenanow-a.akamaihd.net/" },
    { id: "netflix", name: "Netflix / fast.com", url: "https://www.netflix.com/favicon.ico" }
  ];

  const TZ = "America/Mexico_City";

  const state = {
    view: "home",
    running: false,
    last: null,
    progress: null,
    abort: null
  };

  /* ---------- helpers ---------- */
  function pad(n) { return String(n).padStart(2, "0"); }

  function formatWhen(ts) {
    const d = new Date(ts);
    const fmt = new Intl.DateTimeFormat("es-MX", {
      timeZone: TZ,
      day: "numeric", month: "short", year: "numeric",
      hour: "numeric", minute: "2-digit", hour12: true
    });
    return `${fmt.format(d)} (hora Ciudad de México)`;
  }

  function num(n, digits = 0) {
    if (n == null || Number.isNaN(n)) return "—";
    return Number(n).toLocaleString("es-MX", { maximumFractionDigits: digits, minimumFractionDigits: digits });
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function median(arr) {
    const a = arr.filter((x) => x != null && !Number.isNaN(x)).sort((x, y) => x - y);
    if (!a.length) return null;
    const mid = Math.floor(a.length / 2);
    return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
  }

  function mean(arr) {
    const a = arr.filter((x) => x != null && !Number.isNaN(x));
    if (!a.length) return null;
    return a.reduce((s, x) => s + x, 0) / a.length;
  }

  function jitterOf(samples) {
    const raw = samples.filter((x) => x != null);
    if (raw.length < 2) return 0;
    const med = median(raw);
    const cap = Math.max(med * 2.5, med + 60);
    const kept = raw.filter((x) => x <= cap);
    const a = kept.length >= 3 ? kept : raw;
    const m = mean(a);
    return mean(a.map((x) => Math.abs(x - m)));
  }

  function loadPlan() {
    const v = localStorage.getItem(STORE_PLAN);
    return v ? Number(v) : "";
  }
  function savePlan(v) {
    if (v) localStorage.setItem(STORE_PLAN, String(v));
    else localStorage.removeItem(STORE_PLAN);
  }
  function loadHist() {
    try { return JSON.parse(localStorage.getItem(STORE_HIST) || "[]"); }
    catch { return []; }
  }
  function saveHist(list) {
    localStorage.setItem(STORE_HIST, JSON.stringify(list.slice(0, MAX_HIST)));
  }
  function loadPlaces() {
    try { return JSON.parse(localStorage.getItem(STORE_PLACES) || "[]"); }
    catch { return []; }
  }
  function savePlaces(list) {
    localStorage.setItem(STORE_PLACES, JSON.stringify(list.slice(0, 80)));
  }

  function dnsB64(name) {
    const labels = name.replace(/\.$/, "").split(".").filter(Boolean);
    const len = 12 + labels.reduce((s, l) => s + l.length + 1, 0) + 5;
    const buf = new Uint8Array(len);
    const view = new DataView(buf.buffer);
    view.setUint16(0, Math.floor(Math.random() * 65535));
    view.setUint16(2, 0x0100);
    view.setUint16(4, 1);
    let o = 12;
    for (const lab of labels) {
      buf[o++] = lab.length;
      for (let i = 0; i < lab.length; i++) buf[o++] = lab.charCodeAt(i);
    }
    buf[o++] = 0;
    view.setUint16(o, 1); o += 2;
    view.setUint16(o, 1);
    let bin = "";
    for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  function timeoutSignal(ms, parent) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), ms);
    if (parent) {
      parent.addEventListener("abort", () => { clearTimeout(t); ac.abort(); });
    }
    const cleanup = () => clearTimeout(t);
    return { signal: ac.signal, cleanup };
  }

  function connectionInfo() {
    const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!c) return { supported: false };
    return {
      supported: true,
      effectiveType: c.effectiveType || null,
      downlink: c.downlink ?? null,
      rtt: c.rtt ?? null,
      saveData: !!c.saveData,
      type: c.type || null
    };
  }

  /* ---------- tests ---------- */
  async function fetchTrace(signal) {
    const res = await fetch(CF_TRACE, { cache: "no-store", signal, credentials: "omit" });
    const text = await res.text();
    const out = {};
    for (const line of text.split("\n")) {
      const i = line.indexOf("=");
      if (i > 0) out[line.slice(0, i)] = line.slice(i + 1).trim();
    }
    return out;
  }

  async function fetchIpMeta(signal) {
    const info = { ip: null, ipType: null, city: null, region: null, country: null, isp: null, asn: null, colo: null };
    try {
      const trace = await fetchTrace(signal);
      info.ip = trace.ip || null;
      info.country = trace.loc || null;
      info.colo = trace.colo || null;
      if (info.ip && info.ip.includes(":")) info.ipType = "IPv6";
      else if (info.ip) info.ipType = "IPv4";
    } catch { /* fallback below */ }

    try {
      const res = await fetch(CF_DOWN + "1&r=" + Math.random(), { cache: "no-store", signal, credentials: "omit" });
      await res.arrayBuffer();
      info.ip = res.headers.get("cf-meta-ip") || info.ip;
      info.city = res.headers.get("cf-meta-city") || info.city;
      info.country = res.headers.get("cf-meta-country") || info.country;
      info.asn = res.headers.get("cf-meta-asn") || res.headers.get("asn") || info.asn;
      info.colo = res.headers.get("cf-meta-colo") || res.headers.get("colo") || info.colo;
      if (info.ip && info.ip.includes(":")) info.ipType = "IPv6";
      else if (info.ip) info.ipType = "IPv4";
    } catch { /* keep trace */ }

    const applyWho = (j) => {
      if (!j || j.success === false) return;
      info.ip = j.ip || info.ip;
      info.city = j.city || info.city;
      info.region = j.region || j.region_name || info.region;
      info.country = j.country || info.country;
      info.isp = (j.connection && (j.connection.isp || j.connection.org)) || j.isp || j.org || j.organization_name || j.organization || info.isp;
      if (j.connection && j.connection.asn) info.asn = String(j.connection.asn);
      else if (j.asn) info.asn = String(j.asn);
      info.ipType = j.type || info.ipType;
    };
    try {
      const url = info.ip ? IPWHO + encodeURIComponent(info.ip) : IPWHO;
      const res = await fetch(url, { cache: "no-store", signal, credentials: "omit" });
      if (res.ok) applyWho(await res.json());
    } catch { /* optional */ }
    if (!info.isp || !info.city) {
      try {
        const res = await fetch("https://get.geojs.io/v1/ip/geo.json", { cache: "no-store", signal, credentials: "omit" });
        if (res.ok) applyWho(await res.json());
      } catch { /* optional */ }
    }

    return info;
  }

  async function testIpVersions(signal) {
    const result = { v4: null, v6: null };
    const one = async (url, parse) => {
      const t = timeoutSignal(6000, signal);
      try {
        const res = await fetch(url, { cache: "no-store", signal: t.signal, credentials: "omit" });
        const text = await res.text();
        t.cleanup();
        return parse(text);
      } catch {
        t.cleanup();
        return null;
      }
    };
    const [v4, v6] = await Promise.all([
      one(IPV4, (t) => { try { return JSON.parse(t).ip; } catch { return t.trim() || null; } }),
      one(IPV6, (t) => t.trim() || null)
    ]);
    result.v4 = v4;
    result.v6 = v6;
    return result;
  }

  async function pingOnce(signal, timeout = 3000) {
    const t = timeoutSignal(timeout, signal);
    const t0 = performance.now();
    try {
      const res = await fetch(CF_DOWN + "0&r=" + Math.random(), {
        cache: "no-store", signal: t.signal, credentials: "omit"
      });
      await res.arrayBuffer();
      t.cleanup();
      return performance.now() - t0;
    } catch {
      t.cleanup();
      return null;
    }
  }

  async function measurePings(count, signal, onOne) {
    const samples = [];
    for (let i = 0; i < count; i++) {
      if (signal && signal.aborted) break;
      const ms = await pingOnce(signal);
      samples.push(ms);
      if (onOne) onOne(samples, i);
    }
    const usable = samples.length > 6 ? samples.slice(2) : samples;
    const good = usable.filter((x) => x != null);
    const lost = usable.filter((x) => x == null).length;
    return {
      samples,
      ping: median(good),
      jitter: jitterOf(good),
      lossCount: lost,
      lossN: usable.length,
      lossPct: usable.length ? (lost / usable.length) * 100 : null
    };
  }

  async function measureDownload({ durationMs, warmupMs, streams, signal, onProgress }) {
    const ac = new AbortController();
    const onAbort = () => ac.abort();
    if (signal) signal.addEventListener("abort", onAbort);
    const start = performance.now();
    let windowStart = null;
    let windowBytes = 0;
    let total = 0;

    const readOnce = async (bytes) => {
      const res = await fetch(CF_DOWN + bytes + "&r=" + Math.random(), {
        cache: "no-store", signal: ac.signal, credentials: "omit"
      });
      const reader = res.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const n = value.byteLength;
        total += n;
        const now = performance.now();
        if (now - start >= warmupMs) {
          if (windowStart == null) windowStart = now;
          windowBytes += n;
        }
        if (onProgress) onProgress(windowBytes, now - start);
      }
    };

    const worker = async () => {
      while (!ac.signal.aborted && performance.now() - start < warmupMs + durationMs) {
        try {
          await readOnce(25000000);
        } catch {
          if (ac.signal.aborted) return;
        }
      }
    };

    const runners = Array.from({ length: streams }, () => worker());
    const timer = new Promise((resolve) => setTimeout(resolve, warmupMs + durationMs));
    await timer;
    ac.abort();
    await Promise.allSettled(runners);
    if (signal) signal.removeEventListener("abort", onAbort);
    const elapsed = Math.max(1, performance.now() - (windowStart ?? start + warmupMs)) / 1000;
    const mbps = (windowBytes * 8) / elapsed / 1e6;
    return { mbps, bytes: windowBytes, secs: elapsed };
  }

  function makeUploadBlob(size) {
    const u = new Uint8Array(size);
    const chunk = 65536;
    const rnd = new Uint8Array(Math.min(chunk, size));
    crypto.getRandomValues(rnd);
    for (let i = 0; i < size; i += chunk) u.set(rnd.subarray(0, Math.min(chunk, size - i)), i);
    return new Blob([u], { type: "application/octet-stream" });
  }

  async function measureUpload({ durationMs, warmupMs, streams, signal, onProgress }) {
    const ac = new AbortController();
    const onAbort = () => ac.abort();
    if (signal) signal.addEventListener("abort", onAbort);
    const blob = makeUploadBlob(2 * 1024 * 1024);
    const start = performance.now();
    let windowStart = null;
    let windowBytes = 0;

    const uploadOne = () => new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", CF_UP + "?r=" + Math.random());
      xhr.timeout = 20000;
      let last = 0;
      xhr.upload.onprogress = (e) => {
        const n = e.loaded - last;
        last = e.loaded;
        const now = performance.now();
        if (now - start >= warmupMs) {
          if (windowStart == null) windowStart = now;
          windowBytes += Math.max(0, n);
        }
        if (onProgress) onProgress(windowBytes, now - start);
      };
      xhr.onload = () => resolve();
      xhr.onerror = () => reject(new Error("up"));
      xhr.ontimeout = () => reject(new Error("up-timeout"));
      xhr.onabort = () => reject(Object.assign(new Error("abort"), { name: "AbortError" }));
      const abortX = () => xhr.abort();
      ac.signal.addEventListener("abort", abortX);
      xhr.send(blob);
    });

    const worker = async () => {
      while (!ac.signal.aborted && performance.now() - start < warmupMs + durationMs) {
        try { await uploadOne(); }
        catch (e) { if (ac.signal.aborted || (e && e.name === "AbortError")) return; }
      }
    };

    const runners = Array.from({ length: streams }, () => worker());
    await new Promise((r) => setTimeout(r, warmupMs + durationMs));
    ac.abort();
    await Promise.allSettled(runners);
    if (signal) signal.removeEventListener("abort", onAbort);
    const elapsed = Math.max(1, performance.now() - (windowStart ?? start + warmupMs)) / 1000;
    const mbps = (windowBytes * 8) / elapsed / 1e6;
    return { mbps, bytes: windowBytes, secs: elapsed };
  }

  async function measureLoadedLatency(signal, onProgress) {
    const ac = new AbortController();
    const onAbort = () => ac.abort();
    if (signal) signal.addEventListener("abort", onAbort);
    let running = true;
    const loader = (async () => {
      while (running && !ac.signal.aborted) {
        try {
          const res = await fetch(CF_DOWN + "25000000&r=" + Math.random(), {
            cache: "no-store", signal: ac.signal, credentials: "omit"
          });
          const reader = res.body.getReader();
          while (running && !ac.signal.aborted) {
            const { done } = await reader.read();
            if (done) break;
          }
        } catch { if (ac.signal.aborted) return; }
      }
    });
    const loaders = [loader(), loader(), loader()];
    await new Promise((r) => setTimeout(r, 700));
    const pings = await measurePings(10, ac.signal, onProgress);
    running = false;
    ac.abort();
    await Promise.allSettled(loaders);
    if (signal) signal.removeEventListener("abort", onAbort);
    return pings;
  }

  function bufferbloatGrade(added) {
    if (added == null || Number.isNaN(added)) return { grade: "—", added: null };
    const a = Math.max(0, added);
    let grade = "F";
    if (a <= 20) grade = "A";
    else if (a <= 50) grade = "B";
    else if (a <= 150) grade = "C";
    else if (a <= 300) grade = "D";
    else grade = "F";
    return { grade, added: a };
  }

  async function measureDns(signal, onOne) {
    const names = ["www.cloudflare.com", "www.google.com", "www.youtube.com", "www.facebook.com"];
    const rows = [];
    for (const p of DNS_PROVIDERS) {
      const times = [];
      let ok = 0;
      let opaque = false;
      for (let i = 0; i < 4; i++) {
        if (signal && signal.aborted) break;
        const host = names[i % names.length] + "";
        // unique-ish to reduce cache on first label? keep real names, no-store
        const t = timeoutSignal(5000, signal);
        const t0 = performance.now();
        try {
          if (p.kind === "opaque") {
            await fetch(p.url(host), { cache: "no-store", mode: "no-cors", signal: t.signal, credentials: "omit" });
            t.cleanup();
            times.push(performance.now() - t0);
            opaque = true;
            ok++;
          } else {
            const res = await fetch(p.url(host), { cache: "no-store", signal: t.signal, credentials: "omit" });
            const buf = await res.arrayBuffer();
            t.cleanup();
            const ms = performance.now() - t0;
            if (res.ok && buf.byteLength > 0) { times.push(ms); ok++; }
          }
        } catch (e) {
          t.cleanup();
        }
      }
      const usable = times.length > 2 ? times.slice(1) : times;
      const row = {
        id: p.id, name: p.name, host: p.host, android: p.android,
        ms: median(usable), ok, opaque, samples: times
      };
      rows.push(row);
      if (onOne) onOne(rows);
    }
    const measured = rows.filter((r) => r.ms != null);
    const comparable = measured.filter((r) => !r.opaque);
    const pool = comparable.length >= 2 ? comparable : measured;
    const ranked = [...pool].sort((a, b) => a.ms - b.ms);
    const best = ranked[0] || null;
    const worst = ranked[ranked.length - 1] || null;
    const spread = best && worst ? worst.ms - best.ms : 0;
    return { rows, best, spread };
  }

  async function measureServices(signal, onOne) {
    const rows = [];
    for (const s of SERVICES) {
      const times = [];
      for (let i = 0; i < 4; i++) {
        if (signal && signal.aborted) break;
        const t = timeoutSignal(7000, signal);
        const t0 = performance.now();
        try {
          await fetch(`${s.url}${s.url.includes("?") ? "&" : "?"}r=${Math.random()}`, {
            cache: "no-store", mode: "no-cors", signal: t.signal, credentials: "omit"
          });
          t.cleanup();
          times.push(performance.now() - t0);
        } catch {
          t.cleanup();
        }
      }
      const usable = times.length > 2 ? times.slice(1) : times;
      rows.push({
        id: s.id, name: s.name,
        ms: median(usable),
        jitter: jitterOf(usable),
        ok: times.length,
        samples: times
      });
      if (onOne) onOne(rows);
    }
    return rows;
  }

  /* ---------- diagnosis: actions from measurements only ---------- */
  function placesInsight(places) {
    if (!places || places.length < 2) return null;
    const withDown = places.filter((p) => p.down != null);
    if (withDown.length < 2) return null;
    const best = withDown.reduce((a, b) => (b.down > a.down ? b : a));
    const worst = withDown.reduce((a, b) => (b.down < a.down ? b : a));
    if (!best.down || best === worst) return null;
    const drop = (1 - worst.down / best.down) * 100;
    if (drop < 30) return null;
    const wName = worst.name || "ese lugar";
    const bName = best.name || "el mejor lugar";
    if (drop >= 70) {
      return `En “${wName}” la velocidad baja ${Math.round(drop)}% contra “${bName}”. Mueve el módem más al centro de la casa o pon un repetidor cerca de ${wName}.`;
    }
    return `En “${wName}” te llega ${Math.round(drop)}% más lento que en “${bName}”. Acerca el módem hacia ${wName} o pon un repetidor si no se puede mover.`;
  }

  function buildActions(r) {
    const actions = [];
    const add = (p, text) => { if (text) actions.push({ p, text }); };

    if (r.online === false) {
      add(200, "No hay conexión ahorita. Conéctate al WiFi de tu casa y vuelve a probar.");
      return actions.sort((a, b) => b.p - a.p).slice(0, 4).map((a) => a.text);
    }
    if (r.conn && r.conn.type === "cellular") {
      add(120, "Conéctate al WiFi de tu casa y vuelve a correr la prueba. Esta medición salió por datos móviles, no por tu red de casa.");
    }

    const lost = r.lossCount != null ? r.lossCount : (r.lossPct != null && r.lossN ? Math.round(r.lossPct / 100 * r.lossN) : 0);
    if (r.lossPct != null && r.lossPct >= 8 && lost >= 3) {
      add(100, `Reinicia el módem: apágalo 30 segundos y enciéndelo. Se están perdiendo muchos paquetes (${num(r.lossPct, 0)}%). Si cerca del módem sigue igual, habla con tu compañía.`);
    } else if (r.lossPct != null && r.lossPct >= 4 && lost >= 2) {
      add(90, `Reinicia el módem (apágalo 30 segundos). Se pierden paquetes (${num(r.lossPct, 1)}%) y eso traba llamadas y juegos. Si sigue, prueba pegado al módem.`);
    }

    const added = r.loadedPing != null && r.ping != null ? r.loadedPing - r.ping : r.bbAdded;
    if (added != null && added >= 300) {
      add(85, `En el módem activa QoS o “control de ancho de banda”. Cuando alguien descarga, el ping se dispara +${Math.round(added)} ms y se traban juegos y llamadas.`);
    } else if (added != null && added >= 150) {
      add(80, `Activa QoS en el módem o pausa descargas y Netflix cuando juegues o hagas videollamada. Al usar la red, el ping sube +${Math.round(added)} ms.`);
    } else if (added != null && added >= 50) {
      add(60, `Si juegas o haces llamadas, activa QoS en el módem. Cuando hay descarga, el ping sube +${Math.round(added)} ms.`);
    }

    if (r.plan && r.down != null) {
      const pct = (r.down / r.plan) * 100;
      if (pct < 50) {
        add(75, `Tu descarga llegó a ${num(r.down, 1)} megas de ${num(r.plan, 0)} que pagas. Reinicia el módem y prueba pegado a él. Si ahí sigue a la mitad o menos, reclama a tu compañía: no te están entregando el plan.`);
      } else if (pct < 70) {
        add(65, `Te llegan ${num(r.down, 1)} megas de ${num(r.plan, 0)} del plan. Prueba pegado al módem. Si ahí sí sube, el WiFi se pierde en el camino: mueve el módem al centro de la casa o pon un repetidor.`);
      }
    } else if (r.down != null && r.down < 8) {
      add(70, `La descarga está muy baja (${num(r.down, 1)} Mbps). Acércate al módem y vuelve a probar. Si ahí también está así, reinicia el módem o revisa con tu compañía.`);
    }

    if (r.ping != null && r.ping >= 150) {
      add(72, `Tu ping está muy alto (${Math.round(r.ping)} ms) aunque no haya carga. Reinicia el módem y, si tu red lo permite, conéctate a la de 5 GHz (el nombre que no dice “2.4” o “_2G”).`);
    } else if (r.ping != null && r.ping >= 80) {
      add(55, `El ping está alto (${Math.round(r.ping)} ms). Acércate al módem o usa la red de 5 GHz si la tienes. Si estás pegado al módem y sigue igual, pregúntale a tu compañía.`);
    }

    if (r.jitter != null && r.jitter >= 55) {
      add(68, `El ping brinca mucho (jitter ${Math.round(r.jitter)} ms). Cierra descargas y videos en otros aparatos. Si el módem tiene QoS, actívalo.`);
    } else if (r.jitter != null && r.jitter >= 35) {
      add(50, `El ping no está estable (jitter ${Math.round(r.jitter)} ms). Eso se siente en Free Fire y en llamadas. Quita aparatos que estén bajando o viendo video y vuelve a medir.`);
    }

    if (r.up != null && r.up < 1) {
      add(66, `La subida está muy baja (${num(r.up, 1)} Mbps). Las videollamadas se van a ver mal o se van a trabar. Reinicia el módem y prueba cerca de él.`);
    }

    if (r.dns && r.dns.best && r.dns.spread >= 20 && r.dns.best.ms != null) {
      const rec = r.dns.best;
      add(40, `Cambia el DNS privado del teléfono a ${rec.android} (Ajustes > Red e internet > DNS privado, o busca “DNS privado”). ${rec.name} respondió en ${Math.round(rec.ms)} ms, más rápido que los otros.`);
    }

    const insight = r.placesInsight || placesInsight(loadPlaces());
    if (insight) add(58, insight);

    if (r.services && r.services.length) {
      const ok = r.services.filter((s) => s.ms != null);
      if (ok.length >= 3) {
        const med = median(ok.map((s) => s.ms));
        const bad = ok.filter((s) => med != null && s.ms > med * 2.5 && s.ms - med >= 150);
        if (bad[0]) {
          add(35, `${bad[0].name} te responde lento (${Math.round(bad[0].ms)} ms) comparado con el resto. Si solo te falla eso, no es toda tu red: espera un poco y reintenta.`);
        }
      }
    }

    actions.sort((a, b) => b.p - a.p);
    const seen = new Set();
    const out = [];
    for (const a of actions) {
      const key = a.text.slice(0, 28);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(a.text);
      if (out.length === 4) break;
    }
    return out;
  }

  function severityOf(actions, r) {
    if (!actions.length) return "ok";
    if ((r.lossPct != null && r.lossPct >= 5) || (r.down != null && r.plan && r.down / r.plan < 0.5) || (r.bbAdded != null && r.bbAdded >= 300)) return "bad";
    return "alert";
  }

  /* ---------- UI ---------- */
  function setOnlinePill() {
    const el = $("#online-pill");
    if (!el) return;
    if (navigator.onLine) {
      el.textContent = "En línea";
      el.className = "pill on";
    } else {
      el.textContent = "Sin red";
      el.className = "pill off";
    }
  }

  function navTo(view, extra) {
    if (state.running && view !== "test") {
      /* allow leaving during test? abort */
    }
    state.view = view;
    $$(".tabbar button").forEach((b) => b.classList.toggle("active", b.dataset.nav === (view === "test" || view === "results" ? "home" : view)));
    render(extra);
    window.scrollTo(0, 0);
  }

  function render() {
    const root = $("#view");
    if (!root) return;
    const v = state.view;
    if (v === "home") root.innerHTML = viewHome();
    else if (v === "test") root.innerHTML = viewTest();
    else if (v === "results") root.innerHTML = viewResults(state.last);
    else if (v === "lugares") root.innerHTML = viewLugares();
    else if (v === "historial") root.innerHTML = viewHistorial();
    else if (v === "modem") root.innerHTML = viewModem();
    bindView();
  }

  function viewHome() {
    const plan = loadPlan();
    const last = state.last || loadHist()[0];
    return `
      <section class="hero">
        <h2>Vamos a ver qué le puedes mover a tu internet</h2>
        <p>Corre la prueba en el WiFi de tu casa. Al terminar te digo, en pocas frases, qué hacer.</p>
      </section>
      <div class="card">
        <div class="field">
          <label for="plan">¿De cuántos megas es tu plan? (opcional, pero ayuda)</label>
          <input id="plan" type="number" inputmode="numeric" min="1" max="5000" step="1" placeholder="Ej. 50, 80, 200" value="${plan || ""}">
        </div>
        <button class="btn" id="btn-start" type="button">Probar mi internet</button>
        <div class="row-btns">
          <button class="btn secondary" data-go="lugares" type="button">Probar por lugares</button>
          <button class="btn secondary" data-go="historial" type="button">Ver historial</button>
        </div>
      </div>
      <p class="note">Esta página <strong>no puede</strong> leer la señal en dBm, el canal, ni las redes de tus vecinos. Eso, en muchos teléfonos, sale en Ajustes &gt; WiFi &gt; toca tu red. Aquí medimos de verdad lo que sí puede ver el navegador: velocidad, ping, DNS y cómo te va en cada habitación.</p>
      <p class="tiny">Usa unos 40–80 MB de tu internet. Hazlo en el WiFi de casa, no en datos. Para tenerla a la mano: menú del navegador &gt; <strong>Agregar a pantalla de inicio</strong> (es un atajo, no una app de la Play Store).</p>
      ${last ? `<p class="tiny" style="margin-top:10px">Última prueba: ${escapeHtml(formatWhen(last.ts))}</p>` : ""}
    `;
  }

  function viewTest() {
    const p = state.progress || { step: "prep", label: "Preparando…", live: "" };
    const steps = [
      ["info", "Viendo tu conexión"],
      ["ping", "Midiendo ping"],
      ["down", "Midiendo descarga"],
      ["up", "Midiendo subida"],
      ["loaded", "Midiendo ping con la red ocupada"],
      ["dns", "Probando DNS"],
      ["svc", "Probando Google, YouTube, WhatsApp…"]
    ];
    const idx = steps.findIndex((s) => s[0] === p.step);
    return `
      <section class="hero">
        <h2>Probando tu internet…</h2>
        <p>No salgas de esta pestaña. Tarda menos de un minuto.</p>
      </section>
      <div class="card">
        <div class="live" id="live-num">${escapeHtml(p.live || "…")}</div>
        <p class="muted" id="live-label">${escapeHtml(p.label || "")}</p>
        <div class="progress">
          ${steps.map(([id, label], i) => {
            const cls = i < idx ? "done" : i === idx ? "now" : "";
            return `<div class="step ${cls}"><i class="dot"></i><span>${label}</span></div>`;
          }).join("")}
        </div>
        <button class="btn secondary" id="btn-cancel" type="button">Cancelar</button>
      </div>
    `;
  }

  function metric(k, v, s) {
    return `<div class="metric"><div class="k">${k}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ""}</div>`;
  }

  function viewResults(r) {
    if (!r) {
      return `<section class="hero"><h2>Aún no hay una prueba</h2><p>Dale a probar mi internet para ver qué te conviene hacer.</p></section>
        <button class="btn" id="btn-start" type="button">Probar mi internet</button>`;
    }
    const actions = r.actions || buildActions(r);
    const sev = severityOf(actions, r);
    const title = actions.length ? "Qué te conviene hacer" : "Tu internet está bien";
    const body = actions.length
      ? `<ol>${actions.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ol>`
      : `<p class="fine">En esta prueba no hace falta moverle nada ahorita.</p>`;
    const planLine = r.plan && r.down != null
      ? (r.down >= r.plan
          ? `Por encima de tu plan de ${num(r.plan, 0)} megas`
          : `${num((r.down / r.plan) * 100, 0)}% de tu plan de ${num(r.plan, 0)} megas`)
      : (r.plan ? `Plan declarado: ${num(r.plan, 0)} megas` : "No indicaste tu plan");
    const bb = r.bbGrade || "—";
    const added = r.bbAdded != null ? `+${Math.round(r.bbAdded)} ms al descargar` : "";
    const loc = [r.meta && r.meta.city, r.meta && r.meta.region, r.meta && r.meta.country].filter(Boolean).join(", ");
    const isp = r.meta && (r.meta.isp || (r.meta.asn ? "ASN " + r.meta.asn : ""));
    const net = r.conn && r.conn.supported
      ? `El teléfono reporta ${escapeHtml(r.conn.effectiveType || "red")} · ${r.conn.downlink != null ? r.conn.downlink + " Mbps est." : ""} ${r.conn.rtt != null ? "· RTT " + r.conn.rtt + " ms" : ""}`
      : "Este navegador no da el tipo de red (Network Information).";
    const ip4 = r.versions && r.versions.v4 ? r.versions.v4 : (r.meta && r.meta.ipType === "IPv4" ? r.meta.ip : null);
    const ip6 = r.versions && r.versions.v6 ? r.versions.v6 : (r.meta && r.meta.ipType === "IPv6" ? r.meta.ip : null);
    const v6txt = ip6 ? `Sí tienes IPv6 (${escapeHtml(ip6)})` : "No se pudo usar IPv6 en esta prueba (no es un problema por sí solo).";

    const dnsRows = (r.dns && r.dns.rows || []).map((d) => {
      const best = r.dns.best && r.dns.best.id === d.id;
      return `<li><span class="name">${escapeHtml(d.name)} <span class="tiny">${escapeHtml(d.host)}</span>${best ? ' <span class="badge">más rápido</span>' : ""}${d.opaque ? ' <span class="tiny">solo tiempo</span>' : ""}</span><span class="right">${d.ms != null ? Math.round(d.ms) + " ms" : "falló"}</span></li>`;
    }).join("");

    const svcRows = (r.services || []).map((s) => {
      const stab = s.jitter != null ? (s.jitter < 30 ? "estable" : "variable") : "";
      return `<li><span class="name">${escapeHtml(s.name)}</span><span class="right">${s.ms != null ? Math.round(s.ms) + " ms" : "no respondió"}<div class="tiny">${stab}</div></span></li>`;
    }).join("");

    return `
      <section class="verdict ${sev}">
        <h2>${title}</h2>
        ${body}
      </section>
      <p class="tiny">Números de esta prueba · ${escapeHtml(formatWhen(r.ts))}</p>
      <div class="metrics">
        ${metric("Descarga", r.down != null ? num(r.down, 1) + " Mbps" : "—", planLine)}
        ${metric("Subida", r.up != null ? num(r.up, 1) + " Mbps" : "—", "")}
        ${metric("Ping", r.ping != null ? Math.round(r.ping) + " ms" : "—", r.jitter != null ? "Jitter " + Math.round(r.jitter) + " ms" : "")}
        ${metric("Pérdida", r.lossPct != null ? num(r.lossPct, 1) + "%" : "—", "Estimada, no es ping de módem")}
        <div class="metric wide">
          <div class="k">Ping con la red ocupada (bufferbloat)</div>
          <div class="v" style="display:flex;align-items:center;gap:8px"><span class="grade ${escapeHtml(bb)}">${escapeHtml(bb)}</span> ${r.loadedPing != null ? Math.round(r.loadedPing) + " ms" : "—"}</div>
          <div class="s">${escapeHtml(added)}</div>
        </div>
      </div>
      <div class="row-btns">
        <button class="btn" id="btn-share" type="button">Compartir</button>
        <button class="btn secondary" id="btn-copy" type="button">Copiar</button>
      </div>
      <div class="row-btns">
        <button class="btn secondary" id="btn-start" type="button">Probar de nuevo</button>
        <button class="btn secondary" data-go="lugares" type="button">Probar un lugar</button>
      </div>
      <div class="card">
        <h3>Tu conexión</h3>
        <ul class="list">
          <li><span>IP pública</span><span class="right">${escapeHtml(r.meta && r.meta.ip || "—")}</span></li>
          <li><span>Compañía / ASN</span><span class="right">${escapeHtml(isp || "—")}</span></li>
          <li><span>Ubicación aproximada</span><span class="right">${escapeHtml(loc || "—")}</span></li>
          <li><span>IPv4</span><span class="right">${escapeHtml(ip4 || "no se vio")}</span></li>
          <li><span>IPv6</span><span class="right">${escapeHtml(v6txt)}</span></li>
          <li><span>Tipo de red</span><span class="right small">${net}</span></li>
        </ul>
        <p class="tiny">La ciudad la estima el servidor, no el GPS de tu teléfono.</p>
      </div>
      <div class="card">
        <h3>DNS</h3>
        <ul class="list">${dnsRows || "<li>No se pudo medir</li>"}</ul>
        ${r.dns && r.dns.best && r.dns.spread >= 20 ? `<p class="small">Para usar ${escapeHtml(r.dns.best.name)}: Ajustes &gt; Red e internet &gt; DNS privado (en muchos Android; a veces está dentro de WiFi o Más ajustes). Elige “Nombre de host” y escribe <strong>${escapeHtml(r.dns.best.android)}</strong>.</p>` : `<p class="tiny">Los DNS anduvieron parecidos, no hace falta cambiarlo por velocidad.</p>`}
      </div>
      <div class="card">
        <h3>Respuesta de servicios</h3>
        <p class="tiny">Tiempo de abrir cada sitio desde tu teléfono. No es el ping del servidor de juego.</p>
        <ul class="list">${svcRows}</ul>
      </div>
    `;
  }

  function viewLugares() {
    const places = loadPlaces();
    const insight = placesInsight(places);
    const ranked = [...places].filter((p) => p.down != null).sort((a, b) => b.down - a.down);
    const rows = ranked.map((p, i) => `
      <li class="place">
        <span style="display:flex;gap:8px;align-items:center">
          <span class="nmark">${i + 1}</span>
          <span><span class="name">${escapeHtml(p.name)}</span><div class="tiny">${escapeHtml(formatWhen(p.ts))}</div></span>
        </span>
        <span class="right">${num(p.down, 1)} Mbps<div class="tiny">${p.ping != null ? Math.round(p.ping) + " ms" : ""}</div></span>
      </li>`).join("");
    return `
      <section class="hero">
        <h2>Prueba por lugares</h2>
        <p>Camina por la casa. En cada cuarto ponle un nombre y corre una prueba rápida. Así vemos dónde llega bien el WiFi, porque el navegador no puede leer la señal.</p>
      </section>
      <div class="card">
        <div class="field">
          <label for="lugar">¿Dónde estás ahora?</label>
          <input id="lugar" list="lugares-sugeridos" placeholder="Sala, cuarto, cocina…">
          <datalist id="lugares-sugeridos">
            <option value="Sala"><option value="Cuarto"><option value="Cocina">
            <option value="Comedor"><option value="Patio"><option value="Junto al módem">
          </datalist>
        </div>
        <button class="btn" id="btn-lugar" type="button">Probar aquí</button>
      </div>
      ${insight ? `<section class="verdict alert"><h2>Qué te conviene hacer</h2><ol><li>${escapeHtml(insight)}</li></ol></section>` : (places.length >= 2 ? `<section class="verdict ok"><h2>La cobertura se ve pareja</h2><p class="fine">Entre los lugares que mediste no hay una caída fuerte. No hace falta mover el módem por cobertura.</p></section>` : "")}
      <div class="card">
        <h3>Ranking de esta casa</h3>
        <ul class="list rank">${rows || "<li class='muted'>Todavía no hay lugares. Prueba en la sala y luego en un cuarto.</li>"}</ul>
        ${places.length ? `<button class="btn secondary" id="btn-clear-places" type="button">Borrar lugares</button>` : ""}
      </div>
    `;
  }

  function viewHistorial() {
    const hist = loadHist();
    const points = [...hist].reverse();
    return `
      <section class="hero">
        <h2>Historial</h2>
        <p>Se guarda solo en este teléfono y este navegador, no en internet.</p>
      </section>
      <div class="card">
        <h3>Descarga y ping</h3>
        <canvas class="chart" id="chart" width="400" height="140"></canvas>
        ${hist.length ? "" : "<p class='muted'>Aún no hay pruebas guardadas.</p>"}
      </div>
      <div class="card">
        <h3>Pruebas</h3>
        <ul class="list">
          ${hist.map((h, i) => `
            <li>
              <span><span class="name">${escapeHtml(formatWhen(h.ts))}</span>
                <div class="tiny">${h.place ? escapeHtml(h.place) + " · " : ""}${h.down != null ? num(h.down, 1) + " ↓" : ""} ${h.up != null ? num(h.up, 1) + " ↑" : ""} ${h.ping != null ? " · " + Math.round(h.ping) + " ms" : ""}</div>
              </span>
              <button class="btn ghost" data-open="${i}" type="button" style="width:auto;padding:6px 8px">Ver</button>
            </li>`).join("") || "<li class='muted'>Sin datos</li>"}
        </ul>
        ${hist.length ? `<div class="row-btns"><button class="btn secondary" id="btn-export" type="button">Exportar</button><button class="btn secondary" id="btn-clear-hist" type="button">Borrar historial</button></div>` : ""}
      </div>
    `;
  }

  function viewModem() {
    return `
      <section class="hero">
        <h2>Entrar a tu módem</h2>
        <p>Ahí sí puedes cambiar canal, contraseña y QoS. Esta página no puede entrar sola: tú abres el enlace y pones la clave del módem.</p>
      </section>
      <div class="card">
        <h3>IPs más comunes en México</h3>
        <p class="tiny" style="margin-bottom:10px">Toca una. Si no abre, prueba la siguiente. En Telmex/Infinitum casi siempre es la primera.</p>
        <div class="gate">
          <a href="http://192.168.1.254" rel="noreferrer"><code>192.168.1.254</code><span>Telmex / Infinitum</span></a>
          <a href="http://192.168.1.1" rel="noreferrer"><code>192.168.1.1</code><span>Totalplay y otros</span></a>
          <a href="http://192.168.0.1" rel="noreferrer"><code>192.168.0.1</code><span>Izzi y otros</span></a>
          <a href="http://192.168.100.1" rel="noreferrer"><code>192.168.100.1</code><span>Algunos de cable</span></a>
          <a href="http://10.0.0.1" rel="noreferrer"><code>10.0.0.1</code><span>Algunos módems</span></a>
          <a href="http://192.168.8.1" rel="noreferrer"><code>192.168.8.1</code><span>Algunos módems</span></a>
        </div>
        <p class="tiny" style="margin-top:10px">Tienes que estar en tu WiFi de casa. El usuario y la contraseña suelen estar en una etiqueta debajo del módem. Si nunca la cambiaste, no la dejes así.</p>
      </div>
      <div class="guide">
        <details open>
          <summary>Qué vale la pena cambiar (y por qué)</summary>
          <p><strong>Canal WiFi.</strong> En 2.4 GHz usa solo 1, 6 u 11 (no se pisan entre sí). En 5 GHz prueba otro canal si hay trabas, hay más para elegir.</p>
          <p><strong>Ancho de canal.</strong> En 2.4 GHz déjalo en 20 MHz. Más ancho se pelea con los vecinos y a veces va peor.</p>
          <p><strong>Separa el nombre de 2.4 y 5 GHz.</strong> Pon nombres distintos (ej. Casa y Casa-5G) y usa la de 5 GHz cerca del módem; la de 2.4 llega más lejos pero es más lenta.</p>
          <p><strong>Seguridad.</strong> Elige WPA2 o WPA3. Cambia la contraseña de fábrica del WiFi y la de administrador del módem.</p>
          <p><strong>Reinicio y firmware.</strong> Apágalo 30 segundos si va mal. Si el menú trae “actualizar firmware”, hazlo cuando te vaya estable, no a media noche de partido.</p>
          <p><strong>Dónde ponerlo.</strong> Al centro de la casa, alto, no en el piso, no dentro de una caja, lejos de microondas y de paredes muy gruesas.</p>
          <p><strong>QoS.</strong> Si el ping se dispara cuando alguien descarga, activa QoS o control de ancho de banda y da prioridad a juegos o llamadas.</p>
          <p><strong>Aparatos desconocidos.</strong> En la lista de dispositivos del módem, baja a los que no reconozcas y cambia la contraseña del WiFi.</p>
        </details>
        <details>
          <summary>Cómo ver señal y canal en el teléfono</summary>
          <p>En muchos teléfonos (incluido ColorOS de Oppo, en varias versiones) entra a <strong>Ajustes &gt; WiFi</strong>, toca tu red o el icono de información, y ahí suele salir la frecuencia (2.4 o 5 GHz), la velocidad del enlace y a veces la señal. El menú exacto cambia según la versión, así que si no lo ves, busca “detalles de la red” o toca el nombre del WiFi al que ya estás conectado.</p>
        </details>
        <details>
          <summary>Lo que esta web no puede hacer</summary>
          <p>No lee dBm, canal, banda, redes vecinas ni el interior del módem. No ve quién está conectado. No puede cambiar ajustes por ti. Si alguien te muestra esos números en una página web, es muy probable que estén inventados.</p>
        </details>
      </div>
    `;
  }

  function drawChart() {
    const canvas = $("#chart");
    if (!canvas) return;
    const hist = loadHist().slice(0, 20).reverse();
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#10192c";
    ctx.fillRect(0, 0, w, h);
    if (hist.length < 1) return;
    const downs = hist.map((x) => x.down || 0);
    const maxD = Math.max(10, ...downs);
    const step = (w - 20) / Math.max(1, hist.length - 1);
    ctx.strokeStyle = "#3ee0c0";
    ctx.lineWidth = 2;
    ctx.beginPath();
    hist.forEach((x, i) => {
      const px = 10 + i * step;
      const py = h - 16 - ((x.down || 0) / maxD) * (h - 28);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.fillStyle = "#9aa6c1";
    ctx.font = "10px system-ui";
    ctx.fillText("Descarga (Mbps)", 10, 12);
  }

  function bindView() {
    $$("[data-go]").forEach((b) => b.addEventListener("click", () => navTo(b.dataset.go)));
    const plan = $("#plan");
    if (plan) plan.addEventListener("change", () => savePlan(plan.value));
    const start = $("#btn-start");
    if (start) start.addEventListener("click", () => {
      if (plan) savePlan(plan.value);
      runFullTest();
    });
    const cancel = $("#btn-cancel");
    if (cancel) cancel.addEventListener("click", () => {
      if (state.abort) state.abort.abort();
      state.running = false;
      navTo("home");
    });
    const share = $("#btn-share");
    if (share) share.addEventListener("click", () => shareResult(state.last, false));
    const copy = $("#btn-copy");
    if (copy) copy.addEventListener("click", () => shareResult(state.last, true));
    const lugarBtn = $("#btn-lugar");
    if (lugarBtn) lugarBtn.addEventListener("click", () => {
      const name = ($("#lugar") && $("#lugar").value || "").trim();
      if (!name) { $("#lugar").focus(); return; }
      runPlaceTest(name);
    });
    const clearP = $("#btn-clear-places");
    if (clearP) clearP.addEventListener("click", () => { savePlaces([]); render(); });
    const clearH = $("#btn-clear-hist");
    if (clearH) clearH.addEventListener("click", () => { saveHist([]); render(); });
    const exp = $("#btn-export");
    if (exp) exp.addEventListener("click", exportHistory);
    $$("[data-open]").forEach((b) => b.addEventListener("click", () => {
      const h = loadHist()[Number(b.dataset.open)];
      if (!h) return;
      state.last = h;
      navTo("results");
    }));
    if (state.view === "historial") drawChart();
  }

  function setProgress(step, label, live) {
    state.progress = { step, label, live: live || (state.progress && state.progress.live) || "" };
    if (state.view === "test") {
      const n = $("#live-num");
      const l = $("#live-label");
      if (n && live != null) n.textContent = live;
      if (l && label) l.textContent = label;
      const steps = ["info", "ping", "down", "up", "loaded", "dns", "svc"];
      const idx = steps.indexOf(step);
      $$(".progress .step").forEach((el, i) => {
        el.classList.toggle("done", i < idx);
        el.classList.toggle("now", i === idx);
      });
    }
  }

  function resultText(r) {
    if (!r) return "";
    const actions = r.actions || buildActions(r);
    const lines = [
      "Diagnóstico WiFi",
      formatWhen(r.ts),
      "",
      actions.length ? "Qué te conviene hacer:" : "Tu internet está bien. No hace falta moverle nada ahorita.",
      ...actions.map((t, i) => `${i + 1}. ${t}`),
      "",
      "Números:",
      `Descarga: ${r.down != null ? num(r.down, 1) + " Mbps" : "—"}` + (r.plan ? ` (plan ${num(r.plan, 0)})` : ""),
      `Subida: ${r.up != null ? num(r.up, 1) + " Mbps" : "—"}`,
      `Ping: ${r.ping != null ? Math.round(r.ping) + " ms" : "—"} · jitter ${r.jitter != null ? Math.round(r.jitter) + " ms" : "—"} · pérdida ~${r.lossPct != null ? num(r.lossPct, 1) + "%" : "—"}`,
      `Ping con red ocupada: ${r.loadedPing != null ? Math.round(r.loadedPing) + " ms" : "—"} (grado ${r.bbGrade || "—"})`
    ];
    if (r.place) lines.splice(2, 0, "Lugar: " + r.place);
    return lines.join("\n");
  }

  async function shareResult(r, forceCopy) {
    const text = resultText(r);
    if (!text) return;
    if (!forceCopy && navigator.share) {
      try { await navigator.share({ title: "Diagnóstico WiFi", text }); return; }
      catch (e) { if (e && e.name === "AbortError") return; }
    }
    try {
      await navigator.clipboard.writeText(text);
      alert("Ya copié el resultado. Lo puedes pegar en WhatsApp.");
    } catch {
      prompt("Copia el resultado:", text);
    }
  }

  async function exportHistory() {
    const hist = loadHist();
    const text = hist.map((h) => resultText(h)).join("\n\n————\n\n");
    if (navigator.share) {
      try { await navigator.share({ title: "Historial Diagnóstico WiFi", text }); return; }
      catch (e) { if (e && e.name === "AbortError") return; }
    }
    try {
      await navigator.clipboard.writeText(text);
      alert("Historial copiado.");
    } catch { prompt("Copia el historial:", text); }
  }

  function persistResult(r) {
    const hist = loadHist();
    hist.unshift(r);
    saveHist(hist);
  }

  async function runFullTest(opts = {}) {
    if (state.running) return;
    const quick = !!opts.quick;
    const ac = new AbortController();
    state.abort = ac;
    state.running = true;
    state.view = "test";
    state.progress = { step: "info", label: "Viendo tu conexión…", live: "…" };
    render();

    const planRaw = loadPlan();
    const plan = planRaw ? Number(planRaw) : null;
    const result = {
      ts: Date.now(),
      kind: quick ? "lugar" : "full",
      place: opts.place || null,
      plan: plan && plan > 0 ? plan : null,
      online: navigator.onLine,
      conn: connectionInfo(),
      meta: null,
      versions: null,
      ping: null, jitter: null, lossPct: null,
      down: null, up: null,
      loadedPing: null, bbGrade: "—", bbAdded: null,
      dns: null, services: null,
      actions: []
    };

    try {
      setProgress("info", "Viendo tu conexión…", "…");
      const [meta, versions] = await Promise.all([
        fetchIpMeta(ac.signal).catch(() => null),
        testIpVersions(ac.signal).catch(() => null)
      ]);
      result.meta = meta;
      result.versions = versions;

      setProgress("ping", "Midiendo ping…", "…");
      const idle = await measurePings(quick ? 10 : 16, ac.signal, (s) => {
        const last = s.filter((x) => x != null).pop();
        if (last != null) setProgress("ping", "Midiendo ping…", Math.round(last) + " ms");
      });
      result.ping = idle.ping;
      result.jitter = idle.jitter;
      result.lossPct = idle.lossPct;
      result.lossCount = idle.lossCount;
      result.lossN = idle.lossN;

      if (!quick || opts.withSpeed !== false) {
        setProgress("down", "Midiendo descarga…", "0 Mbps");
        const down = await measureDownload({
          durationMs: quick ? 4000 : 8000,
          warmupMs: quick ? 1500 : 2500,
          streams: quick ? 3 : 4,
          signal: ac.signal,
          onProgress: (bytes, ms) => {
            const mbps = bytes > 0 && ms > 2500 ? (bytes * 8) / ((ms - (quick ? 1500 : 2500)) / 1000) / 1e6 : 0;
            if (mbps > 0) setProgress("down", "Midiendo descarga…", num(mbps, 1) + " Mbps");
          }
        });
        result.down = down.mbps;

        if (!quick) {
          setProgress("up", "Midiendo subida…", "0 Mbps");
          const up = await measureUpload({
            durationMs: 6000,
            warmupMs: 1500,
            streams: 3,
            signal: ac.signal,
            onProgress: (bytes, ms) => {
              const mbps = bytes > 0 && ms > 1500 ? (bytes * 8) / ((ms - 1500) / 1000) / 1e6 : 0;
              if (mbps > 0) setProgress("up", "Midiendo subida…", num(mbps, 1) + " Mbps");
            }
          });
          result.up = up.mbps;

          setProgress("loaded", "Midiendo ping con la red ocupada…", "…");
          const loaded = await measureLoadedLatency(ac.signal, (s) => {
            const last = s.filter((x) => x != null).pop();
            if (last != null) setProgress("loaded", "Midiendo ping con la red ocupada…", Math.round(last) + " ms");
          });
          result.loadedPing = loaded.ping;
          const bb = bufferbloatGrade((loaded.ping ?? 0) - (result.ping ?? 0));
          result.bbGrade = bb.grade;
          result.bbAdded = bb.added;
        }
      }

      if (!quick) {
        setProgress("dns", "Probando DNS…", "…");
        result.dns = await measureDns(ac.signal, (rows) => {
          const last = rows[rows.length - 1];
          if (last) setProgress("dns", "Probando DNS…", last.name);
        });
        setProgress("svc", "Probando Google, YouTube, WhatsApp…", "…");
        result.services = await measureServices(ac.signal, (rows) => {
          const last = rows[rows.length - 1];
          if (last) setProgress("svc", "Probando servicios…", last.name);
        });
      }

      result.placesInsight = placesInsight(loadPlaces());
      result.actions = buildActions(result);
      persistResult(result);
      if (opts.place) {
        const places = loadPlaces();
        const entry = { name: opts.place, ts: result.ts, down: result.down, ping: result.ping, jitter: result.jitter };
        const idx = places.findIndex((p) => p.name.toLowerCase() === opts.place.toLowerCase());
        if (idx >= 0) places[idx] = entry; else places.unshift(entry);
        savePlaces(places);
      }
      state.last = result;
      state.running = false;
      navTo(opts.returnTo || "results");
      return result;
    } catch (e) {
      state.running = false;
      if (ac.signal.aborted) {
        navTo(opts.returnTo || "home");
        return null;
      }
      result.actions = buildActions(result);
      if (result.ping != null || result.down != null) {
        result.actions = result.actions.length ? result.actions : ["La prueba no terminó completa. Revisa que sigas en WiFi y vuelve a intentar."];
        persistResult(result);
        state.last = result;
        navTo("results");
      } else {
        alert("No pude completar la prueba. Revisa tu conexión y vuelve a intentar.");
        navTo("home");
      }
      return result;
    }
  }

  async function runPlaceTest(name) {
    await runFullTest({ quick: true, place: name, returnTo: "lugares" });
  }

  /* init */
  window.addEventListener("online", setOnlinePill);
  window.addEventListener("offline", setOnlinePill);
  setOnlinePill();
  $$(".tabbar button").forEach((b) => b.addEventListener("click", () => {
    if (state.running && state.abort) state.abort.abort();
    state.running = false;
    navTo(b.dataset.nav);
  }));

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  navTo("home");

  // Expuesto solo para pruebas automatizadas en este mismo origen
  window.__dw = { runFullTest, runPlaceTest, buildActions, state, loadHist, loadPlaces };
})();
