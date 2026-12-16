# Emoji Kitchen watch

A weekly GitHub Action that emails you when Google adds, removes, or redraws
combos in Gboard's **Emoji Kitchen**.

Google publishes no changelog for Emoji Kitchen. The stickers are static PNGs on
`gstatic.com`, but Google does publish the list of valid pairs that powers the
"emoji kitchen" widget in Google Search:

```
https://www.google.com/logos/fnbx/emoji_kitchen/emoji_kitchen_pairs.<N>.pb
```

It is a small protobuf (about 260 KB) naming every supported emoji and every
valid pair. Google replaces it with a new version number every few months and
leaves the old ones online (v9 June 2025, v10 September 2025, v11 December
2025, v12 March 2026, v13 September 2026). This repo downloads the newest
version every week, diffs it against the previous week's snapshot at the combo
level, looks up the sticker image of every new combo, and sends a newsletter
shaped like this:

```
Summary: Since the 2026-06-05 snapshot, Google's Emoji Kitchen gained 616 combos,
dropped 4, and redrew 42 existing ones. It now offers 147,000 combos across 619
emoji. Newly supported emoji: 🦨 skunk. Sticker batch: 20260128. Source: Google's
pair list v13 (last modified Tue, 01 Sep 2026 19:30:00 GMT).

New combos (616)
  By emoji: 🦨 skunk (616).

  🦨 skunk (616)
    🦨 + 🃏 — skunk + black joker · batch 20260128
    🦨 + 🆒 — skunk + cool · batch 20260128
    …

Removed combos (4)
  By emoji: 👗 dress (4).

  👗 dress (4)
    👗 + 🌺 — dress + hibiscus · last seen in batch 20251029
    …

Redrawn combos (42)
  By emoji: 🌟 star2 (36); 6 other combos.

  🌟 star2 (36)
    🌟 + 🥑 — star2 + avocado · batch 20201001 → 20260429
    …
```

The HTML email shows a thumbnail of every new/redrawn sticker (the images are
served straight from Google). Nothing is sent when nothing changed.

Until November 2026 this repo diffed the `metadata.json` that
[emojikitchen.dev](https://emojikitchen.dev) hand-maintains. That file is
rebuilt by brute-force scanning sticker folders its maintainer knows about, and
it had silently missed three whole batches (July 2025, April 2026, July 2026:
about 4,100 combos and two emoji, 🐘 and 🫏). Google's own pair list has no such
gap, so the first run after switching reports that backlog as new.

## Files

| Path | What it is |
| --- | --- |
| `watch.py` | The script. Standard library only. `python watch.py` |
| `tests/test_watch.py` | Offline tests with a hand-built pair list: `python -m unittest discover -s tests` |
| `.github/workflows/watch.yml` | Weekly schedule + manual trigger; downloads, diffs, commits, notifies |
| `snapshot/combos.tsv` | Last known state: one line per combo (`date  left  right`, ~3 MB, sorted so each weekly commit is a readable diff). `date` is the gstatic folder holding the sticker; empty until it has been located |
| `snapshot/emoji.tsv` | Codepoint → name for every supported emoji (used to name combos that disappear) |
| `snapshot/meta.json` | When the snapshot last changed, its counts, the pair-list version it came from, and every sticker folder seen so far |
| `reports/YYYY-MM-DD.md` | Full, uncapped report for each run that had changes (permanent changelog): every new or redrawn sticker shown inline, side by side, with its emoji pair, names and batch as the tooltip; a second run with changes on the same day writes `YYYY-MM-DD-2.md` |
| `reports/index.json` | The list of reports, newest first, with their counts; rewritten by every run that writes a report. The search page loads it |
| `index.html`, `search.js` | The search page (see *Searching for one emoji*). Plain HTML and JavaScript, no build step. `.nojekyll` tells GitHub Pages to publish the files as they are |
| `tests/search.test.mjs` | Tests for the search page, run against the committed reports: `node --test tests/*.test.mjs` |
| `out/` | The newsletter for the current run (Markdown + HTML); not committed |

## Setup

1. Create a repo from these files. Private keeps the weekly schedule alive
   without attention; public is needed for the search page (see *Gotchas*).
2. Push. Go to **Actions → Emoji Kitchen watch → Run workflow**. The first run
   only records a baseline snapshot and commits it — no email yet. (A fresh
   baseline stores every combo without a sticker folder; folders are looked up
   for combos added from then on.)
3. Pick how you want to be notified (next section). Both can be on at once.

To test the notification path end to end, delete any one line from
`snapshot/combos.tsv`, commit, and run the workflow again: it will report that
combo as "new" and send the newsletter.

## How the email gets sent

### Option A — SMTP (any mailbox or provider)

The workflow uses [`dawidd6/action-send-mail`](https://github.com/dawidd6/action-send-mail),
which speaks plain SMTP, so it works with anything that gives you SMTP
credentials. The step is skipped automatically until you add the secrets
(**Settings → Secrets and variables → Actions**):

| Secret | Value |
| --- | --- |
| `SMTP_SERVER` | e.g. `smtp.gmail.com` |
| `SMTP_PORT` | optional, default `465` (implicit TLS). Use `587` for STARTTLS |
| `SMTP_USERNAME` | login, usually your address |
| `SMTP_PASSWORD` | password or app password |
| `MAIL_TO` | where to send (comma-separate several) |
| `MAIL_FROM` | optional, defaults to `SMTP_USERNAME` |

Which credentials to use:

- **Gmail / Google Workspace** — turn on 2-Step Verification, then create an
  [App Password](https://myaccount.google.com/apppasswords) and use it as
  `SMTP_PASSWORD`. Your normal password will not work.
- **Fastmail, iCloud, Proton (via Bridge), most others** — same idea: an
  app-specific password on port 465 or 587.
- **Transactional providers** (Brevo, Mailgun, SendGrid, Postmark, Resend, …) —
  all expose an SMTP relay with its own username/API key; their free tiers
  cover a weekly email many times over. This is the cleanest option if you
  don't want a personal mailbox's credentials in GitHub secrets.

The email is the HTML newsletter with inline thumbnails, plus the full Markdown
report attached in case a big batch lands (the inline list is capped at 100
items per section; change `--max-inline` in `watch.py` if you want more).

### Option B — let GitHub send the email (zero configuration)

The workflow also opens a GitHub **issue** containing the newsletter and assigns
it to you. GitHub emails assignees about new issues by default, so you get the
newsletter in your inbox with no SMTP setup at all, and the issues double as a
browsable changelog with the sticker images rendered inline.

- Works out of the box for a repo under your own account.
- For a repo in an organization, set a repository **variable**
  `ISSUE_ASSIGNEE` to your username.
- To turn this off, set the variable `OPEN_ISSUE` to `false`.
- Make sure email is enabled for *Participating and @mentions* in your
  [GitHub notification settings](https://github.com/settings/notifications)
  (it is by default).

### Option C — an email API instead of SMTP

If you'd rather use a provider's HTTP API, replace the SMTP step with a `curl`
call. For example, with a Resend API key in `RESEND_API_KEY` and a verified
sending domain:

```yaml
- name: Email the newsletter (Resend)
  if: steps.diff.outputs.changed == 'true'
  run: |
    jq -n --arg from "kitchen@yourdomain.example" --arg to "$MAIL_TO" \
          --arg subject "${{ steps.diff.outputs.subject }}" \
          --rawfile html out/newsletter.html \
          '{from:$from, to:[$to], subject:$subject, html:$html}' \
    | curl -sS -X POST https://api.resend.com/emails \
        -H "Authorization: Bearer $RESEND_API_KEY" -H "Content-Type: application/json" -d @-
  env:
    RESEND_API_KEY: ${{ secrets.RESEND_API_KEY }}
    MAIL_TO: ${{ secrets.MAIL_TO }}
```

Anything else that accepts a webhook — Slack, Discord, ntfy, a Zapier/Make
flow that forwards to email — can be wired in the same way, using
`out/newsletter.md` as the body.

## Searching for one emoji

A report lists every combo once, under the busier of its two emoji, and its
text only shows on hover. So the combos of one emoji, say 🦥, are scattered
over other emoji's headings, and the browser's find-in-page cannot see them.
`index.html` is a small search page for exactly that question:

- Pick a report (or all of them), then type a name (`sloth`, `pink heart`) or
  paste the emoji itself. The matching stickers appear as you type, with the
  emoji pair under each one and the names and batch on hover.
- A typed word is looked for anywhere in a combo's line, so `heart` finds
  several emoji; the page then offers those emoji as buttons, and choosing one
  narrows the search to exactly that emoji. Before you type anything it offers
  the emoji with the most combos.
- The address keeps the report and the search
  (`?report=2026-12-15&q=sloth`), so a search can be bookmarked or shared.

The page has no data of its own: it reads `reports/index.json` and the
Markdown reports and filters the stickers in them.

To publish it with GitHub Pages (free for a public repository):

1. **Settings → Pages → Build and deployment**: source *Deploy from a branch*,
   branch `main`, folder `/ (root)`. The page is then at
   `https://<you>.github.io/<repository>/`.
2. **Settings → Secrets and variables → Actions → Variables**: add
   `SEARCH_URL` with that address. Every report and newsletter from then on
   carries a "search this report" link. Without the variable there is no link.

Two things to know:

- The repository has to be public. On GitHub Pages the page reads the reports
  straight from the repository (`raw.githubusercontent.com`) rather than from
  the published site, because a commit pushed with the Actions token, which is
  how the weekly run commits a new report, does not republish the site. See
  *Gotchas* for what a public repository means for the weekly schedule.
- To try the page without publishing it, run `python -m http.server` in the
  repository and open `http://localhost:8000/`; it then reads the reports from
  the folder next to it.

## How the diff works

- **The pair list.** `watch.py` remembers the version number it last saw
  (`source_version` in `snapshot/meta.json`) and probes upward from it until
  three consecutive versions are missing, then uses the newest one found. The
  file is decoded without any protobuf library; the schema is three repeated
  messages: emoji (string + id), pairings (id + packed partner ids), and
  categories (name + first emoji id).
- A **combo** is an unordered pair of emoji codepoints. **New** = pair present
  now, absent last week. **Removed** = the reverse: Google took it out of the
  list, and in the cases checked so far the PNG disappears too.
- **Grouping.** Each section lists every combo once, grouped under the emoji
  with the most changes (greedily: the busiest emoji takes all its pairs, then
  the next), with a "By emoji" overview at the top. Pairs whose two emoji each
  have only one change are pooled under "Other combos". The newsletter
  spreads its 100-line cap over the groups (at most 10 lines per emoji) so one
  big batch does not hide the rest; the full report shows everything.
- **The full report** is a picture gallery rather than a list. Under each
  emoji's heading the stickers sit side by side (72 px each, `STICKER_PX` in
  `watch.py`) and wrap with the width of the page; hovering over one shows the
  line the newsletter prints for it (`🌟 + 🥑 — star2 + avocado · batch
  20201001 → 20260429`). Removed combos, and new ones whose image has not been
  located yet, have nothing to show and stay lines of text.
- The summary also calls out emoji that gained or lost Emoji Kitchen support
  entirely. New emoji are named from the Unicode database (`🐘` → `elephant`);
  names from the old emojikitchen.dev data are kept for everything else.
- **Sticker images.** The pair list says nothing about where a sticker lives.
  Google stores each one under one codepoint order (`u1f31f_u1f951.png`) in a
  folder named after its publish date, so for every *new* combo the script
  sends HEAD requests for both orders to each known folder, newest first, until
  one answers 200. Folders are remembered in `meta.json`; if a combo is in none
  of them, the script probes day-named folders between the newest known folder
  and today to discover the new one, then tries again. Combos whose image still
  cannot be found are listed without a thumbnail and retried the next week.
- **Redrawn** combos (Google republishing an existing sticker in a newer folder)
  are detected only when you ask for a **sweep**: run the workflow by hand with
  the `sweep` input set to one or more folders (`20260728,20260428`), or locally
  `python watch.py --sweep 20260728`. A sweep makes two HEAD requests per combo
  per folder (about 300,000 for the full catalogue), which is why it is not
  part of the weekly run. One folder takes about 7 minutes on a GitHub
  runner and three took 22 minutes against the job's 30-minute limit, so
  sweep at most two or three folders per run. The newsletter tells you when
  a new folder appeared, so you know when a sweep is worth running. The
  folders `20250728`, `20260428` and `20260728` were swept on 2026-11-02
  (23 redrawn combos).
- Google refreshes the pair list every three to six months, so most weeks the
  run finishes with "No changes" and sends nothing.

## Gotchas

- **Scheduled workflows in public repos are switched off after 60 days without
  repository activity.** Google's data can go quiet for longer than that, so
  keep this repo **private** (the rule doesn't apply there) or expect to
  re-enable the workflow occasionally. The search page needs a public repo, so
  publishing it means taking the second option. To make that hard to miss, a
  weekly run that commits nothing while the last commit is 45 or more days old
  opens a reminder issue, once per quiet stretch, with the date the schedule is
  due to lapse and what to do (set the variable `LAPSE_WARNING` to `false` to
  turn it off). Nothing is lost when the schedule does lapse: the next run
  compares against the last snapshot and reports everything since. The clock
  is deliberately not reset automatically: GitHub disabled the most widely
  used keep-alive action for a terms-of-service violation, which its author
  attributes to bypassing this rule.
- The pair-list URL is an undocumented static asset of the Google Search
  widget. It has been stable since at least 2023 (an unversioned
  `emoji_kitchen_pairs.pb` from July 2023 is still online), but if Google moves
  or renames it the run fails loudly ("No pair list found") rather than
  silently reporting "no changes". The pair list also trails the image server:
  the April 2026 stickers only appeared in it in September 2026.
- Cron runs in UTC and GitHub may delay it by some minutes on busy days; the
  exact hour doesn't matter here.
- The commit step needs push access to the default branch; if you protect the
  branch, allow the `github-actions[bot]` to bypass or push to a side branch.
- Issue bodies are limited to 65,536 characters, which is why the newsletter is
  capped at 100 combos per section and the full list lives in `reports/`; the
  "and N more" line links to that file on GitHub (the report is committed and
  pushed before the issue is opened).
- GitHub strips `loading="lazy"` from images in Markdown, so opening a report
  downloads every sticker in it at once. GitHub also only promises to render
  Markdown files that are "generally less than 2 MB". A report costs about
  210 bytes per sticker, so that is roughly 9,000 stickers in one run (the
  largest so far, 4,130, is 866 KB).
