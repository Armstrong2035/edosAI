/* ======================================================================
   The connect pages: /connect/sign-in and /connect/allow. An assistant such
   as Claude sends the person here to connect to Edos (src/server/mcpRoutes.ts).

   Better Auth opens each page with a signed query. The page sends that
   query back as oauth_query, so that Better Auth goes on with the same
   request, and then opens the address in its answer: the next page, or the
   assistant again.
   ====================================================================== */

const main = document.getElementById("main");
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ic = (n, cls = "") => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
// Many server errors start in lower case. The page shows each one as a sentence.
const sentence = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);

/** The signed query of Better Auth: the whole query of the page, with no "?". */
const oauthQuery = location.search.slice(1);
const params = new URLSearchParams(oauthQuery);
const step = location.pathname.endsWith("/allow") ? "allow" : "sign-in";

async function call(path, options = {}) {
  const res = await fetch(path, {
    method: options.method || "POST",
    credentials: "same-origin",
    headers: options.body ? { "content-type": "application/json" } : {},
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = body.message || body.error_description || body.error || `${res.status} ${res.statusText}`;
    throw Object.assign(new Error(sentence(msg)), { code: body.code || "" });
  }
  return body;
}

/** Opens the next address that Better Auth gives: the allow page, or the assistant. */
function follow(answer) {
  if (!answer || typeof answer.url !== "string") throw new Error("Edos did not say where to go next. Start again from the assistant.");
  location.assign(answer.url);
}

function card(inner) {
  main.innerHTML = `<section class="card card-pad auth-card">${inner}</section>`;
}

function showProblem(text) {
  card(`<div class="auth-head"><h1>Connect to Edos</h1></div><p class="auth-note" role="alert">${esc(text)}</p>`);
}

/** The buttons of a form while it waits, so that a second click sends nothing. */
function busy(form, on) {
  for (const btn of form.querySelectorAll("button")) btn.disabled = on;
}

function showError(text) {
  const err = document.getElementById("cn-err");
  err.textContent = text;
  err.hidden = false;
}

function showSignIn(email = "") {
  card(`<div class="auth-head"><h1>Sign in to Edos</h1><p class="small muted">Then you allow the assistant to use your account.</p></div>
    <form class="auth-form" id="cn-form" novalidate>
      <div class="field"><label class="label" for="cn-email">Email</label><input class="input" id="cn-email" type="email" autocomplete="email" value="${esc(email)}" required></div>
      <div class="field"><label class="label" for="cn-pass">Password</label><input class="input" id="cn-pass" type="password" autocomplete="current-password" required></div>
      <p class="err" id="cn-err" role="alert" hidden></p>
      <button class="btn btn-primary btn-lg" type="submit">Sign in</button>
    </form>
    <p class="small muted">No account yet? <a href="/app#/signup" target="_blank" rel="noopener">Create one in Edos</a>, then sign in here.</p>`);
  const form = document.getElementById("cn-form");
  document.getElementById(email ? "cn-pass" : "cn-email").focus();
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const address = document.getElementById("cn-email").value.trim();
    const password = document.getElementById("cn-pass").value;
    if (!address.includes("@") || !password) return showError("Enter your email and your password.");
    busy(form, true);
    try {
      follow(await call("/api/auth/sign-in/email", { body: { email: address, password, oauth_query: oauthQuery } }));
    } catch (err) {
      busy(form, false);
      // Better Auth gives one error for a wrong password and for an email with no account, as the app explains.
      showError(err.code === "INVALID_EMAIL_OR_PASSWORD" ? "The email or the password is not correct." : err.message);
    }
  });
}

/** A person who is signed in already chooses this account or another one. */
function showSignedIn(me) {
  card(`<div class="auth-head"><h1>Connect to Edos</h1><p class="small muted">Signed in as ${esc(me.user.email)}</p></div>
    <form class="auth-form" id="cn-form">
      <p class="err" id="cn-err" role="alert" hidden></p>
      <button class="btn btn-primary btn-lg" type="submit">Continue</button>
      <button class="link" type="button" id="cn-other">Use another account</button>
    </form>`);
  const form = document.getElementById("cn-form");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    busy(form, true);
    try {
      follow(await call("/api/auth/oauth2/continue", { body: { selected: true, oauth_query: oauthQuery } }));
    } catch (err) {
      busy(form, false);
      showError(err.message);
    }
  });
  document.getElementById("cn-other").addEventListener("click", async () => {
    busy(form, true);
    try {
      await call("/api/auth/sign-out", { body: {} });
      showSignIn();
    } catch (err) {
      busy(form, false);
      showError(err.message);
    }
  });
}

/** The host that Edos sends the person back to. A client chooses its own name, so the page also shows the host. */
function returnHost() {
  try {
    return new URL(params.get("redirect_uri") || "").host;
  } catch {
    return "";
  }
}

async function showAllow(me) {
  let name = "An assistant";
  try {
    const client = await call(`/api/auth/oauth2/public-client?client_id=${encodeURIComponent(params.get("client_id") || "")}`, { method: "GET" });
    if (client.client_name) name = client.client_name;
  } catch (err) {
    return showProblem(`${err.message} Start again from the assistant.`);
  }
  const host = returnHost();
  card(`<div class="auth-head"><h1>Allow ${esc(name)} to use Edos?</h1><p class="small muted">Signed in as ${esc(me.user.email)}${host ? ` · returns to ${esc(host)}` : ""}</p></div>
    <ul class="connect-can">
      <li>${ic("check")}Read your talks, ideas and carousels</li>
      <li>${ic("check")}Add talks, change ideas and make carousels, with your credits</li>
    </ul>
    <form class="auth-form" id="cn-form">
      <p class="err" id="cn-err" role="alert" hidden></p>
      <button class="btn btn-primary btn-lg" type="submit">Allow</button>
      <button class="btn btn-lg" type="button" id="cn-deny">Cancel</button>
    </form>`);
  const form = document.getElementById("cn-form");
  const answer = async (accept) => {
    busy(form, true);
    try {
      follow(await call("/api/auth/oauth2/consent", { body: { accept, oauth_query: oauthQuery } }));
    } catch (err) {
      busy(form, false);
      showError(err.message);
    }
  };
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    void answer(true);
  });
  document.getElementById("cn-deny").addEventListener("click", () => void answer(false));
}

async function start() {
  if (!params.has("sig")) return showProblem("This page opens when an assistant connects to Edos. Start again from the assistant.");
  let me;
  try {
    me = await call("/api/me", { method: "GET" });
  } catch (err) {
    return showProblem(err.message);
  }
  if (step === "allow") return me.signedIn ? showAllow(me) : showSignIn();
  return me.signedIn ? showSignedIn(me) : showSignIn();
}

void start();
