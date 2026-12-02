// Checks the "Download list (CSV)" export: what we read from YouTube's
// playlist pages, and that the CSV is quoted so spreadsheets and other tools
// read it back exactly.
//
// Runs src/api.js and src/csv.js in Node with a fake YouTube. No browser or
// packages needed.
//
// Usage: node tests/check-csv.mjs

import fs from "node:fs";
import vm from "node:vm";

// Two pages of a made-up Watch Later list, shaped like YouTube's answers.
const renderer = (fields) => ({ playlistVideoRenderer: fields });
const PAGE_ONE = {
  contents: [
    renderer({
      videoId: "AAAAAAAAAAA",
      index: { simpleText: "1" },
      title: { runs: [{ text: 'Cats, dogs and "quotes"' }] },
      shortBylineText: { runs: [{ text: "Some Channel", navigationEndpoint: { browseEndpoint: { browseId: "UC1", canonicalBaseUrl: "/@somechannel" } } }] },
      lengthText: { simpleText: "1:02:03" },
      lengthSeconds: "3723",
      videoInfo: { runs: [{ text: "1.2M views" }, { text: " • " }, { text: "3 years ago" }] },
      isPlayable: true,
      thumbnailOverlays: [
        { thumbnailOverlayResumePlaybackRenderer: { percentDurationWatched: 42 } },
        { thumbnailOverlayTimeStatusRenderer: { style: "DEFAULT" } },
      ],
    }),
    renderer({
      videoId: "BBBBBBBBBBB",
      index: { simpleText: "2" },
      title: { runs: [{ text: "=HYPERLINK(\"http://example.com\")" }] },
      shortBylineText: { runs: [{ text: "Shorts Person", navigationEndpoint: { browseEndpoint: { browseId: "UC2" } } }] },
      lengthText: { simpleText: "0:45" },
      lengthSeconds: "45",
      videoInfo: { runs: [{ text: "10K views" }, { text: " • " }, { text: "2 days ago" }] },
      thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { style: "SHORTS" } }],
    }),
    { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: "next" } } } },
  ],
};
const PAGE_TWO = {
  onResponseReceivedActions: [{
    appendContinuationItemsAction: {
      continuationItems: [
        renderer({
          videoId: "CCCCCCCCCCC",
          index: { simpleText: "3" },
          title: { simpleText: "[Deleted video]" },
          isPlayable: false,
        }),
      ],
    },
  }],
};

async function fakeFetch(url, options) {
  const body = JSON.parse(options.body);
  const page = body.continuation === "next" ? PAGE_TWO : PAGE_ONE;
  return { ok: true, status: 200, json: async () => page };
}

const context = vm.createContext({
  window: { ytcfg: { get: () => undefined } },
  document: { cookie: "SAPISID=secret" },
  location: { origin: "https://www.youtube.com" },
  crypto: globalThis.crypto,
  TextEncoder,
  fetch: fakeFetch,
  setTimeout,
});
for (const file of ["src/api.js", "src/csv.js"]) {
  vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
}
vm.runInContext("this.WatchLaterApi = WatchLaterApi; this.WatchLaterCsv = WatchLaterCsv;", context);
const { WatchLaterApi, WatchLaterCsv } = context;

const results = [];
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `\n      got:      ${JSON.stringify(actual)}\n      expected: ${JSON.stringify(expected)}`}`);
}

const videos = await WatchLaterApi.fetchAllVideos();
const [normal, short, deleted] = videos.map(v => ({ ...v }));

check("reads every page", videos.length, 3);
check("normal video details", normal, {
  videoId: "AAAAAAAAAAA",
  title: 'Cats, dogs and "quotes"',
  percentWatched: 42,
  position: 1,
  channel: "Some Channel",
  channelUrl: "https://www.youtube.com/@somechannel",
  duration: "1:02:03",
  durationSeconds: 3723,
  views: "1.2M views",
  published: "3 years ago",
  type: "video",
  playable: true,
});
check("short: type and channel url from its id", [short.type, short.channelUrl], ["short", "https://www.youtube.com/channel/UC2"]);
check("deleted video: not playable, blanks for what's missing",
  [deleted.playable, deleted.channel, deleted.durationSeconds, deleted.views, deleted.published],
  [false, "", null, "", ""]);

const csv = WatchLaterCsv.fromVideos(videos);
const lines = csv.slice(1).split("\r\n");

check("starts with a UTF-8 byte order mark", csv.charCodeAt(0), 0xfeff);
check("header row", lines[0],
  "position,title,url,video_id,channel,channel_url,duration,duration_seconds,percent_watched,views,published,type,playable");
check("commas and quotes in a title are quoted",
  lines[1],
  '1,"Cats, dogs and ""quotes""",https://www.youtube.com/watch?v=AAAAAAAAAAA,AAAAAAAAAAA,Some Channel,https://www.youtube.com/@somechannel,1:02:03,3723,42,1.2M views,3 years ago,video,yes');
check("a title that looks like a formula gets a ' in front",
  lines[2].split(",")[1],
  `"'=HYPERLINK(""http://example.com"")"`);
check("deleted video row", lines[3],
  "3,[Deleted video],https://www.youtube.com/watch?v=CCCCCCCCCCC,CCCCCCCCCCC,,,,,0,,,video,no");
check("one row per video, ending with a line break", lines.length, 5);

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
process.exit(passed === results.length ? 0 : 1);
