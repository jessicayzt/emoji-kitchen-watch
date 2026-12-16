// Tests for the search page (search.js + index.html).  Run:  node --test tests/*.test.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const S = createRequire(import.meta.url)(join(root, "search.js"));
const read = (path) => readFileSync(join(root, path), "utf8");
const report = (name) => S.parseReport(read(`reports/${name}.md`), name);

const SAMPLE = `# Emoji Kitchen changes — 2026-11-03

**Summary:** Since the 2026-09-20 snapshot, things changed.

## New combos (3)

**By emoji:** 🐘 elephant (2); 1 other combo.

### 🐘 elephant (2)

<p>
<img src="https://www.gstatic.com/android/keyboard/emojikitchen/20260728/u1f337/u1f337_u1f418.png" width="72" height="72" alt="🐘 + 🌷" title="🐘 + 🌷 — elephant + tulip · batch 20260728">
</p>

- 🐘 + 🥐 — elephant + croissant · sticker image not found yet

### Other combos (1)

<p>
<img src="https://example.test/a.png?x=1&amp;y=2" width="72" height="72" alt="🌟 + 🦥" title="🌟 + 🦥 — a &quot;b&quot; &amp; &lt;c&gt; + it&#x27;s · batch 20260728">
</p>

## Removed combos (1)

- 👍 + 🤷 — +1 + shrug · last seen in batch 20241023

## Redrawn combos (1)

<p>
<img src="https://www.gstatic.com/android/keyboard/emojikitchen/20260429/u1f31f/u1f31f_u1f9a5.png" width="72" height="72" alt="🌟 + 🦥" title="🌟 + 🦥 — star2 + sloth · batch 20201001 → 20260429">
</p>

---
Data: Google's own Emoji Kitchen pair list.
- not a combo: the footer is not part of any section
`;

test("parseReport reads stickers, image-less combos and the three kinds of change", () => {
  const { name, counts, items } = S.parseReport(SAMPLE, "2026-11-03");
  assert.equal(name, "2026-11-03");
  assert.deepEqual(counts, { New: 3, Removed: 1, Redrawn: 1 });
  assert.deepEqual(items.map((item) => item.kind), ["New", "New", "New", "Removed", "Redrawn"]);
  assert.deepEqual(items[0], {
    report: "2026-11-03", kind: "New", text: "🐘 + 🌷 — elephant + tulip · batch 20260728",
    src: "https://www.gstatic.com/android/keyboard/emojikitchen/20260728/u1f337/u1f337_u1f418.png",
    glyphs: ["🐘", "🌷"], names: ["elephant", "tulip"], hay: "🐘 + 🌷 — elephant + tulip · batch 20260728", keys: ["🐘", "🌷"],
  });
  assert.equal(items[1].src, ""); // not located yet: text only
  assert.deepEqual(items[1].names, ["elephant", "croissant"]);
  assert.equal(items[2].src, "https://example.test/a.png?x=1&y=2"); // HTML entities are undone
  assert.equal(items[2].text, "🌟 + 🦥 — a \"b\" & <c> + it's · batch 20260728");
  assert.deepEqual(items[3].names, ["+1", "shrug"]); // a name that starts with a plus sign
  assert.equal(items[4].text, "🌟 + 🦥 — star2 + sloth · batch 20201001 → 20260429");
  // an image address that is not https is not used (it would end up in a link)
  const odd = S.parseReport(SAMPLE.replace("https://example.test/a.png?x=1&amp;y=2", "javascript:alert(1)"), "x").items[2];
  assert.equal(odd.src, "");
  assert.equal(odd.text, "🌟 + 🦥 — a \"b\" & <c> + it's · batch 20260728");
});

test("every committed report parses to exactly the combos its headings announce", () => {
  const manifest = JSON.parse(read("reports/index.json")).reports;
  const files = readdirSync(join(root, "reports")).filter((file) => file.endsWith(".md"));
  assert.deepEqual(manifest.map((entry) => entry.file).sort(), files.sort()); // the list the page loads is complete
  for (const entry of manifest) {
    const { counts, items } = report(entry.file.replace(/\.md$/, ""));
    for (const [kind, key] of [["New", "new"], ["Removed", "removed"], ["Redrawn", "redrawn"]]) {
      const found = items.filter((item) => item.kind === kind).length;
      assert.equal(found, counts[kind] ?? 0, `${entry.file}: ${kind}`);
      assert.equal(entry[key], counts[kind] ?? 0, `${entry.file}: ${key} in index.json`);
    }
    assert.ok(items.every((item) => item.glyphs.length === 2 && item.names.length === 2), `${entry.file}: every line names two emoji`);
  }
});

test("searching the 2026-12-15 report for sloth finds its five combos, by name or by emoji", () => {
  const { items } = report("2026-12-15");
  const partners = (found) => found.map((item) => item.names.find((name) => name !== "sloth")).sort();
  const expected = ["airplane", "carousel horse", "game die", "motorway", "pray"];
  assert.deepEqual(partners(S.search(items, "sloth")), expected);
  assert.deepEqual(partners(S.search(items, "  SLOTH ")), expected);
  assert.deepEqual(partners(S.search(items, "🦥")), expected);
  assert.deepEqual(partners(S.search(items, "sloth die")), ["game die"]); // every word has to match
  assert.deepEqual(partners(S.search(items, "🦥 🎲")), ["game die"]);
  assert.equal(S.search(items, "").length, 2371);
  assert.equal(S.search(items, "no such emoji").length, 0);
  assert.equal(S.search(items, "20261020").length, 2371); // the batch is searchable too
});

test("a pasted emoji means exactly that emoji, with or without its variation selector", () => {
  const { items } = report("2026-11-02");
  const index = S.emojiIndex(items);
  const withHeart = S.search(items, "❤️", index);
  assert.ok(withHeart.length > 0);
  assert.ok(withHeart.every((item) => item.glyphs.includes("❤️")));
  assert.deepEqual(S.search(items, "\u2764", index), withHeart); // ❤ typed without U+FE0F
  // "heart" as a word is looser: it also finds pink heart, heartbeat, ...
  const loose = S.search(items, "heart", index);
  assert.ok(loose.length > withHeart.length);
  // 🙂‍↔️ contains other emoji as parts; an exact emoji never matches by being part of another
  const shaking = S.search(items, "🙂‍↔️", index);
  assert.equal(shaking.length, index.get(S.normalize("🙂‍↔️")).count);
  assert.ok(shaking.every((item) => item.glyphs.includes("🙂‍↔️")));
});

test("emojiIndex counts each emoji's combos, a self-combo once", () => {
  const { items } = report("2026-11-02");
  const index = S.emojiIndex(items);
  assert.equal(index.size, 621);
  assert.deepEqual(index.get("🦥"), { glyph: "🦥", name: "sloth", count: 15 });
  assert.equal(index.get("🫏").count, 611); // includes 🫏 + 🫏 once
  // 4,131 combos (4,130 new, 1 removed) under both of their emoji, minus the 6 that pair an emoji with itself
  assert.equal([...index.values()].reduce((sum, entry) => sum + entry.count, 0), 2 * 4131 - 6);
});

test("suggest offers the emoji whose name matches a one-word query, best match first", () => {
  const index = S.emojiIndex(report("2026-11-02").items);
  const hearts = S.suggest(index, "heart");
  assert.equal(hearts[0].name, "heart"); // the exact name leads
  assert.ok(hearts.length > 1 && hearts.length <= 12);
  assert.ok(hearts.every((entry) => entry.name.includes("heart")));
  assert.deepEqual(S.suggest(index, "sloth").map((entry) => entry.glyph), ["🦥"]);
  assert.deepEqual(S.suggest(index, "🦥"), []); // already narrowed to one emoji
  assert.deepEqual(S.suggest(index, "pink heart"), []); // only for a single word
  // nothing typed yet: the emoji with the most combos
  const busiest = S.suggest(index, "  ");
  assert.equal(busiest.length, 24);
  assert.deepEqual(busiest.slice(0, 2).map((entry) => [entry.glyph, entry.count]), [["🫏", 611], ["🐘", 610]]);
});

test("renderResults groups by kind, lazy-loads the stickers and escapes what it prints", () => {
  const { items } = S.parseReport(SAMPLE, "2026-11-03");
  const html = S.renderResults(items);
  assert.ok(html.startsWith("<h2>New <small>3</small></h2><div class=\"grid\"><figure>"));
  assert.ok(html.includes('<img src="https://www.gstatic.com/android/keyboard/emojikitchen/20260728/u1f337/u1f337_u1f418.png" width="96" height="96" '
    + 'loading="lazy" decoding="async" alt="🐘 + 🌷" title="🐘 + 🌷 — elephant + tulip · batch 20260728">'));
  assert.ok(html.includes("<figcaption>🐘 + 🌷</figcaption>"));
  assert.ok(html.includes('<ul class="plain"><li>🐘 + 🥐 — elephant + croissant · sticker image not found yet</li></ul>'));
  assert.ok(html.includes('href="https://example.test/a.png?x=1&amp;y=2"'));
  assert.ok(html.includes('title="🌟 + 🦥 — a &quot;b&quot; &amp; &lt;c&gt; + it&#x27;s · batch 20260728"'));
  assert.ok(!html.includes("<c>"));
  assert.ok(html.includes("<h2>Removed <small>1</small></h2><ul class=\"plain\"><li>👍 + 🤷 — +1 + shrug · last seen in batch 20241023</li></ul>"));
  assert.ok(html.includes("<h2>Redrawn <small>1</small></h2>"));
  assert.equal(S.renderResults([]), "");
  // several reports at once: the heading says which
  assert.ok(S.renderResults(items, { showReport: true }).startsWith("<h2>2026-11-03 · New <small>3</small></h2>"));
  // a long result is cut off (the status line says so)
  assert.equal((S.renderResults(items, { limit: 2 }).match(/<figure>|<li>/g) || []).length, 2);
});

test("status line and report labels", () => {
  assert.equal(S.statusText(5, 2371, "the 2026-12-15 report", "sloth"), "5 of 2,371 combos in the 2026-12-15 report match “sloth”.");
  assert.equal(S.statusText(5, 2371, "the 2026-12-15 report", "🦥", { glyph: "🦥", name: "sloth", count: 5 }),
    "5 of 2,371 combos in the 2026-12-15 report include 🦥 sloth.");
  assert.equal(S.statusText(0, 23, "the 2026-11-02-2 report", ""), "23 combos in the 2026-11-02-2 report. Type a name or paste an emoji, or pick one:");
  // more than the page draws at once
  assert.equal(S.statusText(4130, 6525, "all 3 reports", "a"),
    "4,130 of 6,525 combos in all 3 reports match “a”. Showing the first 2,000; narrow the search to see the rest.");
  assert.equal(S.reportLabel({ file: "2026-12-15.md", new: 2371, removed: 0, redrawn: 0 }), "2026-12-15 · 2,371 new");
  assert.equal(S.reportLabel({ file: "2026-11-02.md", new: 4130, removed: 1, redrawn: 0 }), "2026-11-02 · 4,130 new, 1 removed");
  assert.equal(S.reportLabel({ file: "2026-11-02-2.md", new: 0, removed: 0, redrawn: 23 }), "2026-11-02-2 · 23 redrawn");
});

test("on GitHub Pages the reports come from the repository, elsewhere from next to the page", () => {
  const pages = { hostname: "octocat.github.io", pathname: "/emoji-kitchen-watch/" };
  assert.deepEqual(S.githubSite(pages), { owner: "octocat", repo: "emoji-kitchen-watch" });
  assert.equal(S.dataBase(pages), "https://raw.githubusercontent.com/octocat/emoji-kitchen-watch/main/");
  assert.equal(S.dataBase({ hostname: "octocat.github.io", pathname: "/emoji-kitchen-watch/index.html" }),
    "https://raw.githubusercontent.com/octocat/emoji-kitchen-watch/main/");
  assert.equal(S.dataBase({ hostname: "localhost", pathname: "/" }), "");
  assert.equal(S.dataBase({ hostname: "octocat.github.io", pathname: "/" }), ""); // a user site: no repository in the address
  assert.equal(S.dataBase({ hostname: "octocat.github.io", pathname: "/index.html" }), "");
  assert.equal(S.dataBase({ hostname: "kitchen.example", pathname: "/" }, "https://example.test/data"), "https://example.test/data/");
});

// --------------------------------------------------------------------------- the page itself, with a stand-in DOM
function fakePage({ search = "", host = "localhost", path = "/", files = null } = {}) {
  const listeners = {};
  const element = (id) => ({
    id, value: "", innerHTML: "", textContent: "", hidden: false, href: "", focused: 0,
    addEventListener(type, fn) { listeners[`${id}:${type}`] = fn; },
    focus() { this.focused += 1; },
  });
  const elements = Object.fromEntries(["q", "report", "status", "chips", "results", "full"].map((id) => [id, element(id)]));
  const fetched = [];
  const win = {
    location: { hostname: host, pathname: path, search },
    history: { replaced: [], replaceState(_state, _title, url) { this.replaced.push(url); } },
    setTimeout: (fn) => { fn(); return 0; }, // no debounce in tests
    clearTimeout() {},
    async fetch(url) {
      fetched.push(url);
      const local = url.replace(/^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/main\//, "");
      try {
        const body = files ? files[local] : read(local);
        if (body === undefined) throw new Error("missing");
        return { ok: true, status: 200, text: async () => body };
      } catch {
        return { ok: false, status: 404, text: async () => "" };
      }
    },
  };
  const doc = {
    getElementById: (id) => elements[id],
    querySelector: () => ({ getAttribute: () => "" }), // <meta name="reports-base" content="">
  };
  const fire = (key, event) => listeners[key](event);
  return { doc, win, elements, fetched, fire };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("the page loads the newest report, searches as you type and narrows to an emoji on a click", async () => {
  const page = fakePage();
  await S.start(page.doc, page.win);
  const { q, report: select, status, chips, results, full } = page.elements;
  assert.deepEqual(page.fetched, ["reports/index.json", "reports/2026-12-15.md"]); // only the report that is shown
  assert.equal(select.value, "2026-12-15");
  assert.ok(select.innerHTML.startsWith('<option value="2026-12-15">2026-12-15 · 2,371 new</option><option value="2026-11-02-2">'));
  assert.ok(select.innerHTML.endsWith('<option value="all">All 3 reports</option>'));
  // nothing typed yet: no stickers, only the busiest emoji to pick from
  assert.equal(status.textContent, "2,371 combos in the 2026-12-15 report. Type a name or paste an emoji, or pick one:");
  assert.equal(results.innerHTML, "");
  assert.ok(chips.innerHTML.startsWith('<button type="button" data-q="🎲" title="Only combos with 🎲">🎲 game die <small>252</small></button>'));
  assert.equal((chips.innerHTML.match(/<button /g) || []).length, 24);
  assert.equal(page.win.history.replaced.at(-1), "?report=2026-12-15");
  assert.equal(full.href, "reports/2026-12-15.md");
  assert.equal(full.hidden, false);

  q.value = "sloth";
  page.fire("q:input");
  await settle();
  assert.equal(status.textContent, "5 of 2,371 combos in the 2026-12-15 report match “sloth”.");
  assert.equal((results.innerHTML.match(/<figure>/g) || []).length, 5);
  assert.ok(results.innerHTML.includes('title="🎲 + 🦥 — game die + sloth · batch 20261020"'));
  assert.ok(chips.innerHTML.includes('data-q="🦥"') && chips.innerHTML.includes("🦥 sloth <small>5</small>"));
  assert.equal(page.win.history.replaced.at(-1), "?report=2026-12-15&q=sloth");

  // "see" matches several emoji; clicking one of the offered buttons narrows the search to exactly that emoji
  q.value = "see";
  page.fire("q:input");
  await settle();
  assert.ok(chips.innerHTML.includes('data-q="🙈"'));
  page.fire("chips:click", { target: { closest: () => ({ getAttribute: () => "🙈" }) } });
  await settle();
  assert.equal(q.value, "🙈");
  assert.equal(q.focused, 1);
  // 78 of them sit under the report's own "🙈 see no evil" heading, 3 more under busier emoji
  assert.equal(status.textContent, "81 of 2,371 combos in the 2026-12-15 report include 🙈 see no evil.");
  assert.equal((results.innerHTML.match(/<figure>/g) || []).length, 81);
  assert.equal(chips.innerHTML, "");
  page.fire("chips:click", { target: { closest: () => null } }); // a click between the buttons does nothing
  assert.equal(q.value, "🙈");

  // a very broad search is cut off, and says so
  q.value = "a";
  page.fire("q:input");
  await settle();
  assert.ok(status.textContent.endsWith("match “a”. Showing the first 2,000; narrow the search to see the rest."));
  assert.equal((results.innerHTML.match(/<figure>/g) || []).length, 2000);

  // all reports at once
  q.value = "sloth";
  select.value = "all";
  page.fire("report:change");
  await settle();
  assert.equal(status.textContent, "20 of 6,525 combos in all 3 reports match “sloth”.");
  assert.ok(results.innerHTML.startsWith("<h2>2026-12-15 · New <small>5</small></h2>"));
  assert.ok(results.innerHTML.includes("<h2>2026-11-02 · New <small>15</small></h2>"));
  assert.equal(full.hidden, true);
  assert.equal(page.win.history.replaced.at(-1), "?report=all&q=sloth");
  assert.equal(page.fetched.length, 4); // the manifest and each report once
});

test("the address can name the report and the search; on GitHub Pages data comes from the repository", async () => {
  const page = fakePage({ search: "?report=2026-11-02&q=%F0%9F%A6%A5", host: "octocat.github.io", path: "/emoji-kitchen-watch/" });
  await S.start(page.doc, page.win);
  const { q, report: select, status, full } = page.elements;
  assert.deepEqual(page.fetched, [
    "https://raw.githubusercontent.com/octocat/emoji-kitchen-watch/main/reports/index.json",
    "https://raw.githubusercontent.com/octocat/emoji-kitchen-watch/main/reports/2026-11-02.md",
  ]);
  assert.equal(select.value, "2026-11-02");
  assert.equal(q.value, "🦥");
  assert.equal(status.textContent, "15 of 4,131 combos in the 2026-11-02 report include 🦥 sloth.");
  assert.equal(full.href, "https://github.com/octocat/emoji-kitchen-watch/blob/main/reports/2026-11-02.md");

  const unknown = fakePage({ search: "?report=1999-01-01" });
  await S.start(unknown.doc, unknown.win);
  assert.equal(unknown.elements.report.value, "2026-12-15"); // an unknown report falls back to the newest
  assert.deepEqual(unknown.fetched, ["reports/index.json", "reports/1999-01-01.md", "reports/2026-12-15.md"]);

  const odd = fakePage({ search: "?report=../watch.py%23" });
  await S.start(odd.doc, odd.win);
  assert.deepEqual(odd.fetched, ["reports/index.json", "reports/2026-12-15.md"]); // only report names are ever asked for
});

test("a link from a report that the list does not know yet still opens that report", async () => {
  const files = {
    "reports/index.json": '{"reports": [{"file": "2026-11-02-2.md", "new": 0, "removed": 0, "redrawn": 23}]}', // stale: written before 2026-11-03
    "reports/2026-11-02-2.md": read("reports/2026-11-02-2.md"),
    "reports/2026-11-03.md": SAMPLE,
  };
  const page = fakePage({ search: "?report=2026-11-03&q=elephant", files });
  await S.start(page.doc, page.win);
  const { report: select, status } = page.elements;
  assert.equal(select.value, "2026-11-03");
  assert.ok(select.innerHTML.startsWith('<option value="2026-11-03">2026-11-03 · 3 new, 1 removed, 1 redrawn</option><option value="2026-11-02-2">'));
  assert.equal(status.textContent, "2 of 5 combos in the 2026-11-03 report match “elephant”.");
  assert.deepEqual(page.fetched, ["reports/index.json", "reports/2026-11-03.md"]); // read once, not again for the search
});

test("the page says so when the reports cannot be loaded", async () => {
  const none = fakePage({ files: {} });
  await S.start(none.doc, none.win);
  assert.equal(none.elements.status.textContent, "Could not load the list of reports (reports/index.json: HTTP 404).");

  const empty = fakePage({ files: { "reports/index.json": '{"reports": []}' } });
  await S.start(empty.doc, empty.win);
  assert.equal(empty.elements.status.textContent, "There are no reports yet.");

  const files = { "reports/index.json": '{"reports": [{"file": "2026-11-03.md", "new": 3, "removed": 1, "redrawn": 1}]}' };
  const broken = fakePage({ files });
  await S.start(broken.doc, broken.win);
  assert.equal(broken.elements.status.textContent, "Could not load the report (reports/2026-11-03.md: HTTP 404).");
  assert.ok(!broken.elements.report.innerHTML.includes("All")); // one report: no "all reports" choice
  files["reports/2026-11-03.md"] = SAMPLE; // the report turns up: the next search tries again
  broken.fire("report:change");
  await settle();
  assert.equal(broken.elements.status.textContent, "5 combos in the 2026-11-03 report. Type a name or paste an emoji, or pick one:");
});

test("index.html provides everything search.js reaches for", () => {
  const html = read("index.html");
  for (const id of ["q", "report", "status", "chips", "results", "full"]) {
    assert.equal(html.split(`id="${id}"`).length - 1, 1, `exactly one element with id="${id}"`);
  }
  assert.ok(html.includes('<meta name="reports-base" content="">'));
  assert.ok(html.includes('<script src="search.js"></script>'));
});
