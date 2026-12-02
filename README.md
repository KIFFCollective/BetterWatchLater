<p align="center">
  <img src="icons/icon-128.png" alt="Better Watch Later icon: a clock with a tick" width="96" height="96">
</p>

<h1 align="center">Better Watch Later</h1>

<p align="center">
  <a href="https://addons.mozilla.org/firefox/addon/better-watch-later/"><img src="https://img.shields.io/amo/v/better-watch-later?label=firefox%20add-on&logo=firefoxbrowser" alt="Firefox add-on version"></a>
  <a href="https://addons.mozilla.org/firefox/addon/better-watch-later/"><img src="https://img.shields.io/amo/users/better-watch-later?logo=firefoxbrowser" alt="Firefox users"></a>
  <a href="https://github.com/KIFFCollective/BetterWatchLater/releases/latest"><img src="https://img.shields.io/github/v/release/KIFFCollective/BetterWatchLater?logo=github" alt="Latest release"></a>
  <a href="https://github.com/KIFFCollective/BetterWatchLater/actions/workflows/release.yml"><img src="https://img.shields.io/github/actions/workflow/status/KIFFCollective/BetterWatchLater/release.yml?label=release" alt="Release workflow status"></a>
  <a href="LICENSE.md"><img src="https://img.shields.io/github/license/KIFFCollective/BetterWatchLater" alt="License: GPL-3.0"></a>
</p>

<p align="center">
  <a href="https://addons.mozilla.org/firefox/addon/better-watch-later/"><img src="https://blog.mozilla.org/addons/files/2020/04/get-the-addon-fx-apr-2020.svg" alt="Get the add-on for Firefox" height="60"></a>
</p>

A small Chrome and Firefox extension that makes YouTube's Watch Later list easier to fill and manage.

## Why it exists

I have 4,900 to 5,000 videos on my Watch Later list on YouTube at all times. I want to manage it well, but YouTube's default UI was missing features I wanted. The worst part is that "Remove from Watch Later" is hidden behind a three-dot menu on every single video. We've been meaning to build this extension for many years, but never got round to it. 

Now it exists and we use it every day. That's Good!

## Features

- **One-click remove.** Every video gets a ✕ button. Click it and the video is gone, with an Undo button in case you slip.
- **Remove watched videos.** Scans the whole playlist (not just what's loaded on screen), finds videos you've watched past a percentage you choose (default 90%), shows you what it found and asks before removing anything. It downloads a backup list of those videos first, so nothing is lost for good.
- **Download the list.** Saves your whole Watch Later list (not just what's loaded on screen) as a CSV file: position, title, link, channel, length, how much you've watched, views, when it was published, whether it's a Short or live, and whether it can still be played. Open it in a spreadsheet, or give it to an AI to help you decide what to keep.
- **Shuffle.** Shows the loaded videos in random order. This only changes what you see; reload to get YouTube's order back.
- **One-click add.** Every video thumbnail on YouTube gets a small clock button in its top-right corner. Click it and the video is added to Watch Later, with an Undo button in case you slip. YouTube's own "Save to Watch Later" option is sometimes missing from a page or grid. This one is always in the same place.

The clock button appears on video thumbnails all over YouTube, while you're signed in: the home page, subscriptions, search, channel pages, playlists, history and the list next to the video you're watching. Everything else only appears on the Watch Later page (`youtube.com/playlist?list=WL`).

## Install

**Chrome, Edge, Brave:** open `chrome://extensions`, turn on Developer mode, click "Load unpacked" and pick this folder.

**Firefox (128 or newer):** install it from [addons.mozilla.org](https://addons.mozilla.org/firefox/addon/better-watch-later/). If nothing shows up on YouTube, check the extension's Permissions tab in `about:addons` and allow youtube.com.

To try out a local copy in Firefox instead, open `about:debugging#/runtime/this-firefox`, click "Load Temporary Add-on" and pick `manifest.json`. Temporary add-ons disappear when Firefox restarts.

## How it works

- `src/api.js` calls the same internal YouTube endpoints the website itself uses when you add or remove a video from the three-dot menu.
- `src/csv.js` turns the list into the CSV file for "Download list".
- `src/content.js` adds the ✕ buttons and the panel on the Watch Later page, adds the clock button to thumbnails everywhere else, and keeps up with YouTube's page changes.
- `src/styles.css` uses YouTube's own colours, so it follows light and dark mode.
- `icons/icon.svg` is the icon's source. Chrome can't use SVG icons, so the manifest points at PNG copies in `icons/`. If you change the SVG, export it again at 16, 32, 48, 96 and 128 pixels with the same file names.

These endpoints are not an official, documented API. If YouTube changes them, adding and removing videos may stop working until the extension is updated. When that happens you'll see an error message; it won't add or remove anything silently. If YouTube changes how its pages are built, the clock button may stop showing on some thumbnails until the extension is updated.

## Checks

Every pull request, and every push to `main`, runs these on GitHub. They publish nothing.

| Check | Run it yourself |
|---|---|
| JavaScript files parse and `manifest.json` is valid | `node tests/check-syntax.mjs` |
| Watch Later changes go one request at a time, are batched, and retry a 409 | `node tests/check-api-queue.mjs` |
| The CSV download reads every page of the list and quotes titles safely | `node tests/check-csv.mjs` |
| Clock button tests on a mock YouTube page, in Chrome and Firefox | `node tests/run.mjs chrome` or `firefox` |
| Trial build of the zip: nothing missing, nothing extra | `.github/scripts/build-zip.sh HEAD trial.zip`, then `node tests/check-zip.mjs trial.zip` |

You need Node 22 or newer. If the browser isn't on your PATH, set `BROWSER_PATH` to it, or use `node tests/run.mjs --serve` and open the address it prints.

The mock tests cover the clock button: signed out, clicks, Undo, refused saves, YouTube reusing thumbnails and the hover preview. They don't cover the ✕ buttons, "Remove watched…" or Shuffle. They also can't tell whether live YouTube still matches the mock, so try changes on youtube.com too.

## Release management

Releases are fully automated. You write the changelog entry and run one command. GitHub creates the release and submits it to addons.mozilla.org.

### Making a release

1. Make sure your changes are committed on `main`.
2. At the top of `CHANGELOG.md`, add an entry for the new version with a heading like `## [0.1.4] - 2026-12-01`. At the bottom, add its compare link, like the ones already there.
3. In Git Bash, run:

   ```
   .github/scripts/release.sh 0.1.4
   ```

   The script checks that you're on an up-to-date `main` with no stray changes, that the version is new and higher than the last one, and that the changelog has an entry and a link for it. It shows you the release notes and asks before doing anything. Only after you say yes does it set the version in `manifest.json`, commit, tag and push. If a check fails or you say no, it tells you so and changes nothing.

   To practise first, run `.github/scripts/release.sh --dry-run 0.1.4`. It runs the same checks, shows the notes and builds the zip the release would make, then stops without changing any files or pushing anything.
4. Watch the run under the **Actions** tab on GitHub. It does two things:
   - Creates a GitHub release with the changelog entry as notes and `better-watch-later-0.1.4.zip` attached. The zip only holds `manifest.json`, `src/`, `icons/` and `LICENSE.md`.
   - Submits that same zip to addons.mozilla.org as a new version, with the changelog entry as release notes. Mozilla then reviews it, which usually takes minutes to hours. Mozilla emails you when it is live.

Version numbers follow [Semantic Versioning](https://semver.org/). For a bug fix, bump the last number (0.1.3 → 0.1.4). For new features, bump the middle one (0.1.4 → 0.2.0).

### If something fails

- **The GitHub release failed.** Read the error in the Actions log. The usual causes are a missing changelog entry or a `manifest.json` version that doesn't match the tag. The script should catch both before you push.
- **The Mozilla submission failed.** The GitHub release is already done. If the log says the version already exists, Mozilla has it and there's nothing to do. If it says the keys are missing or invalid, see below. Otherwise, fix the cause and click **Re-run failed jobs** on the run.
- **You need to re-run a release for a tag that already exists.** Go to **Actions → Release → Run workflow**, keep the branch on `main` and enter the tag (for example `v0.1.3`). Only tick "Also submit to addons.mozilla.org" if Mozilla doesn't have that version yet.

To preview a version's release notes on your own machine, run `.github/scripts/changelog-section.sh 0.1.4`.

### Mozilla API keys

The Mozilla job signs in with an API key stored as two repository secrets, `AMO_JWT_ISSUER` and `AMO_JWT_SECRET`. Mozilla keys don't expire, but if they're revoked or lost:

1. Go to https://addons.mozilla.org/developers/addon/api/key/ and generate new credentials.
2. On GitHub, go to the repository's **Settings → Secrets and variables → Actions**. Set `AMO_JWT_ISSUER` to the "JWT issuer" value and `AMO_JWT_SECRET` to the "JWT secret" value.

### Things that must not change

- `browser_specific_settings.gecko.id` in `manifest.json` (`betterwatchlater@kiff-ii`). This is the add-on's permanent ID on addons.mozilla.org. It still says `kiff-ii` from the project's old name, and that is fine. If it changed, Mozilla would treat the upload as a different add-on, and existing users would stop getting updates.

## Built with AI

This extension was written by **Claude Opus 5.5**, an AI model made by [Anthropic](https://www.anthropic.com), working through **Claude Code**. We described the problem and the features we wanted, along with screenshots of the Watch Later page. Claude wrote the code and tested it against a mocked copy of the page. We edited the extension for suitability and tested it against the live YouTube API.

## License

[GNU General Public License v3.0](LICENSE.md).
