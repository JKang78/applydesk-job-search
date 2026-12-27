import {readFile,writeFile} from "node:fs/promises";
import {dirname,join} from "node:path";
import {discover} from "../discovery.js";

const output=process.argv[2];
if(!output) throw Error("Provide an output path for matches.json.");
const config=JSON.parse(await readFile(new URL("../search-config.json",import.meta.url),"utf8"));
const feed=await discover(config);
let previous;
try {previous=JSON.parse(await readFile(output,"utf8"));} catch(err) {if(err.code!=="ENOENT")throw err;}
const {verifiedAt,...prior}=previous || {};
const changed=JSON.stringify(prior)!==JSON.stringify(feed);
if(changed || !verifiedAt || Date.now()-Date.parse(verifiedAt)>=6*3600000) {
  await writeFile(output,JSON.stringify({...feed,verifiedAt:new Date().toISOString()},null,2)+"\n");
}
console.log(feed.matches.length+" matches across "+(config.boards.length-feed.failed.length)+" responding boards.");
if(feed.failed.length) console.warn("Unavailable this run: "+feed.failed.join(", "));

const escape=text=>String(text).replace(/[\r\n]+/g," ").replace(/([\\|\[\]<>])/g,"\\$1");
const lines=["# Matching positions","",feed.matches.length+" open roles match your search preferences.",""];
if(feed.failed.length) lines.push("Boards unavailable on this scan: "+feed.failed.map(escape).join(", "), "");
lines.push("| Position | Employer board | Location |","| --- | --- | --- |");
for(const job of feed.matches){
  const target=new URL(job.url);target.search="";target.hash="";
  lines.push("| ["+escape(job.title)+"]("+target.href+") | "+escape(job.source.split(":")[1])+" | "+escape(job.location || "Unspecified")+" |");
}
await writeFile(join(dirname(output),"matches.md"),lines.join("\n")+"\n");
