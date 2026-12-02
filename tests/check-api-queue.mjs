// Checks that changes to Watch Later go to YouTube one request at a time,
// that changes made in quick succession are sent together, and that a 409
// (YouTube still busy with the last change) is retried.
//
// Runs src/api.js in Node with a fake fetch. No browser or packages needed.
//
// Usage: node tests/check-api-queue.mjs

import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync("src/api.js", "utf8") + "\nthis.WatchLaterApi = WatchLaterApi;";

// A fake YouTube. Each test sets `respond` to decide the answer to a request.
let requests = [];
let inFlight = 0;
let mostInFlight = 0;
let respond = () => ({ status: 200, body: { status: "STATUS_SUCCEEDED" } });

async function fakeFetch(url, options) {
  const { actions } = JSON.parse(options.body);
  requests.push(actions);
  inFlight++;
  mostInFlight = Math.max(mostInFlight, inFlight);
  await new Promise(resolve => setTimeout(resolve, 20)); // YouTube takes a moment
  inFlight--;
  const { status, body } = respond(actions, requests.length);
  return { ok: status < 400, status, json: async () => body };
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
vm.runInContext(source, context, { filename: "src/api.js" });
const api = context.WatchLaterApi;

function reset(answer) {
  requests = [];
  inFlight = 0;
  mostInFlight = 0;
  respond = answer ?? (() => ({ status: 200, body: { status: "STATUS_SUCCEEDED" } }));
}

const ids = actions => actions.map(a => a.removedVideoId ?? a.addedVideoId);
const settle = promises => Promise.allSettled(promises).then(r => r.map(x => x.status));

const results = [];
function check(name, ok, detail) {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `\n      ${detail}`}`);
}

// 1. Five quick removes: the first goes alone, the other four wait and go together.
reset();
{
  const outcomes = await settle(["a", "b", "c", "d", "e"].map(id => api.removeVideos([id])));
  check("quick removes all succeed", outcomes.every(s => s === "fulfilled"), outcomes);
  check("never more than one request at once", mostInFlight === 1, `most at once: ${mostInFlight}`);
  check("waiting removes are sent together", JSON.stringify(requests.map(ids)) === '[["a"],["b","c","d","e"]]',
    JSON.stringify(requests.map(ids)));
}

// 2. A 409 is retried and then succeeds.
reset((actions, n) => n === 1
  ? { status: 409, body: { error: { code: 409, message: "The operation was aborted." } } }
  : { status: 200, body: { status: "STATUS_SUCCEEDED" } });
{
  const outcomes = await settle([api.removeVideos(["a"])]);
  check("409 is retried", requests.length === 2 && outcomes[0] === "fulfilled", `${requests.length} requests, ${outcomes}`);
}

// 3. A 409 that never clears gives up with a readable message.
reset(() => ({ status: 409, body: {} }));
{
  let message = "";
  await api.removeVideos(["a"]).catch(error => { message = error.message; });
  check("409 gives up after 3 retries", requests.length === 4, `${requests.length} requests`);
  check("409 message is readable", /still busy/.test(message), message);
}

// 4. When a combined request fails, each change is tried on its own, so one
//    bad video doesn't bring the others back.
reset(actions => ids(actions).includes("bad")
  ? { status: 400, body: { error: { message: "Invalid video." } } }
  : { status: 200, body: { status: "STATUS_SUCCEEDED" } });
{
  const outcomes = await settle(["a", "b", "bad", "c"].map(id => api.removeVideos([id])));
  check("one bad video only fails itself", JSON.stringify(outcomes) === '["fulfilled","fulfilled","rejected","fulfilled"]',
    JSON.stringify(outcomes));
}

// 5. A remove and an add of the same video never share a request, and keep their order.
reset();
{
  await settle([api.removeVideos(["a"]), api.removeVideos(["b"]), api.addVideos(["b"])]);
  const sent = requests.map(r => r.map(a => `${a.action === "ACTION_ADD_VIDEO" ? "add" : "remove"} ${ids([a])}`));
  check("remove and add of one video stay apart and in order",
    JSON.stringify(sent) === '[["remove a"],["remove b"],["add b"]]', JSON.stringify(sent));
}

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
process.exit(passed === results.length ? 0 : 1);
