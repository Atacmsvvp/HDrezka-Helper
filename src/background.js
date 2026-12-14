const DEBUG = true;
const TAG = "[BD]";
function dbg(...a){ if (DEBUG) console.log(TAG, ...a); }
function dbgWarn(...a){ if (DEBUG) console.warn(TAG, ...a); }
function dbgErr(...a){ if (DEBUG) console.error(TAG, ...a); }

var urlList = ["https://hdrezka.ag", "https://hdrezka.cm", "https://hdrezka.me", "https://hdrezka.co", "https://hdrezka-home.tv", "https://rezka-ua.co"];
var browser = globalThis.chrome ?? globalThis.browser;
dbg("browser:", browser === globalThis.chrome ? "chrome" : "firefox");

browser.storage.sync.get("urlList").then((data) => {
	urlList = data.urlList || [];
	dbg("urlList loaded:", urlList);

	browser.storage.onChanged.addListener((changes) => {
		if (!changes.urlList) return;
		urlList = changes.urlList.newValue;
		const newValue = changes.urlList.newValue || [];
		const oldValue = changes.urlList.oldValue || [];
		const addedSites = newValue.filter(s => !oldValue.includes(s));
		dbg("addedSites:", addedSites);

		browser.tabs.query({}, (tabs) => {
			tabs.forEach(tab => {
				if (tab.status !== "complete") return;
				let url;
				try { url = new URL(tab.url); } catch { return; }
				if (addedSites.includes(url.origin)){
					dbg("inject tab", tab.id, url.origin);
					executeScript(tab.id);
					browser.action.setIcon({ path: { 128: "images/logo.png" }, tabId: tab.id });
				}
			});
		});
	});
});

browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
	if (changeInfo.status !== "complete" && changeInfo.status !== "loading") return;
	let url;
	try { url = new URL(tab.url); } catch { return; }
	if (!urlList.includes(url.origin)) return;
	dbg("tab update", tabId, changeInfo.status, url.origin);
	if (changeInfo.status === "complete") executeScript(tabId); else executeBefore(tabId);
	browser.action.setIcon({ path: { 128: "images/logo.png" }, tabId: tab.id });
});

function executeScript(tabId){
	browser.storage.sync.get({
		download: true,
		fast_filesize: true,
		inline_downloader: false,
		downloader_type: "fetch",
		chunk_size: 5,
		parallel_chunks: 2,
		filename_structure: "",
		hideVK: true,
		subtitles: true,
		mobileMode: false,
		debug: true
	}, (results) => {
		results.downloader_type = "fetch";
		dbg("inject MainScript", tabId, results);
		const chrome_arr = {
			downloadStr: browser.i18n.getMessage("downloadStr"),
			downloadLinkDesc: browser.i18n.getMessage("downloadLinkDesc"),
			subtitles: browser.i18n.getMessage("subtitles"),
			cancelDownload: browser.i18n.getMessage("cancelDownload"),
			donateTitle: browser.i18n.getMessage("donateTitle"),
			donateButton: browser.i18n.getMessage("donateButton"),
			errorStr: browser.i18n.getMessage("errorStr"),
			vpnErrorMsg: browser.i18n.getMessage("vpnErrorMsg"),
			args: results
		};
		browser.scripting.executeScript({
			target: { tabId },
			func: MainScript,
			args: [chrome_arr],
			world: "MAIN"
		}).then(() => dbg("MainScript injected", tabId))
		  .catch(e => dbgErr("inject failed:", e));
	});
}

function executeBefore(tabId){
	browser.storage.sync.get({ mobileMode: false, debug: true }, (results) => {
		dbg("inject beforeLoaded", tabId);
		browser.scripting.executeScript({
			target: { tabId },
			func: beforeLoaded,
			args: [results]
		}).then(() => dbg("beforeLoaded injected", tabId))
		  .catch(e => dbgErr("beforeLoaded failed:", e));
	});
}

function beforeLoaded(args){
	const log = (...a) => { if (args.debug !== false) console.log("[BD]", ...a); };
	log("beforeLoaded. mobileMode:", args.mobileMode);
	if (args.mobileMode) mobileView();

	function mobileView(){
		log("mobileView");
		let vp = document.querySelector("meta[name='viewport']");
		if (vp) vp.content = "width=device-width, initial-scale=1.0";
		else {
			vp = document.createElement("meta");
			vp.name = "viewport";
			vp.content = "width=device-width, initial-scale=1.0";
			document.head.appendChild(vp);
		}
		const style = document.createElement("style");
		style.textContent = "body{min-width:0}";
		document.head.appendChild(style);
	}
}

function MainScript(chrome_i18n){
	var args = chrome_i18n.args;

	function dbg(...a){ if (args.debug !== false) console.log("[BD]", ...a); }
	function dbgWarn(...a){ if (args.debug !== false) console.warn("[BD]", ...a); }
	function dbgErr(...a){ if (args.debug !== false) console.error("[BD]", ...a); }

	dbg("MainScript START", args);
	if (args.hideVK) hideVK();

	let runtimeParallel = Math.max(1, parseInt(args.parallel_chunks) || 2);
	let runtimeChunkMB = Math.max(1, parseInt(args.chunk_size) || 5);

	async function fetchWithTimeout(url, opts = {}, ms = 120000){
		const c = new AbortController();
		const t = setTimeout(() => c.abort(), ms);
		try { return await fetch(url, { ...opts, signal: c.signal }); }
		finally { clearTimeout(t); }
	}

	function getActiveSeason(){
		const el = document.querySelector("#simple-seasons-tabs .active [data-tab_id], #simple-seasons-tabs .active");
		return {
			id: el?.getAttribute("data-tab_id") || el?.getAttribute("data-id") || null,
			name: el?.textContent.trim() || null
		};
	}

	function detectEpisodes(){
		const season = getActiveSeason();
		const episodes = [];
		const seen = new Set();
		const containers = [];
		["#simple-episodes-tabs", ".b-simple_episodes__list", "#simple-episodes-list"].forEach(sel => {
			document.querySelectorAll(sel).forEach(el => { if (!containers.includes(el)) containers.push(el); });
		});
		containers.forEach(container => {
			const byClass = container.querySelectorAll(".b-simple_episode__item");
			const byAttr = container.querySelectorAll("[data-episode_id]");
			const list = byClass.length ? byClass : byAttr;
			list.forEach(el => {
				const id = el.getAttribute("data-episode_id");
				if (!id || seen.has(id)) return;
				seen.add(id);
				episodes.push({
					id,
					name: (el.textContent || "").trim().slice(0, 60),
					seasonId: el.getAttribute("data-season_id") || season.id,
					href: el.getAttribute("href") || el.querySelector("a")?.getAttribute("href") || null
				});
			});
		});
		dbg("detectEpisodes:", episodes.length, "season", season.id);
		return { episodes, season };
	}

	let filmInfo = null;
	let episodeCache = [];

	function getFilmInfo(){
		const title = document.querySelector(".b-content__main .b-post__title")?.textContent.trim();
		const post_id = (
			document.getElementById("post_id")?.getAttribute("value") ||
			document.getElementById("send-video-issue")?.getAttribute("data-id") ||
			document.getElementById("user-favorites-holder")?.getAttribute("data-post_id") ||
			window.location.pathname.split("/").filter(Boolean).pop().split("-")[0]
		);
		const filmType = document.head.querySelector('meta[property="og:type"]')?.getAttribute("content");
		const currentEpisode = () => {
			const el = document.querySelector("#simple-episodes-tabs .active");
			return el ? { id: el.getAttribute("data-episode_id"), name: el.textContent.trim() } : undefined;
		};
		const currentSeason = () => {
			const el = document.querySelector("#simple-seasons-tabs .active");
			return el ? { id: el.getAttribute("data-tab_id"), name: el.textContent.trim() } : undefined;
		};
		const translator = () => {
			const el = document.querySelector("#translators-list .active");
			if (el) return { id: el.getAttribute("data-translator_id"), name: el.textContent.trim() };
			const tr = [...document.querySelectorAll(".b-post__info tr")].find(e => e.textContent.includes("переводе"));
			const trName = tr?.querySelector("td:last-child").textContent.trim();
			const init = { "video.tv_series": "initCDNSeriesEvents", "video.movie": "initCDNMoviesEvents" };
			const trId = document.documentElement.textContent.split(`sof.tv.${init[filmType]}`).pop().split("{")[0].split(",")[1].trim();
			return { id: trId, name: trName };
		};
		const info = { id: post_id, type: filmType, title, season: currentSeason(), episode: currentEpisode(), translator: translator() };
		dbg("getFilmInfo:", info);
		return info;
	}

	function clearTrash(data){
		function product(iterables, repeat){
			var argv = Array.prototype.slice.call(arguments), argc = argv.length;
			if (argc === 2 && !isNaN(argv[argc - 1])){
				var copies = [];
				for (var i = 0; i < argv[argc - 1]; i++) copies.push(argv[0].slice());
				argv = copies;
			}
			return argv.reduce(function tl(acc, value){
				var tmp = [];
				acc.forEach(function(a0){ value.forEach(function(a1){ tmp.push(a0.concat(a1)); }); });
				return tmp;
			}, [[]]);
		}
		function unite(arr){ var f = []; arr.forEach(e => f.push(e.join(""))); return f; }
		var trash = ["@","#","!","^","$"];
		var two = unite(product(trash, 2));
		var tree = unite(product(trash, 3));
		var set = two.concat(tree);
		var str = data.replace("#h", "").split("//_//").join("");
		set.forEach(i => { str = str.replaceAll(btoa(i), ""); });
		try { return atob(str); } catch(e){ dbgErr("clearTrash:", e); return null; }
	}

	function decodeLinks(raw){
		if (!raw || typeof raw !== "string") return null;
		if (!raw.includes("#h") && !raw.includes("//_//")) { dbg("decode: plain"); return raw; }
		dbg("decode: encoded");
		return clearTrash(raw);
	}

	function ajaxViaSof(url, params){
		return new Promise((resolve, reject) => {
			if (typeof window.sof === "undefined" || typeof window.sof.ajax !== "function")
				return reject(new Error("sof.ajax missing"));
			try {
				window.sof.ajax(url, params, (resp) => {
					try { resolve(typeof resp === "string" ? JSON.parse(resp) : resp); }
					catch(e){ reject(new Error("non-JSON")); }
				}, { error: (msg) => reject(new Error("sof.ajax: " + msg)) });
			} catch(e){ reject(e); }
		});
	}

	async function fetchLinksForEpisode(filmInfo, ep){
		const t = Date.now();
		const url = (window.dle_root ?? "/") + "ajax/get_cdn_series/?t=" + t;
		const params = {
			id: filmInfo.id,
			translator_id: filmInfo.translator?.id || 0,
			season: ep.seasonId || filmInfo.season?.id || 0,
			episode: ep.id || 0,
			favs: document.querySelector("#ctrl_favs")?.value ?? "",
			action: filmInfo.type === "video.movie" ? "get_movie" : "get_stream"
		};
		dbg("fetchLinks ep", ep.id, params);
		let data;
		try { data = await ajaxViaSof(url, params); }
		catch(e){ dbgErr("  sof.ajax failed", ep.id, e.message); return null; }
		dbg("  success:", data?.success, "url:", !!data?.url);
		if (data?.success !== true || !data.url) { dbgWarn("  bad response", ep.id); return null; }

		const decoded = decodeLinks(data.url);
		if (!decoded){ dbgErr("  decode null", ep.id); return null; }

		const qualities = {};
		const seen = [];
		decoded.split(",").forEach(entry => {
			const p = entry.split("[");
			if (p.length < 2) return;
			const inner = p[1].split("]");
			if (inner.length < 2) return;
			const quality = inner[0].replace(/<[^>]*>/g, "").trim();
			const links = inner[1].split(" or ").map(x => x.trim())
				.filter(x => x.endsWith(".mp4") && !seen.includes(x));
			links.forEach(l => seen.push(l));
			if (links.length && quality) qualities[quality] = links;
		});
		dbg("  qualities:", Object.keys(qualities));
		return Object.keys(qualities).length ? { qualities, subtitle: data.subtitle, defaultQuality: data.quality } : null;
	}

	async function getFileSize(url, fast = false){
		async function trySize(method){
			const c = new AbortController();
			try {
				const r = await fetch(url, { method, signal: c.signal });
				c.abort();
				return r.headers.get("Content-Length") || null;
			} catch(e){ return null; }
		}
		let s = await trySize("HEAD");
		if (s === null && !fast) s = await trySize("GET");
		return s;
	}

	function save(blobs, fileName){
		const blob = new Blob(blobs, { type: "video/mp4" });
		const blobUrl = URL.createObjectURL(blob);
		const a = document.createElement("a");
		document.body.appendChild(a);
		a.href = blobUrl;
		a.download = fileName;
		a.click();
		document.body.removeChild(a);
		setTimeout(() => URL.revokeObjectURL(blobUrl), 120000);
		dbg("save()", fileName, "parts:", blobs.length, "size:", blob.size);
	}

	async function videoDownloadV3(url, fileName, hooks = {}){
		const CHUNK = runtimeChunkMB * 1024 * 1024;
		const PARALLEL = Math.max(1, runtimeParallel);
		const filesize = parseInt(await getFileSize(url)) || 0;
		dbg("download", fileName, "size:", filesize, "chunkMB:", runtimeChunkMB, "parallel:", PARALLEL);

		let firstBlob = null, rangeSupported = false;
		try {
			const res = await fetchWithTimeout(url, { headers: { Range: `bytes=0-${Math.min(CHUNK, filesize || CHUNK) - 1}` } }, 180000);
			firstBlob = await res.blob();
			rangeSupported = (res.status === 206) || (filesize && firstBlob.size < filesize);
			dbg("probe:", res.status, "blob:", firstBlob.size, "ranges:", rangeSupported);
		} catch(e){ dbgWarn("probe failed:", e.message); }

		if (!rangeSupported || !filesize){
			dbg("single fetch");
			if (!firstBlob) firstBlob = await (await fetchWithTimeout(url, {}, 600000)).blob();
			hooks.onProgress?.(100);
			hooks.onSaved?.(firstBlob.size);
			save([firstBlob], fileName);
			return;
		}

		const blobs = [firstBlob];
		let offset = firstBlob.size;
		const ranges = [];
		for (let o = offset; o < filesize; o += CHUNK) ranges.push([o, Math.min(o + CHUNK, filesize) - 1]);
		const TOTAL = ranges.length + 1;
		hooks.onChunks?.(TOTAL);
		hooks.onChunkDone?.(0);

		const parts = new Array(ranges.length).fill(null);
		let next = 0, done = 1;

		async function fetchRange(s, e, idx){
			for (let a = 1; a <= 2; a++){
				try {
					const res = await fetchWithTimeout(url, { headers: { Range: `bytes=${s}-${e}` } }, 90000);
					if (res.status !== 206 && res.status !== 200) throw new Error("HTTP " + res.status);
					const b = await res.blob();
					if (!b.size) throw new Error("empty");
					return b;
				} catch(err){
					dbgWarn(`chunk ${idx} try ${a}:`, err.message);
					if (a === 2) throw err;
				}
			}
		}

		function pct(){ hooks.onProgress?.(Math.min(100, Math.round((done / TOTAL) * 100))); }
		pct();

		const worker = async () => {
			while (true){
				const i = next++;
				if (i >= ranges.length) return;
				const [s, e] = ranges[i];
				const idx = i + 1;
				hooks.onChunkStart?.(idx);
				const b = await fetchRange(s, e, idx);
				parts[i] = b;
				done++;
				hooks.onChunkDone?.(idx);
				pct();
			}
		};

		await Promise.all(Array.from({ length: Math.min(PARALLEL, ranges.length) }, worker));
		const total = blobs[0].size + parts.reduce((a, b) => a + (b?.size || 0), 0);
		dbg("done. total:", total, "expected:", filesize);
		hooks.onSaved?.(total);
		save([...blobs, ...parts.filter(Boolean)], fileName);
	}

	function stripEpSuffix(title){
		return (title || "")
			.replace(/\s*[•\-–|]?\s*(Серия\s*\d+|S\d+\s*[Ee]\d+|\bE\d+\b|сезон\s*\d+.*)$/i, "")
			.trim();
	}

	function buildFileName({ title, origTitle, season, episode, epName, translation, res, year }){
		let out = "";
		if (args.filename_structure){
			const map = {
				title: title || "",
				origTitle: origTitle || "",
				s: season || "",
				ep: episode || "",
				epName: epName || episode || "",
				tr: translation || "",
				res: res || "",
				year: year || ""
			};
			out = args.filename_structure;
			Object.keys(map).forEach(k => {
				out = out.replaceAll("%" + k, map[k]);
			});
			// collapse accidental duplicate season/episode numbers
			out = out.replace(/\b(\d+)\s+S\1\b/g, "S$1");        // "1 S1" -> "S1"
			out = out.replace(/\b(\d+)\s+E\1\b/g, "E$1");        // "22 E22" -> "E22"
		}
		out = (out || "").trim();
		if (!out || out.startsWith(".") || /^%/.test(out))
			out = `video_S${season || "?"}E${episode || "?"}_${res || ""}`;
		out = out.replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, " ").trim();
		return out || "video";
	}

	function makeEpisodeRow(ep){
		let wrap = document.getElementById("bd-rows");
		if (!wrap){
			wrap = document.createElement("div");
			wrap.id = "bd-rows";
			wrap.style.cssText = "margin-top:6px;display:flex;flex-direction:column;gap:6px;max-height:26vh;overflow:auto";
			document.getElementById("batchDownloader")?.appendChild(wrap);
		}
		const row = document.createElement("div");
		row.style.cssText = "font-size:11px;color:#ddd";
		const label = document.createElement("div");
		label.style.cssText = "display:flex;justify-content:space-between;gap:6px;margin-bottom:2px";
		const nm = document.createElement("span");
		nm.textContent = ep.name || ("E" + ep.id);
		nm.style.cssText = "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:190px";
		const pc = document.createElement("span");
		pc.textContent = "0%";
		label.appendChild(nm);
		label.appendChild(pc);
		const bar = document.createElement("div");
		bar.style.cssText = "display:flex;gap:1px;height:8px;background:#111;border-radius:2px;overflow:hidden";
		row.appendChild(label);
		row.appendChild(bar);
		wrap.appendChild(row);

		const cells = [];
		return {
			setTotal(total){
				bar.replaceChildren();
				cells.length = 0;
				for (let i = 0; i < total; i++){
					const c = document.createElement("div");
					c.style.cssText = "flex:1;background:#333;transition:background .15s";
					bar.appendChild(c);
					cells.push(c);
				}
			},
			chunkStart(i){ if (cells[i]) cells[i].style.background = "#2b7fff"; },
			chunkDone(i){ if (cells[i]) cells[i].style.background = "#39c26b"; },
			progress(p){ pc.textContent = p + "%"; },
			saved(name){ pc.textContent = "saved ✓"; pc.style.color = "#39c26b"; if (name) nm.textContent = name; },
			failed(){ pc.textContent = "failed ✗"; pc.style.color = "#ff5b5b"; }
		};
	}

	async function runBatch(selected, quality, statusEl, btn){
		dbg("runBatch:", selected.length, "quality:", quality, "parallel:", runtimeParallel, "chunkMB:", runtimeChunkMB);
		let done = 0, failed = 0;

		const rawTitle = document.querySelector(".b-content__main .b-post__title")?.textContent.split("/")[0].trim() || "video";
		const baseTitle = stripEpSuffix(rawTitle);
		const origEl = document.querySelector(".b-content__main .b-post__origtitle");
		const rawOrig = origEl ? origEl.textContent.split("/")[0].trim() : baseTitle;
		const baseOrig = stripEpSuffix(rawOrig);
		const year = document.querySelector('.b-content__main .b-post__info a[href*="/year/"]')?.getAttribute("href")?.match(/\d{4}/)?.[0];

		for (const ep of selected){
			const tag = `S${ep.seasonId}E${ep.id}`;
			const row = makeEpisodeRow(ep);
			try {
				const links = ep.data || await fetchLinksForEpisode(filmInfo, ep);
				if (!links) throw new Error("no links");
				ep.data = links;
				const qKeys = Object.keys(links.qualities);
				const q = (quality !== "best" && links.qualities[quality]) ? quality : qKeys[0];
				const candidates = links.qualities[q] || [];
				dbg("ep", tag, "quality:", q, "links:", candidates.length);

				let ok = false;
				for (const link of candidates){
					try {
						const fileName = buildFileName({
							title: baseTitle,
							origTitle: baseOrig,
							season: ep.seasonId,
							episode: ep.id,
							epName: ep.name,
							translation: filmInfo.translator?.name,
							res: q,
							year
						}) + ".mp4";
						dbg("ep", tag, "→", fileName);
						await videoDownloadV3(link, fileName, {
							onChunks: (t) => row.setTotal(t),
							onChunkStart: (i) => row.chunkStart(i),
							onChunkDone: (i) => row.chunkDone(i),
							onProgress: (p) => row.progress(p),
							onSaved: () => row.saved(fileName)
						});
						ok = true;
						break;
					} catch(e){ dbgWarn("ep", tag, "link failed:", e.message); }
				}
				if (!ok) throw new Error("all links failed");
				done++;
			} catch(e){
				failed++;
				row.failed();
				dbgErr("ep", tag, "FAILED:", e.message);
			}
			if (statusEl) statusEl.textContent = `done ${done} | failed ${failed} | ${selected.length - done - failed} left`;
		}
		dbg("runBatch complete done:", done, "failed:", failed);
		if (statusEl) statusEl.textContent = `DONE ${done}${failed ? " | FAILED " + failed : ""}`;
		if (btn){ btn.disabled = false; btn.textContent = "Download selected"; }
	}

	function buildControls(){
		document.getElementById("batchDownloader")?.remove();
		const det = detectEpisodes();
		episodeCache = det.episodes;
		if (!episodeCache.length) return;
		filmInfo = getFilmInfo();

		const root = document.createElement("div");
		root.id = "batchDownloader";
		root.style.cssText = "position:fixed;right:10px;top:10px;z-index:99999;background:rgba(30,30,30,.92);backdrop-filter:blur(5px);color:#fff;padding:10px;border-radius:8px;box-shadow:0 2px 8px #000;font:13px sans-serif;max-height:88vh;overflow:auto;width:310px";

		const title = document.createElement("h4");
		title.textContent = (filmInfo.title || "Episodes") + (det.season?.name ? " • " + det.season.name : "");
		title.style.cssText = "margin:0 0 8px;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
		root.appendChild(title);

		const allRow = document.createElement("label");
		allRow.style.cssText = "display:flex;gap:6px;align-items:center;padding:4px 0;border-bottom:1px solid #555;margin-bottom:4px;cursor:pointer";
		const allCb = document.createElement("input");
		allCb.type = "checkbox";
		allRow.appendChild(allCb);
		allRow.appendChild(document.createTextNode("All episodes in season"));
		root.appendChild(allRow);

		const list = document.createElement("div");
		list.style.cssText = "display:flex;flex-direction:column;gap:2px;max-height:26vh;overflow:auto;margin-bottom:8px";
		const boxes = [];
		episodeCache.forEach(ep => {
			const r = document.createElement("label");
			r.style.cssText = "display:flex;gap:6px;align-items:center;padding:2px 0;cursor:pointer";
			const cb = document.createElement("input");
			cb.type = "checkbox";
			cb.value = ep.id;
			cb.dataset.name = ep.name;
			cb.dataset.season = ep.seasonId;
			boxes.push(cb);
			r.appendChild(cb);
			r.appendChild(document.createTextNode(ep.name || ep.id));
			list.appendChild(r);
		});
		root.appendChild(list);
		allCb.onchange = () => boxes.forEach(b => b.checked = allCb.checked);

		const qRow = document.createElement("div");
		qRow.style.cssText = "display:flex;gap:6px;align-items:center;margin-bottom:8px";
		qRow.appendChild(document.createTextNode("Quality:"));
		const qSelect = document.createElement("select");
		qSelect.style.cssText = "flex:1;background:#222;color:#fff;border:1px solid #555;border-radius:4px;padding:2px";
		qSelect.disabled = true;
		qRow.appendChild(qSelect);
		root.appendChild(qRow);

		const pRow = document.createElement("div");
		pRow.style.cssText = "display:flex;gap:6px;align-items:center;margin-bottom:4px";
		const pLabel = document.createElement("span");
		pLabel.textContent = "Parallel:";
		const pSlider = document.createElement("input");
		pSlider.type = "range";
		pSlider.min = "1";
		pSlider.max = "16";
		pSlider.step = "1";
		pSlider.value = String(runtimeParallel);
		pSlider.style.cssText = "flex:1";
		const pVal = document.createElement("span");
		pVal.textContent = runtimeParallel;
		pVal.style.cssText = "width:24px;text-align:right";
		pRow.appendChild(pLabel);
		pRow.appendChild(pSlider);
		pRow.appendChild(pVal);
		root.appendChild(pRow);
		pSlider.oninput = () => {
			runtimeParallel = parseInt(pSlider.value);
			pVal.textContent = runtimeParallel;
			dbg("parallel set to", runtimeParallel);
		};

		const cRow = document.createElement("div");
		cRow.style.cssText = "display:flex;gap:6px;align-items:center;margin-bottom:8px";
		const cLabel = document.createElement("span");
		cLabel.textContent = "Chunk MB:";
		const cSel = document.createElement("select");
		cSel.style.cssText = "flex:1;background:#222;color:#fff;border:1px solid #555;border-radius:4px;padding:2px";
		[2,3,5,8,10,16,25].forEach(v => {
			const o = document.createElement("option");
			o.value = v;
			o.textContent = v;
			cSel.appendChild(o);
		});
		cSel.value = String(runtimeChunkMB);
		cRow.appendChild(cLabel);
		cRow.appendChild(cSel);
		root.appendChild(cRow);
		cSel.onchange = () => {
			runtimeChunkMB = parseInt(cSel.value);
			dbg("chunkMB set to", runtimeChunkMB);
		};

		const btn = document.createElement("button");
		btn.textContent = "Download selected";
		btn.style.cssText = "width:100%;padding:6px;background:#1e6fd9;color:#fff;border:none;border-radius:4px;cursor:pointer";
		root.appendChild(btn);

		const status = document.createElement("div");
		status.style.cssText = "margin-top:6px;font-size:11px;color:#aaa;text-align:center;min-height:14px";
		status.textContent = "loading qualities…";
		root.appendChild(status);

		const rowsWrap = document.createElement("div");
		rowsWrap.id = "bd-rows";
		rowsWrap.style.cssText = "margin-top:6px;display:flex;flex-direction:column;gap:6px;max-height:26vh;overflow:auto";
		root.appendChild(rowsWrap);

		document.body.appendChild(root);

		btn.onclick = async () => {
			const selected = boxes.filter(b => b.checked).map(b => {
				const ep = episodeCache.find(x => x.id === b.value);
				return ep || { id: b.value, name: b.dataset.name, seasonId: b.dataset.season };
			});
			if (!selected.length){ status.textContent = "No episodes selected"; return; }
			document.getElementById("bd-rows").replaceChildren();
			btn.disabled = true;
			btn.textContent = "Downloading…";
			await runBatch(selected, qSelect.value || "best", status, btn);
		};

		(async () => {
			for (let i = 0; i < Math.min(3, episodeCache.length); i++){
				const ep = episodeCache[i];
				try {
					const r = await fetchLinksForEpisode(filmInfo, ep);
					if (r && Object.keys(r.qualities).length){
						ep.data = r;
						const opts = ["best", ...Object.keys(r.qualities)];
						qSelect.replaceChildren(...opts.map(q => {
							const o = document.createElement("option");
							o.value = q;
							o.textContent = q;
							return o;
						}));
						qSelect.value = "best";
						qSelect.disabled = false;
						status.textContent = "qualities: " + Object.keys(r.qualities).join(", ");
						dbg("qualities:", opts);
						return;
					}
				} catch(e){ dbgErr("quality probe ep", ep.id, e); }
			}
			const o = document.createElement("option");
			o.value = "best";
			o.textContent = "best (auto)";
			qSelect.replaceChildren(o);
			qSelect.value = "best";
			qSelect.disabled = false;
			status.textContent = "qualities unavailable — using each episode's first";
			dbgWarn("quality probe failed; auto");
		})();
	}

	const start = () => buildControls();
	if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
	else start();

	function hideVK(){
		const el = document.getElementById("vk_groups");
		if (el) el.style.display = "none";
	}
}
