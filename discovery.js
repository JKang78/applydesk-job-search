import {position} from "./core.js";

const words = value => String(value || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const includesPhrase = (haystack, needle) => (" "+words(haystack)+" ").includes(" "+words(needle)+" ");
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
export function validateConfig(input) {
  const config={};
  for (const key of ["boards","titles","prefer","exclude","locations"]) {
    if (!Array.isArray(input?.[key]) || input[key].some(v=>typeof v!=="string" || !v.trim()))
      throw Error("Invalid search setting: "+key);
    config[key]=[...new Set(input[key].map(v=>v.trim()))];
  }
  if (!config.titles.length || !config.boards.length) throw Error("Add a title phrase and at least one employer board.");
  for(const board of config.boards) {
    if(!/^(greenhouse|greenhouse-eu|lever|lever-eu):[a-z\d][a-z\d_-]*$/i.test(board))
      throw Error("Use a board such as greenhouse:thebrattlegroup or lever:okanagan.");
  }
  config.boards=config.boards.map(v=>v.toLowerCase());
  return config;
}
export function accepts(job,config) {
  return config.titles.some(s=>includesPhrase(job.title,s)) &&
    !config.exclude.some(s=>includesPhrase(job.title,s)) &&
    (!config.locations.length || config.locations.some(s=>includesPhrase(job.location,s)));
}
export async function requestJSON(url, options={}) {
  const res=await fetch(url,{cache:"no-store",credentials:"omit",redirect:"error",signal:AbortSignal.timeout(18000),...options});
  if(!res.ok) throw Error("HTTP "+res.status);
  return res.json();
}
async function readBoard(source,request) {
  const [type,slug]=source.split(":");
  const europe=type.endsWith("-eu");
  if(type.startsWith("greenhouse")) {
    const host=europe?"boards-api.eu.greenhouse.io":"boards-api.greenhouse.io";
    const payload=await request("https://"+host+"/v1/boards/"+slug+"/jobs");
    if(!Array.isArray(payload?.jobs)) throw Error("Invalid Greenhouse response");
    return payload.jobs.filter(j=>j?.title && /^\d+$/.test(String(j.id))).map(j=>{
      const hosted=position(String(j.absolute_url||""));
      const preferredHost=europe?"job-boards.eu.greenhouse.io":"job-boards.greenhouse.io";
      const url=hosted?.company.toLowerCase()===slug && hosted.postId===String(j.id) ? hosted.url :
        "https://"+preferredHost+"/"+slug+"/jobs/"+j.id;
      return {source,title:j.title,location:j.location?.name||"",url};
    });
  }
  const host=europe?"api.eu.lever.co":"api.lever.co";
  const jobs=[], seen=new Set(), limit=100;
  for(let skip=0; ;skip+=limit) {
    const page=await request("https://"+host+"/v0/postings/"+slug+"?mode=json&limit="+limit+"&skip="+skip);
    if(!Array.isArray(page)) throw Error("Invalid Lever response");
    let fresh=0;
    for(const j of page) {
      if(!uuid.test(j?.id) || !j.text || seen.has(j.id)) continue;
      seen.add(j.id);fresh++;
      const locations=[j.categories?.location,...(Array.isArray(j.categories?.allLocations)?j.categories.allLocations:[]),j.workplaceType==="remote"?"Remote":""];
      const url="https://"+(europe?"jobs.eu.lever.co":"jobs.lever.co")+"/"+slug+"/"+j.id+"/apply";
      jobs.push({source,title:j.text,location:[...new Set(locations.filter(Boolean))].join(" · "),url});
    }
    if(page.length<limit) break;
    if(!fresh) throw Error("Lever returned a repeated page");
  }
  return jobs;
}
export async function discover(raw, request=requestJSON) {
  const config=validateConfig(raw);
  const boards=await Promise.allSettled(config.boards.map(source=>readBoard(source,request)));
  const jobs=new Map(), failed=[];
  boards.forEach((reply,i)=>{
    if(reply.status==="rejected"){failed.push(config.boards[i]);return;}
    for(const j of reply.value) {
      const parsed=position(j.url);
      if(parsed && !jobs.has(parsed.key) && accepts(j,config)) jobs.set(parsed.key,j);
    }
  });
  if(failed.length===config.boards.length) throw Error("All employer boards failed to load. Try again later.");
  const score=j=>config.prefer.filter(p=>includesPhrase(j.title,p)).length;
  const matches=[...jobs.values()].map(j=>({...j,rank:score(j)})).sort((a,b)=>b.rank-a.rank||a.title.localeCompare(b.title,"en")||a.url.localeCompare(b.url,"en"));
  return {schema:1,failed,matches};
}
export function parseRepo(input) {
  const value=String(input||"").trim().replace(/^https:\/\/github\.com\//i,"").replace(/\/$/,"");
  if(value && !/^[a-z0-9][a-z0-9-]*\/[\w.-]+$/i.test(value)) throw Error("Enter a GitHub repository as owner/name.");
  return value;
}
export async function readFeed(settings,config,request=requestJSON) {
  const repo=parseRepo(settings.repo);
  const headers={Accept:"application/vnd.github.raw+json"};
  if(settings.token) headers.Authorization="Bearer "+settings.token;
  const url="https://api.github.com/repos/"+repo+"/contents/matches.json?ref=applydesk-feed";
  const feed=await request(url,{headers});
  if(feed?.schema!==1||!Array.isArray(feed.matches)||!Array.isArray(feed.failed)) throw Error("Invalid Applydesk feed.");
  const checked=Date.parse(feed.verifiedAt),age=Date.now()-checked;
  if(!Number.isFinite(age)||age>12*3600000||age< -300000) throw Error("The GitHub feed is stale. Check the latest workflow run.");
  return {failed:feed.failed,matches:feed.matches.filter(j=>typeof j?.title==="string" && typeof j.location==="string" && typeof j.url==="string" && config.boards.includes(j.source) && position(j.url) && accepts(j,config))};
}
