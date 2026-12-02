// Talks to YouTube's internal "InnerTube" API, which is what youtube.com itself
// calls when you click "Remove from Watch Later" in the three-dot menu.
//
// This file runs in the page's MAIN world (see manifest.json) so it can read
// window.ytcfg, where YouTube keeps the client info every request needs.

const WatchLaterApi = (() => {
  const PLAYLIST_ID = "WL";

  function config(key) {
    return window.ytcfg?.get?.(key) ?? window.ytcfg?.data_?.[key];
  }

  function readCookie(name) {
    const match = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return match ? decodeURIComponent(match[1]) : null;
  }

  async function sha1Hex(text) {
    const hash = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
    return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, "0")).join("");
  }

  // YouTube checks a request belongs to your signed-in session by asking for a
  // hash of "timestamp + secret cookie + origin". The website builds the same
  // header; we are just doing it ourselves.
  async function buildAuthHeader() {
    const timestamp = Math.floor(Date.now() / 1000);
    const schemes = [
      ["SAPISIDHASH", readCookie("SAPISID") ?? readCookie("__Secure-3PAPISID")],
      ["SAPISID1PHASH", readCookie("__Secure-1PAPISID")],
      ["SAPISID3PHASH", readCookie("__Secure-3PAPISID")],
    ];

    const parts = [];
    for (const [scheme, secret] of schemes) {
      if (!secret) continue;
      const hash = await sha1Hex(`${timestamp} ${secret} ${location.origin}`);
      parts.push(`${scheme} ${timestamp}_${hash}`);
    }

    if (parts.length === 0) throw new Error("You don't seem to be signed in to YouTube.");
    return parts.join(" ");
  }

  async function post(endpoint, body) {
    const headers = {
      "Content-Type": "application/json",
      "Authorization": await buildAuthHeader(),
      "X-Origin": location.origin,
      "X-Goog-AuthUser": String(config("SESSION_INDEX") ?? 0),
      "X-Goog-Visitor-Id": config("VISITOR_DATA") ?? "",
      "X-Youtube-Client-Name": String(config("INNERTUBE_CONTEXT_CLIENT_NAME") ?? 1),
      "X-Youtube-Client-Version": config("INNERTUBE_CONTEXT_CLIENT_VERSION") ?? "",
    };

    // Set when you're using a Brand Account rather than your personal channel.
    const delegatedSession = config("DELEGATED_SESSION_ID");
    if (delegatedSession) headers["X-Goog-PageId"] = delegatedSession;

    const response = await fetch(`/youtubei/v1/${endpoint}?prettyPrint=false`, {
      method: "POST",
      credentials: "include",
      headers,
      body: JSON.stringify({ context: config("INNERTUBE_CONTEXT"), ...body }),
    });

    if (!response.ok) throw await errorFrom(response, endpoint);
    return response.json();
  }

  // YouTube explains most refusals in a JSON body, for example
  // { error: { code: 400, message: "Maximum playlist size exceeded.", ... } }.
  // We spot the ones we have a better message for and tag them with a code
  // so the page can react (content.js checks error.code).
  async function errorFrom(response, endpoint) {
    let message = "";
    try {
      message = (await response.json())?.error?.message ?? "";
    } catch {
      // Not JSON. Fall back to the status number.
    }

    let error;
    if (/maximum playlist size/i.test(message)) {
      error = new Error("your Watch Later list is full. Remove some videos to make room.");
      error.code = "playlist-full";
    } else if (response.status === 409) {
      // YouTube is still busy with an earlier change to the same playlist.
      error = new Error("YouTube was still busy with your last change. Try again in a moment.");
    } else {
      error = new Error(message
        ? `YouTube answered ${response.status}: ${message}`
        : `YouTube answered ${response.status} to ${endpoint}.`);
    }
    error.status = response.status;
    return error;
  }

  // ---------- Changes to Watch Later, one request at a time ----------
  //
  // YouTube answers 409 (conflict) when a change to a playlist arrives while
  // an earlier change to it is still being made. That happens as soon as you
  // click remove on a few videos in quick succession.
  //
  // So every change waits in one queue and only one request is ever on its
  // way. Changes that pile up while a request is out are sent together in
  // the next one, so clicking fast is no slower than clicking slowly. If
  // YouTube still answers 409, we wait a little and try again.

  const MAX_ACTIONS_PER_REQUEST = 50;
  const RETRY_DELAYS_MS = [500, 1000, 2000];

  const pendingChanges = []; // { actions, resolve, reject }
  let sendingChanges = false;

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function editWatchLater(actions) {
    return new Promise((resolve, reject) => {
      pendingChanges.push({ actions, resolve, reject });
      if (!sendingChanges) sendPendingChanges();
    });
  }

  function videoIdOf(action) {
    return action.removedVideoId ?? action.addedVideoId;
  }

  // Takes changes from the front of the queue to send together. It stops
  // before a change to a video that's already in the batch, so a remove and
  // its undo always go in separate requests, in the order they were made.
  function takeBatch() {
    const batch = [pendingChanges.shift()];
    const videoIds = new Set(batch[0].actions.map(videoIdOf));
    let size = batch[0].actions.length;

    while (pendingChanges.length > 0) {
      const next = pendingChanges[0];
      if (size + next.actions.length > MAX_ACTIONS_PER_REQUEST) break;
      if (next.actions.some(action => videoIds.has(videoIdOf(action)))) break;

      batch.push(pendingChanges.shift());
      next.actions.forEach(action => videoIds.add(videoIdOf(action)));
      size += next.actions.length;
    }
    return batch;
  }

  async function sendPendingChanges() {
    sendingChanges = true;

    while (pendingChanges.length > 0) {
      const batch = takeBatch();
      try {
        await sendWithRetry(batch.flatMap(change => change.actions));
        batch.forEach(change => change.resolve());
        continue;
      } catch (error) {
        if (batch.length === 1) {
          batch[0].reject(error);
          continue;
        }
      }

      // The combined request failed. One bad video shouldn't bring back every
      // other video you removed with it, so send each change on its own.
      for (const change of batch) {
        try {
          await sendWithRetry(change.actions);
          change.resolve();
        } catch (error) {
          change.reject(error);
        }
      }
    }

    sendingChanges = false;
  }

  async function sendWithRetry(actions) {
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await post("browse/edit_playlist", { playlistId: PLAYLIST_ID, actions });
        if (result.status !== "STATUS_SUCCEEDED") {
          throw new Error("YouTube didn't confirm the change.");
        }
        return;
      } catch (error) {
        if (error.status !== 409 || attempt >= RETRY_DELAYS_MS.length) throw error;
        await sleep(RETRY_DELAYS_MS[attempt]);
      }
    }
  }

  function removeVideos(videoIds) {
    return editWatchLater(videoIds.map(id => ({
      action: "ACTION_REMOVE_VIDEO_BY_VIDEO_ID",
      removedVideoId: id,
    })));
  }

  function addVideos(videoIds) {
    return editWatchLater(videoIds.map(id => ({
      action: "ACTION_ADD_VIDEO",
      addedVideoId: id,
    })));
  }

  // Visits every property in a JSON tree. If visit() returns true for a
  // property, we don't look inside it.
  //
  // YouTube's response shapes move around a lot, so rather than hard-coding
  // "contents.twoColumnBrowseResultsRenderer.tabs[0]..." we just look for the
  // pieces we care about wherever they are.
  function walk(node, visit) {
    if (node === null || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node)) {
      const handled = visit(key, value);
      if (!handled) walk(value, visit);
    }
  }

  // YouTube writes text either as { simpleText } or as { runs: [{ text }] }.
  function textOf(node) {
    return node?.simpleText ?? node?.runs?.map(run => run.text).join("") ?? "";
  }

  // Everything we can tell about a video from the playlist itself, without
  // fetching each video's own page. Text such as "1.2M views" and
  // "3 years ago" is in your YouTube language, exactly as the page shows it.
  function toVideo(renderer, fallbackPosition) {
    let percentWatched = 0;
    let badge = "";
    walk(renderer, (key, value) => {
      if (key === "percentDurationWatched") percentWatched = value;
      if (key === "thumbnailOverlayTimeStatusRenderer") badge = value.style ?? "";
      return false;
    });

    const byline = renderer.shortBylineText?.runs?.[0];
    const channelPath = byline?.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl;
    const channelId = byline?.navigationEndpoint?.browseEndpoint?.browseId;

    // "1.2M views • 3 years ago"
    const [views = "", ...published] = textOf(renderer.videoInfo).split(" • ");

    let type = "video";
    if (badge === "SHORTS" || renderer.navigationEndpoint?.reelWatchEndpoint) type = "short";
    else if (badge === "UPCOMING" || renderer.upcomingEventData) type = "upcoming";
    else if (badge === "LIVE") type = "live";

    const seconds = Number(renderer.lengthSeconds);
    return {
      videoId: renderer.videoId,
      title: textOf(renderer.title) || "(untitled)",
      percentWatched,
      position: Number(textOf(renderer.index)) || fallbackPosition,
      channel: byline?.text ?? "",
      channelUrl: channelPath ? `https://www.youtube.com${channelPath}`
        : channelId ? `https://www.youtube.com/channel/${channelId}` : "",
      duration: textOf(renderer.lengthText),
      durationSeconds: Number.isFinite(seconds) && renderer.lengthSeconds !== undefined ? seconds : null,
      views,
      published: published.join(" • "),
      type,
      // Private and deleted videos stay on the list but can't be played.
      playable: renderer.isPlayable !== false,
    };
  }

  // The whole playlist, not just what's scrolled into view. YouTube hands it
  // out ~100 videos at a time, with a "continuation" token for the next page.
  async function fetchAllVideos(onProgress) {
    const videos = [];
    const seenTokens = new Set();
    let page = await post("browse", { browseId: "VL" + PLAYLIST_ID });

    while (page) {
      let nextToken = null;

      walk(page, (key, value) => {
        if (key === "playlistVideoRenderer") {
          videos.push(toVideo(value, videos.length + 1));
          return true;
        }
        if (key === "continuationCommand") {
          nextToken = value.token;
          return true;
        }
        return false;
      });

      onProgress?.(videos.length);

      // Guard against looping forever if YouTube hands back a token we've used.
      if (!nextToken || seenTokens.has(nextToken)) break;
      seenTokens.add(nextToken);
      page = await post("browse", { continuation: nextToken });
    }

    return videos;
  }

  return { removeVideos, addVideos, fetchAllVideos };
})();
