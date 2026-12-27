/* ======================================================================
   The rule for one YouTube link in the browser. The landing page and the
   app both import this file, so the two pages accept the same links.
   ====================================================================== */

/** A field that holds one YouTube link and nothing else. */
const YOUTUBE_LINK = /^(https?:\/\/)?((www|m|music)\.)?(youtube\.com\/(watch\?\S*v=|shorts\/|live\/|embed\/)|youtu\.be\/)[\w-]{6,}\S*$/i;

export const isYouTubeLink = (text) => YOUTUBE_LINK.test(String(text).trim());
