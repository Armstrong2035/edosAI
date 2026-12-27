/**
 * The YouTube link rule of the browser, and the addresses that take a link or a try
 * from the landing page into the app. The landing page and the app import the same files.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const { isYouTubeLink } = await import("../public/youtubeLink.js");
const { appLinkFor, appLinkForTry } = await import("../public/landingHandoff.js");

test("the link rule accepts the links of one YouTube video", () => {
  for (const link of [
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com/watch?feature=share&v=dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ?t=42",
    "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
    "youtube.com/watch?v=dQw4w9WgXcQ",
    "  https://www.youtube.com/live/dQw4w9WgXcQ  ",
  ]) {
    assert.ok(isYouTubeLink(link), `the rule refuses ${link}`);
  }
});

test("the link rule refuses text that is not the link of one video", () => {
  for (const text of [
    "",
    "https://www.youtube.com/@somechannel",
    "https://www.youtube.com/playlist?list=PL1234567",
    "https://vimeo.com/123456789",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ and more words",
    "My talk was about growth",
  ]) {
    assert.ok(!isYouTubeLink(text), `the rule accepts ${JSON.stringify(text)}`);
  }
});

test("the address from the landing page opens Create account and carries the whole link", () => {
  const link = "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s";
  const address = new URL(appLinkFor(`  ${link} `), "https://edos.example");
  assert.equal(address.pathname, "/app");
  assert.equal(address.hash, "#/signup");
  assert.equal(address.searchParams.get("youtube"), link);
});

test("the address of a try opens Create account and carries the token of the try", () => {
  const address = new URL(appLinkForTry("abcDEF123_-abcDEF123_-abcDEF12"), "https://edos.example");
  assert.equal(address.pathname, "/app");
  assert.equal(address.hash, "#/signup");
  assert.equal(address.searchParams.get("try"), "abcDEF123_-abcDEF123_-abcDEF12");
});
