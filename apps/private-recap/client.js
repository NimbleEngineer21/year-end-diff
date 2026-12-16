"use strict";
(() => {
  const shell = document.querySelector(".private");
  const player = $("deck-player");
  const entry = $("private-entry");
  const activity = activityStatus($("gate-status"));
  const signIn = $("sign-in");
  const signInText = signIn.textContent;
  const path = location.pathname;
  const retry = path === "/" && location.hash === "#retry";
  const params = new URLSearchParams(location.search);
  history.replaceState(null, "", "/");
  $("source").textContent = "Private recap";
  $("start-demo").hidden = true;
  const messages = {
    install:"No accessible repositories yet. Choose repositories on GitHub or run locally. If approval is pending, ask your organization admin to approve the installation.",
    access:"GitHub couldn’t confirm access. Check your organization’s SSO session and try again, change repositories or run locally.",
    large:"This beta supports up to 100 repositories across ten installations. Choose fewer repositories on GitHub or run locally.",
    busy:"GitHub is limiting requests. Please try again later.",
    expired:"The last sign-in expired or was cancelled.",
    noData:"No PRs or matching commits were returned. Change repositories below or run locally with your own GitHub access.",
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
    $("gate-status").textContent = "";
    $("install").hidden = $("returning").hidden = signingIn;
    $("returning").setAttribute("aria-expanded",String(signingIn));
    $("signin-panel").hidden = !signingIn;
    $("contents-note").hidden = false;
    $("gate-heading").textContent = signingIn ? "Build your recap." : headingText;
    $("gate-copy").textContent = signingIn ?
      "Step 2 of 2 · Sign in to read PRs from your selected repositories." : introText;
    insights.checked = false;
  }
  $("returning").onclick = () => { selectStep(true); insights.focus(); };
  $("change-repos").onclick = () => {
    if (starting) return;
    selectStep(false);
    $("install").focus();
  };
  let starting = false;
  function endActivity() {
    activity.stop();
    starting = insights.disabled = $("change-repos").disabled = false;
    signIn.removeAttribute("aria-disabled");
    signIn.textContent = signInText;
  }
  signIn.addEventListener("click", async event => {
    if (starting) return event.preventDefault();
    if (!insights.checked && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
    starting = insights.disabled = $("change-repos").disabled = true;
    signIn.setAttribute("aria-disabled", "true");
    signIn.textContent = "Opening GitHub…";
    activity.start("Connecting to GitHub…");
    if (!insights.checked) return;
    event.preventDefault();
    try {
      const response = await fetch("/start", {method:"POST", cache:"no-store", redirect:"error",
        headers:{"Content-Type":"application/json"}, body:JSON.stringify({insights:true})});
      if (!response.ok) throw new Error();
      const target = new URL((await response.json()).location);
      if (target.origin !== "https://github.com" || target.pathname !== "/login/oauth/authorize") throw new Error();
      location.assign(target);
    } catch {
      failed("signin");
    }
  });
  function failed(reason) {
    endActivity();
    selectStep(!["install","large","repositories"].includes(reason));
    if (reason === "expired") $("gate-heading").textContent = "Sign in again.";
    $("gate-status").textContent = messages[reason] || messages.unavailable;
    insights.checked = false;
    $("gate-actions").hidden = false;
  }
  function clear() {
    endActivity();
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
  function showCoverage({coverage,opened,sampled}) {
    const box = $("coverage");
    const src = coverage?.sources;
    const reasons = {access:"Access limited",limit:"GitHub rate limit",timeout:"Time limit",
      partial:"Incomplete",budget:"Request cap",unverified:"No indexed matches"};
    const row = (label,value,issue) => {
      const line = document.createElement("div");
      const count = document.createElement("strong");
      count.textContent = value;
      line.append(label,count);
      if (issue) {
        const note = document.createElement("small");
        note.textContent = reasons[issue] || "Incomplete";
        line.append(note);
      }
      box.append(line);
    };
    box.replaceChildren();
    box.hidden = false;
    row("PR timing",sampled+" of "+opened);
    if (coverage) {
      row("PR descriptions",coverage.descriptions+" of "+opened,src?.descriptionIssue);
      row("Commit messages",coverage.commits+" distinct");
      if (src) {
        row("Public search",src.public,src.publicIssue);
        if (src.groups) row("Private search",src.selected,src.selectedIssue);
        row("Additional PR commits",src.pulls,src.pullIssue);
      }
    }
    const missing = sampled < opened;
    const issues = [src?.publicIssue,src?.selectedIssue,src?.descriptionIssue,src?.pullIssue].filter(Boolean);
    $("retry-private").hidden = !missing && !issues.some(issue=>["limit","timeout","partial"].includes(issue));
    const summary = src?.selectedIssue==="unverified" ? "Private search unverified" :
      src?.publicIssue || src?.selectedIssue ? "Commit search incomplete" :
      missing ? "PR timing incomplete" : src?.descriptionIssue ? "PR descriptions incomplete" :
      src?.pullIssue ? "PR commit sample incomplete" : coverage?.partial ? "Partial results" : "History coverage";
    $("coverage-info").querySelector("summary").textContent = summary;
    $("timing").textContent = coverage ?
      (src ? "Checked commit lists on "+src.checkedPulls+" of "+opened+" PRs. " : "") +
      "Search covers indexed default branches. Each commit counts once. Missing credits don’t rule out AI use." :
      "PRs from selected repositories only. Sign in with the AI credit check to include commits.";
  }
  async function finish() {
    const code = params.get("code"), state = params.get("state");
    params.delete("code");
    params.delete("state");
    if (!code || !state) return failed("expired");
    $("gate-actions").hidden = true;
    $("contents-note").hidden = true;
    $("gate-heading").textContent = "Building your recap.";
    $("gate-copy").textContent = "Keep this tab open.";
    activity.start("Collecting history from GitHub…");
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
      showCoverage(result);
      $("scope").textContent = result.repositories + (result.repositories === 1 ? " selected repo" : " selected repos") +
        " · " + result.privateRepositories + " private" +
        (result.installations > 1 ? " across " + result.installations + " installations" : "") + ".";
      endActivity();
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
  if (retry) selectStep(true);
  if (path === "/callback") finish();
  if (path === "/installed") {
    if (params.get("setup_action")==="request") {
      $("gate-heading").textContent = "Waiting for approval.";
      $("gate-copy").textContent = "Your organization needs to approve the installation before you can sign in.";
      $("gate-status").textContent = "While approval is pending, you can run locally.";
      $("install").textContent = "Choose another account ↗";
      $("returning").textContent = "Sign in after approval";
      return;
    }
    selectStep(true);
  }
})();
