"use strict";
(() => {
  const shell = document.querySelector(".private");
  const player = $("deck-player");
  const entry = $("private-entry");
  const path = location.pathname;
  const params = new URLSearchParams(location.search);
  history.replaceState(null, "", "/");
  $("source").textContent = "Private recap";
  $("start-demo").hidden = true;
  const messages = {
    install:"No accessible repositories yet. Install the app and select repositories, or check whether approval is pending.",
    access:"GitHub couldn’t confirm access. Check the app permissions and your organization’s SSO session.",
    large:"This beta supports up to 100 repositories across ten installations. Narrow the selection on GitHub or use the local skill.",
    busy:"GitHub is limiting requests. Please try again later.",
    expired:"That sign-in expired or was cancelled. Sign in again to start a fresh recap.",
    empty:"No PRs opened or merged in the selected repositories in 2026. Check your selection or try your public recap.",
    unavailable:"We couldn’t finish the recap. Check your connection and sign in again."
  };
  function failed(reason) {
    $("gate-status").textContent = messages[reason] || messages.unavailable;
    $("gate-actions").hidden = false;
  }
  function clear() {
    setAutoplay(false);
    cards = [];
    publicRecap = null;
    answers.clear();
    stage.replaceChildren();
    player.hidden = true;
    $("scope").textContent = "";
    $("private-result").hidden = true;
    entry.hidden = false;
    shell.classList.remove("ready");
  }
  $("clear").onclick = () => { clear(); location.replace("/"); };
  window.addEventListener("pagehide",clear);
  window.addEventListener("pageshow",event=>{ if (event.persisted) location.reload(); });
  async function finish() {
    const code = params.get("code"), state = params.get("state");
    params.delete("code");
    params.delete("state");
    if (!code || !state) return failed("expired");
    $("gate-actions").hidden = true;
    $("gate-status").textContent = "Counting PRs in your selected repositories…";
    try {
      const response = await fetch("/api/recap", {method:"POST",cache:"no-store",redirect:"error",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({code,state})});
      const result = await response.json();
      $("warning").hidden = !result.revocationPending;
      if (!response.ok) return failed(result.error);
      if (!result.cards.length) return failed("empty");
      $("scope").textContent = result.repositories + (result.repositories === 1 ? " selected repo" : " selected repos") +
        " · " + result.privateRepositories + " private. " +
        (result.sampled ? "Timing covers " + (result.sampled < result.opened ? "the latest " : "") +
          result.sampled + (result.sampled === 1 ? " PR." : " PRs.") : "");
      entry.hidden = true;
      $("private-result").hidden = player.hidden = false;
      shell.classList.add("ready");
      publicRecap = {year:result.year};
      setStory(result.cards,0);
      player.focus({preventScroll:true});
    } catch {
      clear();
      failed("unavailable");
    }
  }
  if (path === "/callback") finish();
  if (path === "/installed") {
    if (params.get("setup_action")==="request") return failed("install");
    $("gate-heading").textContent = "Ready to recap?";
    $("gate-copy").textContent = "Sign in to count your pull requests in the repositories you approved on GitHub.";
    $("install").hidden = true;
    const login = $("sign-in");
    login.className = "cta";
    $("returning").replaceChildren(login);
  }
})();
