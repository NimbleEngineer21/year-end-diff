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
    install:"No accessible repositories yet. If approval is pending, ask your organization admin to approve the installation.",
    access:"GitHub couldn’t confirm access. Check the app permissions and your organization’s SSO session.",
    large:"This beta supports up to 100 repositories across ten installations. Narrow the selection on GitHub or use the local skill.",
    busy:"GitHub is limiting requests. Please try again later.",
    expired:"That sign-in expired or was cancelled. Sign in again to start a fresh recap.",
    noData:"No PRs or matching commits were returned. GitHub may limit search coverage. Try the local skill for broader access.",
    empty:"No PRs opened or merged in the selected repositories in 2026. Check your selection or try your public recap.",
    connection:"The recap service couldn’t reach GitHub for sign-in. Please try again later.",
    redirect:"GitHub redirected the sign-in request. Please try again later.",
    format:"GitHub sent an unexpected sign-in response. Please try again later.",
    signin:"GitHub didn’t complete sign-in. Try signing in again in one tab.",
    installations:"We couldn’t list your GitHub App installations. Check your GitHub account and try again.",
    repositories:"We couldn’t list repositories for one of your installations. Check repository access for each account and sign in again.",
    search:"GitHub couldn’t complete the pull request search. Try again later or select fewer repositories.",
    timeout:"GitHub took too long to respond. Sign in again or select fewer repositories.",
    unavailable:"We couldn’t finish the recap. Sign in again or try the local guide."
  };
  const insights = $("insights");
  insights.checked = false;
  insights.disabled = false;
  const headingText = $("gate-heading").textContent;
  const introText = $("gate-copy").textContent;
  function selectStep(signingIn) {
    $("install").hidden = $("returning").hidden = signingIn;
    $("returning").setAttribute("aria-expanded",String(signingIn));
    $("signin-panel").hidden = !signingIn;
    $("gate-heading").textContent = signingIn ? "One step left." : headingText;
    $("gate-copy").textContent = signingIn ?
      "Step 2 of 2 · Sign in to read pull requests from the repositories you chose." : introText;
    insights.checked = false;
  }
  $("returning").onclick = () => { selectStep(true); insights.focus(); };
  $("change-repos").onclick = () => {
    if (starting) return;
    selectStep(false);
    $("install").focus();
  };
  let starting = false;
  $("sign-in").addEventListener("click", async event => {
    if (!insights.checked) return;
    event.preventDefault();
    if (starting) return;
    starting = insights.disabled = true;
    $("gate-status").textContent = "Opening GitHub…";
    try {
      const response = await fetch("/start", {method:"POST", cache:"no-store", redirect:"error",
        headers:{"Content-Type":"application/json"}, body:JSON.stringify({insights:true})});
      if (!response.ok) throw new Error();
      const target = new URL((await response.json()).location);
      if (target.origin !== "https://github.com" || target.pathname !== "/login/oauth/authorize") throw new Error();
      location.assign(target);
    } catch {
      starting = insights.disabled = false;
      failed("signin");
    }
  });
  function failed(reason) {
    selectStep(!["install","large","repositories"].includes(reason));
    $("gate-status").textContent = messages[reason] || messages.unavailable;
    insights.checked = false;
    $("gate-actions").hidden = false;
  }
  function clear() {
    setAutoplay(false);
    cards = [];
    publicRecap = null;
    answers.clear();
    stage.replaceChildren();
    player.hidden = true;
    insights.checked = false;
    $("coverage-info").open = false;
    $("scope").textContent = $("coverage").textContent = $("timing").textContent = "";
    $("coverage").hidden = true;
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
    $("gate-status").textContent = "Building your recap from selected repositories…";
    try {
      const response = await fetch("/api/recap", {method:"POST",cache:"no-store",redirect:"error",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({code,state})});
      const result = await response.json();
      $("warning").hidden = !result.revocationPending;
      if (!response.ok) return failed(result.error);
      if (!result.cards.length) {
        if (result.coverage) return failed("noData");
        return failed("empty");
      }
      if (result.coverage) {
        const {descriptions,commits,partial,prFallback} = result.coverage;
        $("coverage").hidden = false;
        const counts = descriptions + " PR description" + (descriptions === 1 ? "" : "s") + " and " +
          commits + " distinct commit message" + (commits === 1 ? "" : "s");
        $("coverage").textContent = (partial ? "Partial results. " : "") + "Checked " + counts + ". " +
          (prFallback ? "Includes commits from your PRs. " : "") +
          "Search covers indexed default branches. Missing credits don’t rule out AI use.";
      }
      $("scope").textContent = result.repositories + (result.repositories === 1 ? " selected repo" : " selected repos") +
        " · " + result.privateRepositories + " private" +
        (result.installations > 1 ? " across " + result.installations + " installations" : "") + ".";
      $("coverage-info").querySelector("summary").textContent = result.coverage?.partial ? "Partial results · See coverage" : "What’s included?";
      $("timing").textContent = (result.sampled ? "Timing covers " + (result.sampled < result.opened ? "the latest " : "") +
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
    selectStep(true);
  }
})();
