// Turns the Watch Later list into a CSV file: one row per video, in playlist
// order. Spreadsheets open it, and it's easy to hand to an AI to sort through.
//
// Runs in the page's MAIN world next to api.js and content.js.

const WatchLaterCsv = (() => {
  const COLUMNS = [
    ["position", v => v.position],
    ["title", v => v.title],
    ["url", v => `https://www.youtube.com/watch?v=${v.videoId}`],
    ["video_id", v => v.videoId],
    ["channel", v => v.channel],
    ["channel_url", v => v.channelUrl],
    ["duration", v => v.duration],
    ["duration_seconds", v => v.durationSeconds],
    ["percent_watched", v => v.percentWatched],
    ["views", v => v.views],
    ["published", v => v.published],
    ["type", v => v.type],
    ["playable", v => (v.playable ? "yes" : "no")],
  ];

  function cell(value) {
    if (value === null || value === undefined) return "";
    let text = String(value);

    // Titles are written by whoever uploaded the video. A spreadsheet would
    // run one starting with "=" (or + - @) as a formula, so put a ' in front.
    if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = "'" + text;

    // Quote anything with a comma, quote mark or line break, and double the
    // quote marks inside.
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  function fromVideos(videos) {
    const rows = [COLUMNS.map(([name]) => name)];
    for (const video of videos) rows.push(COLUMNS.map(([, read]) => read(video)));
    // The byte order mark at the start tells Excel the file is UTF-8, so
    // titles in other alphabets and emoji come out right.
    return "﻿" + rows.map(row => row.map(cell).join(",")).join("\r\n") + "\r\n";
  }

  return { fromVideos };
})();
