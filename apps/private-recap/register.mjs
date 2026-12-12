// Maintainer-only, single-use loopback setup. GitHub generates the app
// credentials. Only the OAuth client secret and public IDs go to Wrangler.
import {createServer} from "node:http";
import {randomBytes} from "node:crypto";
import {spawn} from "node:child_process";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";

const dir = fileURLToPath(new URL(".",import.meta.url));
const {vars:{ORIGIN}} = JSON.parse(readFileSync(new URL("wrangler.jsonc",import.meta.url),"utf8"));
const state = randomBytes(32).toString("hex");
const path = "/"+randomBytes(20).toString("hex");
let busy = false;
let status = "Waiting for GitHub";
let config;
function upload() {
  return new Promise((resolve,reject)=>{
    const child = spawn("npx",["--no-install","wrangler","secret","bulk"],{cwd:dir,
      stdio:["pipe","ignore","ignore"],env:{...process.env,WRANGLER_SEND_METRICS:"false",WRANGLER_LOG_SANITIZE:"true"}});
    child.on("error",reject);
    child.on("close",code=>code===0 ? resolve() : reject(new Error()));
    child.stdin.on("error",reject);
    child.stdin.end(JSON.stringify(config));
  });
}

const server = createServer(async (req,res)=>{
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Referrer-Policy","no-referrer");
  res.setHeader("Content-Security-Policy","default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action https://github.com");
  res.setHeader("Content-Type","text/html; charset=utf-8");
  const here = "http://127.0.0.1:"+server.address().port;
  if(req.headers.host!==new URL(here).host || req.method!=="GET") return res.writeHead(403).end();
  const url = new URL(req.url,here);
  if(url.pathname===path && !busy) {
    const manifest = {name:"Year-End Diff",url:"https://nimbleengineer21.github.io/year-in-diff/",
      public:true,callback_urls:[ORIGIN+"/callback"],redirect_url:here+"/registered",setup_url:ORIGIN+"/installed",
      hook_attributes:{active:false,url:ORIGIN+"/disabled"},
      default_permissions:{pull_requests:"read"},default_events:[],
      description:"Build a personal recap of pull requests in your selected repositories. Read-only, no stored activity. Private decks have no tracking or public links."};
    return res.end('<h1>Register Year-End Diff</h1><p>GitHub App for read-only pull requests. Registration does not install the app.</p><form method="post" action="https://github.com/settings/apps/new?state='+state+'"><input type="hidden" name="manifest" value="'+JSON.stringify(manifest).replaceAll('"',"&quot;")+'"><button>Register on GitHub</button></form>');
  }
  if(url.pathname==="/done") return res.end("<h1>"+status+"</h1>");
  if(url.pathname!=="/registered" || busy || url.searchParams.get("state")!==state) return res.writeHead(404).end();
  const code=url.searchParams.get("code");
  if (!/^[A-Za-z0-9_-]{8,256}$/.test(code||"")) return res.writeHead(400).end();
  busy=true;
  status="Finishing registration";
  res.writeHead(303,{location:"/done"}).end();
  try {
    const result=await fetch("https://api.github.com/app-manifests/"+code+"/conversions",{
      method:"POST",redirect:"error",headers:{"user-agent":"Year-End-Diff","accept":"application/vnd.github+json"}});
    if (!result.ok) throw Error();
    const {client_id,client_secret,slug,permissions,owner} = await result.json();
    if (!client_id || !client_secret || !slug || owner.login!=="NimbleEngineer21" ||
        permissions.pull_requests!=="read" ||
        Object.entries(permissions).some(([key,v])=>!["pull_requests","metadata"].includes(key)||v!=="read")) throw Error();
    config={CLIENT_ID:client_id,CLIENT_SECRET:client_secret,APP_SLUG:slug};
    for(let i=0;i<2;i++){
      try {await upload(); break;} catch {if(i) throw Error();}
    }
    status="Year-End Diff registered. You can close this tab.";
    console.log("Registered https://github.com/apps/"+slug+" and configured Worker secrets");
  } catch {
    status="Registration incomplete. Check GitHub settings before retrying.";
    console.error("Setup incomplete");
    process.exitCode=1;
  } finally {
    config=undefined;
    setTimeout(()=>server.close(),15000);
  }
});
server.listen(0,"127.0.0.1",()=>console.log("http://127.0.0.1:"+server.address().port+path));
setTimeout(()=>server.close(),30*60*1000).unref();
