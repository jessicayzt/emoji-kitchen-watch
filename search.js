/* Emoji Kitchen changes: the logic of the search page (index.html loads this file).
 *
 * The page has no data of its own. It reads reports/index.json and the Markdown reports that watch.py
 * commits, and filters the stickers in them by emoji or by name. No build step, no dependencies.
 *
 * Tests: node --test tests/*.test.mjs
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api; // Node, for the tests
  } else {
    root.EmojiKitchenSearch = api;
  }
  if (typeof document !== "undefined") {
    const go = () => api.start(document, window);
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go);
    else go();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const BRANCH = "main"; // the branch the reports are committed to
  const LIMIT = 2000; // combos drawn at once; a longer result asks for a narrower search
  const SUGGESTIONS = 12; // emoji offered for a typed name
  const BUSIEST = 24; // emoji offered before anything is typed

  // The two line shapes watch.py writes into a report (tests/test_watch.py checks they still match):
  const STICKER = /^<img src="([^"]+)" width="\d+" height="\d+" alt="([^"]*)" title="([^"]*)">$/;
  const SECTION = /^## (New|Removed|Redrawn) combos \(([\d,]+)\)$/;

  const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;" };
  const ENTITIES = Object.fromEntries(Object.entries(ESCAPES).map(([char, entity]) => [entity, char]));

  function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, (char) => ESCAPES[char]);
  }

  function unescapeHtml(text) {
    return text.replace(/&(?:amp|lt|gt|quot|#x27);/g, (entity) => ENTITIES[entity]);
  }

  /** Lower case, and without the variation selector, so that a typed ❤ finds ❤️. */
  function normalize(text) {
    return text.toLowerCase().replace(/\ufe0f/g, "");
  }

  /** "🎲 + 🦥 — game die + sloth · batch 20261020" -> the two emoji and their names ([] when the line is not shaped like that). */
  function describe(text) {
    const dash = text.indexOf(" — ");
    if (dash >= 0) {
      const glyphs = text.slice(0, dash).split(" + ");
      const names = text.slice(dash + 3).split(" · ")[0].split(" + ");
      if (glyphs.length === 2 && names.length === 2) return { glyphs, names };
    }
    return { glyphs: [], names: [] };
  }

  /**
   * One Markdown report -> { name, counts: {New, Removed, Redrawn}, items }.
   * An item is one combo: { report, kind, text, src, glyphs, names, hay, keys }. `text` is the line the
   * report shows as a tooltip; `src` is the sticker image, "" for a combo that has none (removed, or not
   * located yet); `hay` and `keys` are what a search looks at.
   */
  function parseReport(markdown, name) {
    const items = [];
    const counts = {};
    let kind = null;
    for (const line of markdown.split("\n")) {
      const section = SECTION.exec(line);
      if (section) {
        kind = section[1];
        counts[kind] = Number(section[2].replace(/,/g, ""));
        continue;
      }
      if (line === "---") kind = null; // the footer follows
      if (!kind) continue;
      const sticker = STICKER.exec(line);
      let text;
      let src = "";
      if (sticker) {
        src = unescapeHtml(sticker[1]);
        if (!src.startsWith("https://")) src = ""; // it ends up in a link, so nothing but a web address
        text = unescapeHtml(sticker[3]);
      } else if (line.startsWith("- ") && !line.startsWith("- …")) {
        text = line.slice(2);
      } else {
        continue;
      }
      const { glyphs, names } = describe(text);
      items.push({ report: name, kind, text, src, glyphs, names, hay: normalize(text), keys: glyphs.map(normalize) });
    }
    return { name, counts, items };
  }

  /** Every emoji that appears in `items`: Map of normalized emoji -> { glyph, name, count }. */
  function emojiIndex(items) {
    const index = new Map();
    for (const item of items) {
      item.keys.forEach((key, i) => {
        if (i === 1 && key === item.keys[0]) return; // a combo of an emoji with itself counts once
        const entry = index.get(key) || { glyph: item.glyphs[i], name: item.names[i], count: 0 };
        entry.count += 1;
        index.set(key, entry);
      });
    }
    return index;
  }

  function terms(query) {
    return normalize(query).split(/\s+/).filter(Boolean);
  }

  /**
   * The combos that match every word of `query`. A word that is itself one of the emoji means "combos with
   * exactly this emoji" (🙂 does not find 🙂‍↔️); any other word is looked for anywhere in the combo's line,
   * so "sloth", "pink heart" and "20261020" all work.
   */
  function search(items, query, index) {
    const words = terms(query);
    if (!words.length) return items;
    const emoji = index || emojiIndex(items);
    return items.filter((item) => words.every((word) => (emoji.has(word) ? item.keys.includes(word) : item.hay.includes(word))));
  }

  /**
   * The emoji the page offers as buttons, each narrowing the search to exactly that emoji: before anything is
   * typed the ones with the most combos, for a one-word query the ones whose name contains it (best match first).
   */
  function suggest(index, query) {
    const words = terms(query);
    if (!words.length) {
      return [...index.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, BUSIEST);
    }
    if (words.length !== 1 || index.has(words[0])) return [];
    const word = words[0];
    const rank = (name) => {
      if (name === word) return 0;
      if (name.startsWith(word)) return 1;
      return name.split(" ").some((part) => part.startsWith(word)) ? 2 : 3;
    };
    return [...index.values()]
      .filter((entry) => normalize(entry.name).includes(word))
      .sort((a, b) => rank(normalize(a.name)) - rank(normalize(b.name)) || b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, SUGGESTIONS);
  }

  function count(n) {
    return n.toLocaleString("en-US");
  }

  /** The line above the results. `emoji` is the index entry when the query is exactly one emoji. */
  function statusText(found, total, scope, query, emoji, limit = LIMIT) {
    if (!query) return `${count(total)} combos in ${scope}. Type a name or paste an emoji, or pick one:`;
    let text = emoji
      ? `${count(found)} of ${count(total)} combos in ${scope} include ${emoji.glyph} ${emoji.name}.`
      : `${count(found)} of ${count(total)} combos in ${scope} match “${query}”.`;
    if (found > limit) text += ` Showing the first ${count(limit)}; narrow the search to see the rest.`;
    return text;
  }

  /** "2026-12-15 · 2,371 new" for the report menu. */
  function reportLabel(report) {
    const parts = ["new", "removed", "redrawn"].filter((kind) => report[kind]).map((kind) => `${count(report[kind])} ${kind}`);
    return report.file.replace(/\.md$/, "") + (parts.length ? " · " + parts.join(", ") : "");
  }

  function renderChips(suggestions) {
    return suggestions
      .map((entry) => `<button type="button" data-q="${escapeHtml(entry.glyph)}" title="Only combos with ${escapeHtml(entry.glyph)}">`
        + `${escapeHtml(entry.glyph)} ${escapeHtml(entry.name)} <small>${count(entry.count)}</small></button>`)
      .join("");
  }

  /** The matching combos as HTML: one heading per kind of change (per report too when several are searched), stickers first, then the combos without an image. */
  function renderResults(items, { limit = LIMIT, showReport = false } = {}) {
    const groups = new Map();
    for (const item of items.slice(0, limit)) {
      const title = (showReport ? item.report + " · " : "") + item.kind;
      if (!groups.has(title)) groups.set(title, { stickers: [], plain: [] });
      const group = groups.get(title);
      if (item.src) {
        const pair = item.glyphs.join(" + ");
        group.stickers.push(
          `<figure><a href="${escapeHtml(item.src)}" target="_blank" rel="noopener">`
          + `<img src="${escapeHtml(item.src)}" width="96" height="96" loading="lazy" decoding="async" alt="${escapeHtml(pair)}" title="${escapeHtml(item.text)}">`
          + `</a><figcaption>${escapeHtml(pair)}</figcaption></figure>`,
        );
      } else {
        group.plain.push(`<li>${escapeHtml(item.text)}</li>`);
      }
    }
    let html = "";
    for (const [title, group] of groups) {
      html += `<h2>${escapeHtml(title)} <small>${count(group.stickers.length + group.plain.length)}</small></h2>`;
      if (group.stickers.length) html += `<div class="grid">${group.stickers.join("")}</div>`;
      if (group.plain.length) html += `<ul class="plain">${group.plain.join("")}</ul>`;
    }
    return html;
  }

  /** { owner, repo } when the page is served from GitHub Pages' own address (owner.github.io/repo/), else null. */
  function githubSite(location) {
    const host = /^([^.]+)\.github\.io$/.exec(location.hostname || "");
    const repo = (location.pathname || "").split("/").filter(Boolean)[0];
    return host && repo && !repo.includes(".") ? { owner: host[1], repo } : null;
  }

  /**
   * The address the reports are read from, ending in "/" ("" = next to this page).
   *
   * On GitHub Pages the reports are read from the repository itself, not from the published site: the weekly
   * run commits a new report with the Actions token, and such a commit does not republish the site, so the
   * site's own copy of reports/ would be out of date. Anywhere else (a local preview, a custom domain) they
   * are read from next to the page, unless index.html names another place in <meta name="reports-base">.
   */
  function dataBase(location, override) {
    if (override) return override.replace(/\/*$/, "/");
    const site = githubSite(location);
    return site ? `https://raw.githubusercontent.com/${site.owner}/${site.repo}/${BRANCH}/` : "";
  }

  async function start(doc, win) {
    const el = (id) => doc.getElementById(id);
    const input = el("q");
    const select = el("report");
    const status = el("status");
    const chips = el("chips");
    const results = el("results");
    const full = el("full");
    const meta = doc.querySelector('meta[name="reports-base"]');
    const site = githubSite(win.location);
    const base = dataBase(win.location, meta && meta.getAttribute("content"));

    const fetchText = async (path) => {
      const response = await win.fetch(base + path);
      if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
      return response.text();
    };

    let reports;
    try {
      reports = JSON.parse(await fetchText("reports/index.json")).reports;
    } catch (error) {
      status.textContent = `Could not load the list of reports (${error.message}).`;
      return;
    }
    if (!reports.length) {
      status.textContent = "There are no reports yet.";
      return;
    }

    const stem = (report) => report.file.replace(/\.md$/, "");
    const loading = new Map(); // file -> promise of the parsed report
    const params = new URLSearchParams(win.location.search);
    const wanted = params.get("report");
    if (wanted && /^\d{4}-\d{2}-\d{2}(-\d+)?$/.test(wanted) && !reports.some((report) => stem(report) === wanted)) {
      // A link from a brand-new report can get here before the list of reports has caught up
      // (raw.githubusercontent.com keeps files for a few minutes): try the report itself.
      try {
        const parsed = parseReport(await fetchText(`reports/${wanted}.md`), wanted);
        const { New = 0, Removed = 0, Redrawn = 0 } = parsed.counts;
        reports.unshift({ file: `${wanted}.md`, new: New, removed: Removed, redrawn: Redrawn });
        loading.set(`${wanted}.md`, Promise.resolve(parsed));
      } catch {
        // no such report: the newest one is shown instead
      }
    }
    select.innerHTML = reports.map((report) => `<option value="${escapeHtml(stem(report))}">${escapeHtml(reportLabel(report))}</option>`).join("")
      + (reports.length > 1 ? `<option value="all">All ${count(reports.length)} reports</option>` : "");
    const known = reports.some((report) => stem(report) === wanted) || (wanted === "all" && reports.length > 1);
    select.value = known ? wanted : stem(reports[0]);
    input.value = params.get("q") || "";

    const load = (report) => {
      if (!loading.has(report.file)) {
        loading.set(report.file, fetchText("reports/" + report.file).then(
          (markdown) => parseReport(markdown, stem(report)),
          (error) => {
            loading.delete(report.file); // so the next search tries again
            throw error;
          },
        ));
      }
      return loading.get(report.file);
    };

    let latest = 0;
    async function update() {
      const run = ++latest;
      const scope = select.value;
      const query = input.value.trim();
      const chosen = scope === "all" ? reports : reports.filter((report) => stem(report) === scope);
      let parsed;
      try {
        parsed = await Promise.all(chosen.map(load));
      } catch (error) {
        if (run === latest) status.textContent = `Could not load the report (${error.message}).`;
        return;
      }
      if (run !== latest) return; // a newer search has taken over

      const items = parsed.flatMap((report) => report.items);
      const index = emojiIndex(items);
      const words = terms(query);
      const found = query ? search(items, query, index) : []; // nothing typed: only the buttons, the report itself shows everything
      status.textContent = statusText(found.length, items.length, scope === "all" ? `all ${count(reports.length)} reports` : `the ${scope} report`,
        query, words.length === 1 ? index.get(words[0]) : undefined);
      chips.innerHTML = renderChips(suggest(index, query));
      results.innerHTML = renderResults(found, { showReport: scope === "all" });

      full.hidden = chosen.length !== 1;
      if (chosen.length === 1) {
        const file = "reports/" + chosen[0].file;
        full.href = site ? `https://github.com/${site.owner}/${site.repo}/blob/${BRANCH}/${file}` : base + file;
      }
      const address = new URLSearchParams({ report: scope });
      if (query) address.set("q", query);
      try {
        win.history.replaceState(null, "", "?" + address.toString()); // so the address can be shared or bookmarked
      } catch {
        // some embeddings forbid it; the search itself does not depend on it
      }
    }

    let timer;
    input.addEventListener("input", () => {
      win.clearTimeout(timer);
      timer = win.setTimeout(update, 120);
    });
    select.addEventListener("change", update);
    chips.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-q]");
      if (!button) return;
      input.value = button.getAttribute("data-q");
      input.focus();
      update();
    });
    await update();
  }

  return {
    BRANCH, LIMIT, STICKER, SECTION,
    escapeHtml, unescapeHtml, normalize, describe, parseReport, emojiIndex, search, suggest,
    statusText, reportLabel, renderChips, renderResults, githubSite, dataBase, start,
  };
});
