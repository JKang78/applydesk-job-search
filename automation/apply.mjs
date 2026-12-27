import {createHash} from "node:crypto";
import {execFileSync,spawn} from "node:child_process";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {position,profileReady} from "../core.js";
import {applicationPage} from "../form.js";

// The permission to send applicant data covers these six employer boards.
const authorized=new Set(["greenhouse:thebrattlegroup","greenhouse:charlesriverassociates",
  "greenhouse:centerforstrategicandinternationalstudiesinc","greenhouse:quberesearchandtechnologies",
  "greenhouse:tenstorrentuniversity","lever:okanagan"]);
const snooze=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const git=(...args)=>execFileSync("git",args,{encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const branch="applydesk-feed";
const statusLabels={skipped:"Skipped",sent:"Submitted",review:"Needs your input",check:"Check for a receipt"};

// Read a date only when the saved university and expected year occur on the same résumé line.
export function educationDate(text,school,year) {
  if(!school || !year)return "";
  const months=["january","february","march","april","may","june","july","august","september","october","november","december"];
  const dates=new Set();
  for(const line of text.toLowerCase().split(/\r?\n/)){
    if(!line.includes(school.toLowerCase()))continue;
    for(const m of line.matchAll(/\b([a-z]{3,9})\.?\s+(20\d{2})\b/g)){
      const month=months.findIndex(x=>x===m[1] || x.slice(0,3)===m[1]);
      if(month>=0 && m[2]===String(year))dates.add(String(month+1).padStart(2,"0")+"/"+year);
    }
  }
  return dates.size===1?[...dates][0]:"";
}
export function applicant(env) {
  const stored=JSON.parse(env.APPLYDESK_PROFILE || "{}");
  if(!profileReady(stored)) throw Error("The applicant profile secret is incomplete.");
  const bytes=Buffer.concat([1,2,3,4].map(i=>Buffer.from(env["APPLYDESK_CV_"+i] || "","base64")));
  if(bytes.subarray(0,5).toString()!=="%PDF-" || createHash("sha256").update(bytes).digest("hex")!==stored.resumeSha256)
    throw Error("The résumé secrets did not reconstruct the saved PDF.");
  const answers=JSON.parse(env.APPLYDESK_ANSWERS || "[]");
  if(!Array.isArray(answers) || answers.some(a=>!a || typeof a.question!=="string" || typeof a.answer!=="string"))
    throw Error("The optional answers secret must contain question and answer records.");
  const {resumeSha256,graduationYear,...profile}=stored;
  if(!profile.graduationDate && graduationYear && profile.school){
    try{
      const text=execFileSync("pdftotext",["-layout","-","-"],{input:bytes,encoding:"utf8",stdio:["pipe","pipe","ignore"],timeout:4000,env:{PATH:process.env.PATH}});
      const date=educationDate(text,profile.school,graduationYear);
      if(date)profile.graduationDate=date;
    }catch{ /* The uploader can also provide an explicit date in the profile. */ }
  }
  if(!profile.graduationDate && graduationYear){
    const month=answers.find(a=>!a.scope && a.question==="Expected graduation month")?.answer;
    const date=month && educationDate(profile.school+" "+month+" "+graduationYear,profile.school,graduationYear);
    if(date)profile.graduationDate=date;
  }
  return {profile,graduationYear,answers,resume:{name:"Resume.pdf",base64:bytes.toString("base64")}};
}
export function eligible(job,year) {
  if(!job || !authorized.has(job.source) || typeof job.title!=="string") return false;
  const p=position(job.url);
  if(!p || p.platform.toLowerCase()+":"+p.company.toLowerCase()!==job.source) return false;
  const cohort=job.title.match(/\b(20\d\d)(?:\s*[-–/]\s*(20\d\d))?\s+(?:(?:bachelor|master)[^()]{0,34}?\s+)?graduates?\b/i);
  return !cohort || !year || [cohort[1],cohort[2]].includes(String(year));
}
function targetFor(job) {
  const p=position(job.url), url=new URL(p.url);
  const origins=p.key.startsWith("gh/")?["https://boards.greenhouse.io","https://job-boards.greenhouse.io"]:[url.origin];
  return {company:p.company,postId:p.postId,origins,routes:origins.map(o=>o+url.pathname)};
}
function publicIssues(issues,person) {
  const privateValues=[...Object.values(person.profile),...person.answers.map(a=>a.answer)].filter(v=>typeof v==="string" && v.length>=3);
  const notes=(issues||[]).slice(0,25).map(i=>{
    let s=String(i).replace(/\s+/g," ").trim();
    for(const value of privateValues)s=s.split(value).join("[provided value]");
    return s.replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,"[email]").replace(/(?:\d[ ().+-]*){8,}/g,"[number]").slice(0,160);
  });
  return notes.join(" · ") || "Review this application directly.";
}
// PDF text and file bytes exist only in memory on the runner.
export function letterPdf(contents) {
  const ascii=contents.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,"-").replace(/[^\x20-\x7e\n]/g," ");
  const lines=[];
  for (const paragraph of ascii.split("\n")) {
    let line="";
    for(const word of paragraph.trim().split(/\s+/)) {
      if(line && line.length+word.length+1>86){lines.push(line);line="";}
      line+=(line?" ":"")+word;
    }
    lines.push(line);
  }
  const pages=[];
  while(lines.length)pages.push(lines.splice(0,45));
  const objects=["<< /Type /Catalog /Pages 2 0 R >>","", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  const indexes=[];
  for(const page of pages){
    const id=objects.length+1;
    indexes.push(id+" 0 R");
    objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents "+(id+1)+" 0 R >>");
    const stream="BT /F1 11 Tf 15 TL 55 735 Td\n"+page.map(line=>"("+line.replace(/([\\()])/g,"\\$1")+") Tj T*").join("\n")+"\nET\n";
    objects.push("<< /Length "+stream.length+" >>\nstream\n"+stream+"endstream");
  }
  objects[1]="<< /Type /Pages /Count "+pages.length+" /Kids ["+indexes.join(" ")+"] >>";
  let pdf="%PDF-1.4\n";const offsets=[0];
  objects.forEach((obj,i)=>{offsets.push(pdf.length);pdf+=(i+1)+" 0 obj\n"+obj+"\nendobj\n";});
  const start=pdf.length;
  pdf+="xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF\n";
  return {name:"Cover_Letter.pdf",base64:Buffer.from(pdf,"ascii").toString("base64")};
}
const employerNames={thebrattlegroup:"The Brattle Group",charlesriverassociates:"Charles River Associates",centerforstrategicandinternationalstudiesinc:"CSIS",quberesearchandtechnologies:"Qube Research & Technologies",tenstorrentuniversity:"Tenstorrent",okanagan:"Okanagan College"};
function generateLetter(job,person){
  const name=employerNames[position(job.url).company.toLowerCase()];
  if(!name)return "";
  const words=value=>new Set(value.toLowerCase().match(/[a-z]{4,}/g)||[]);
  const themes=[
    [/finance|investment|trading|analyst|accounting/i,"investment valuation financial data payroll diligence markets"],
    [/economics|policy|competition|arbitration|government/i,"policy budget ridership market proposals trade research"],
    [/technology|software|engineering|systems|product|data/i,"data technology prototype technical product project"],
    [/business|operations|marketing|management/i,"business operations team planning reporting customers"],
    [/research|communications|public/i,"research interviews residents evidence feedback"]
  ];
  const relevant=words(job.title+" "+themes.filter(([re])=>re.test(job.title)).map(t=>t[1]).join(" "));
  const examples=new Set();
  for(const material of person.answers.filter(a=>a.kind==="letter")){
    const paragraphs=material.answer.split(/\n\s*\n/);
    for (const paragraph of paragraphs.slice(1,3)) {
      const body=paragraph.replace(/^I am applying for the \{\{position\}\} position\.\s*/i,"").trim();
      if(body.length>=95 && !body.includes("{{") && !/\b(?:Brattle|CRA|CSIS|Tenstorrent|QRT|Okanagan)\b/i.test(body))examples.add(body);
    }
  }
  const ranked=[...examples].map(body=>({body,tokens:words(body)})).map(item=>({...item,score:[...relevant].filter(w=>item.tokens.has(w)).length})).sort((a,b)=>b.score-a.score);
  if(!ranked.length)return "";
  const first=ranked[0], subjects=/Project Destined|Jeju|Kyoto|fare-free|payroll/ig;
  const mentioned=v=>new Set((v.match(subjects)||[]).map(x=>x.toLowerCase()));
  const covered=mentioned(first.body);
  const second=ranked.slice(1).find(p=>[...mentioned(p.body)].some(x=>!covered.has(x)) && ![...mentioned(p.body)].some(x=>covered.has(x)));
  return ["Dear "+name+" hiring team,","I am applying for the "+job.title+" position at "+name+".",first.body,second?.body,"Thank you for considering my application.",[person.profile.first,person.profile.last].filter(Boolean).join(" ")].filter(Boolean).join("\n\n");
}
export async function packet(resume,cover){
  const dir=await mkdtemp(join(tmpdir(),"applydesk-packet-"));
  try{
    const files=["resume.pdf","letter.pdf","application.pdf"].map(n=>join(dir,n));
    await Promise.all([resume,cover].map((d,i)=>writeFile(files[i],Buffer.from(d.base64,"base64"),{mode:0o600})));
    execFileSync("pdfunite",files,{timeout:8000,stdio:"ignore",env:{PATH:process.env.PATH}});
    const bytes=await readFile(files[2]);
    if(bytes.subarray(0,5).toString()!=="%PDF-")throw Error("Invalid application PDF.");
    return {name:"Application.pdf",base64:bytes.toString("base64")};
  }finally{await rm(dir,{recursive:true,force:true});}
}
export function materials(job,person) {
  const key=position(job.url).key;
  const applicable=person.answers.filter(a=>!a.titleIncludes || job.title.toLowerCase().includes(a.titleIncludes.toLowerCase()));
  const scoped=[...applicable.filter(a=>a.scope===key),...applicable.filter(a=>a.scope===job.source),...applicable.filter(a=>!a.scope)];
  const letter=scoped.find(a=>a.kind==="letter");
  const body=letter?letter.answer.replaceAll("{{position}}",()=>job.title):generateLetter(job,person);
  return {answers:scoped.filter(a=>a.kind!=="letter" && a.kind!=="setting"),letterText:body,coverLetter:body?letterPdf(body):undefined};
}
export function asksForTranscript(value) {
  const text=String(value||"").replace(/&lt;/gi,"<").replace(/&gt;/gi,">").replace(/<[^>]*>/g," ").replace(/&nbsp;|\s+/gi," ");
  return text.split(/[.!?;\n]/).some(part=>/\btranscripts?\b/i.test(part) &&
    !/(?:no (?:academic |university |college )?transcripts? (?:is |are )?(?:needed|required)|(?:do not|don't|never) (?:need to (?:send|provide)|require|request|submit|upload) (?:an? |your )?(?:academic |university |college |official |unofficial )*transcripts?|transcripts? (?:is |are )?not (?:needed|required|requested|accepted)|transcript of (?:an? |the )?(?:interview|meeting|call|video))/i.test(part));
}
async function jobDescription(job){
  const p=position(job.url);
  const u=p.platform==="Greenhouse"
    ?"https://boards-api.greenhouse.io/v1/boards/"+p.company+"/jobs/"+p.postId+"?questions=true"
    :"https://"+(new URL(job.url).host==="jobs.eu.lever.co"?"api.eu.lever.co":"api.lever.co")+"/v0/postings/"+p.company+"/"+p.postId+"?mode=json";
  const res=await fetch(u,{credentials:"omit",redirect:"error",signal:AbortSignal.timeout(10000)});
  if(!res.ok)throw Error("Posting details unavailable.");
  const j=await res.json();
  const parts=p.platform==="Greenhouse"?[j.content,...(j.questions||[]).map(q=>q.label)]:[j.descriptionPlain||j.description,j.additionalPlain||j.additional,...(j.lists||[]).flatMap(l=>[l.text,l.content])];
  if(!parts[0])throw Error("Posting description unavailable.");
  const desc=String(parts[0]).replace(/&lt;/gi,"<").replace(/&gt;/gi,">").replace(/<[^>]*>/g," ").replace(/&nbsp;|\s+/gi," ");
  const combined=/(?:single|one|combined|same) (?:combined )?(?:pdf|file|document)|(?:combine|merge) .{0,60}(?:resume|résumé|cover letter)/i;
  const letter=/\bcover(?:ing)? letter\b/i;
  const asks=desc.split(/[.!?\n]/).some(line=>letter.test(line) && /submit|include|upload|attach|provide|required|application materials/i.test(line) && !/not required|optional/i.test(line));
  const joined=combined.test(desc) && letter.test(desc);
  const extra=joined && /writing sample|references? list|list of (?:professional )?references|statement of interest/i.test(desc);
  return {transcript:parts.some(asksForTranscript),letter:asks||joined,combined:joined,extra};
}
export function preferences(job,person,now=new Date()){
  const setting=name=>person.answers.find(a=>a.kind==="setting"&&a.question===name)?.answer;
  const us=/\b(?:United States(?: of America)?|USA|U\.S\.A?\.?)\b/i.test(job.location||"") && !/Canada|United Kingdom|Switzerland|Japan|South Korea|Germany|France/i.test(job.location||"");
  const dt=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
  const part=k=>dt.find(x=>x.type===k).value;
  const date=part("year")+"-"+part("month")+"-"+part("day");
  const year=job.title.match(/^(20\d{2})\s*[-–]\s*Internship/i)?.[1];
  return {date:setting("Earliest start")==="immediate"?date:"",startMonth:year && year>part("year")?"01/"+year:part("month")+"/"+part("year"),
    currentCity:setting("Current city")||"",duration:setting("Internship duration")||"",workLocations:(setting("Work locations")||"").split("|").filter(Boolean),
    us,workStatus:us?setting("US work authorization type")||"":"",futureSponsorship:us?setting("US future sponsorship")||"":""};
}
async function startDriver() {
  // Browser and driver processes receive only the OS environment they need.
  const env=Object.fromEntries(["PATH","HOME","LANG","TMPDIR","XDG_RUNTIME_DIR","DISPLAY"].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
  const driver=spawn("chromedriver",["--port=9515"],{env,stdio:"ignore"});
  let failed=false;driver.on("error",()=>{failed=true;});
  async function api(path,body,method=body===undefined?"GET":"POST") {
    const res=await fetch("http://127.0.0.1:9515"+path,{method,headers:{"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(34000)});
    const {value}=await res.json();
    if(!res.ok || value?.error) {
      const codes=["element click intercepted","element not interactable","javascript error","no such element","stale element reference","invalid argument","timeout"];
      throw Error(codes.includes(value?.error)?value.error:"WebDriver could not complete the browser step.");
    }
    return value;
  }
  try {
    let ready=false;
    for(let i=0;i<60 && !failed;i++){try{ready=(await api("/status")).ready;if(ready)break;}catch{} await snooze(100);}
    if(!ready)throw Error("The Chrome driver did not start.");
    const caps={browserName:"chrome",pageLoadStrategy:"eager",timeouts:{pageLoad:26000,script:18000},
      "goog:chromeOptions":{args:["--headless=new","--disable-dev-shm-usage","--window-size=1280,1000","--lang=en-US"]}};
    const session=await api("/session",{capabilities:{alwaysMatch:caps}});
    const path="/session/"+session.sessionId;
    const script="const cb=arguments[arguments.length-1]; ("+applicationPage.toString()+")(arguments[0],arguments[1]).then(cb,()=>cb({state:'error'}));";
    const elemKey="element-6066-11e4-a52e-4f735466cecf";
    const execute=(fn,...args)=>api(path+"/execute/sync",{script:"return ("+fn.toString()+")(...arguments)",args});
    async function chooseNative(c){
      const element=await execute(id=>document.getElementById(id),c.id);
      if(!element)return false;
      const route=path+"/element/"+element[elemKey];
      try {
        await execute(id=>{const e=document.getElementById(id);e.scrollIntoView({block:"center"});e.focus();},c.id);
        await api(route+"/value",{text:"\uE015"});
        const find=()=>execute((id,names)=>{
          const input=document.getElementById(id);
          const list=document.getElementById(input?.getAttribute("aria-controls") || input?.getAttribute("aria-owns")) ||
            input?.closest(".select,.select-shell")?.querySelector('[role="listbox"]');
          const norm=v=>v.toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g," ").replace(/\s*\+\s*/g,"+").trim();
          const options=[...(list?.querySelectorAll('[role="option"]')||[])].filter(e=>e.getClientRects().length);
          for (const name of names){const matches=options.filter(e=>norm(e.innerText)===norm(name));if(matches.length===1)return matches[0];}
          return null;
        },c.id,c.alternatives);
        let option=await find();
        if(!option){
          await api(route+"/value",{text:c.search});
          for(let k=0;k<7 && !(option=await find());k++)await snooze(180);
        }
        if(!option && c.school){
          const noMatch=await execute(id=>{
            const e=document.getElementById(id);
            return /no options|no results/i.test(e?.closest(".select,.select-shell")?.innerText || "");
          },c.id);
          if(noMatch){
            await api(route+"/clear",{});await api(route+"/value",{text:"Other"});
            c.alternatives=["Other","Other (please specify)"];
            for(let k=0;k<7 && !(option=await find());k++)await snooze(180);
          }
        }
        if(!option)return false;
        await execute(e=>{e.scrollIntoView({block:"nearest"});e.click();},option);
        await snooze(120);
        return await execute(id=>{
          const e=document.getElementById(id),box=e?.closest('.select__value-container,[class*="ValueContainer"]');
          return !!box?.querySelector('[class*="singleValue"],[class*="single-value"],[class*="multiValue"],[class*="multi-value"]');
        },c.id);
      } finally {await api(route+"/value",{text:"\uE00C"}).catch(()=>{});}
    }
    return {
      description:jobDescription,
      choose:chooseNative,
      go:url=>api(path+"/url",{url}),
      call:(op,data)=>api(path+"/execute/async",{script,args:[op,data]}),
      end:async()=>{try{await api(path,undefined,"DELETE");}finally{driver.kill();}}
    };
  }catch(err){driver.kill();throw err;}
}

export async function processForm(browser,job,person,reserve) {
  const p=position(job.url), target=targetFor(job);
  let initial;
  try{
    const excluded={status:"skipped",reason:"Employer asks for an academic transcript.",completedFields:[]};
    let documents={};
    if(browser.description){
      try{documents=await browser.description(job);if(documents.transcript)return excluded;}
      catch{return {status:"review",reason:"Could not verify the employer’s document requirements.",completedFields:[]};}
    }
    await browser.go(p.url);
    for(let i=0;i<12;i++){
      initial=await browser.call("probe",target);
      if(initial?.state==="found"||initial?.state==="wrong")break;
      await snooze(300);
    }
    if(initial?.state!=="found")return {status:"review",reason:"Could not verify an application form at the selected posting."};
    if(initial.transcript)return excluded;
    if(documents.extra)return {status:"review",reason:"The combined PDF also requires another supporting document.",completedFields:[]};
    const {answers,coverLetter,letterText}=materials(job,person);
    const needsLetter=!!(documents.letter || initial.coverRequired);
    const bundled=!!documents.combined;
    if(needsLetter && !coverLetter)return {status:"review",reason:"A cover letter is required and verified writing material is unavailable.",completedFields:[]};
    const prefs=preferences(job,person);
    const data={...target,profile:{...person.profile,...(prefs.currentCity?{city:prefs.currentCity}:{})},prefs,answers,letterText:!bundled && needsLetter?letterText:"",coverLetter:!bundled && needsLetter && !initial.requirements?.length?coverLetter:undefined,nativeChoices:!!browser.choose};
    let pre=await browser.call("fill",data);
    const completed=new Set(pre?.filled || []);
    if(browser.choose && pre?.choices?.length){
      for(const c of pre.choices){
        const picked=await browser.choose(c).catch(err=>{
          const allowed=["element click intercepted","element not interactable","javascript error","no such element","stale element reference","invalid argument","timeout"];
          if(allowed.includes(err.message))console.log("Option control: "+err.message+".");
          return false;
        });
        if(picked)completed.add(c.label);
      }
      pre=await browser.call("fill",{...data,coverLetter:undefined});
      for(const label of pre?.filled||[])completed.add(label);
    }
    if(pre?.state!=="found")return {status:"review",reason:"The posting changed during the form check."};
    const other=[...(initial.requirements||[]),...(pre.issues||[]).filter(s=>!/^\s*(?:(?:attach|upload)(?: your)?\s+)?(?:résumé|resume|cv|curriculum vitae)(?:\s*[/ (]\s*(?:cv|resume|résumé)\)?)?\s*[*✱∗＊: ]*$/i.test(s))];
    const completedFields=Array.from(completed).map(x=>publicIssues([x],person));
    if(needsLetter && !bundled && !completed.has("Cover Letter") && !initial.requirements?.length)other.push("Verify where the employer wants the cover letter.");
    if(other.length)return {status:"review",reason:publicIssues(other,person),completedFields};
    const attachment=bundled?await packet(person.resume,coverLetter):person.resume;
    const filled=await browser.call("fill",{...data,coverLetter:undefined,resume:attachment});
    if(filled?.state!=="found" || filled.issues?.length || !filled.filled?.includes("Résumé / CV"))
      return {status:"review",reason:filled?.issues?.length?publicIssues(filled.issues,person):"Could not verify attachment of the résumé.",completedFields};
  }catch{return {status:"review",reason:"The posting could not be loaded or filled. Review its live application."};}
  // Require a successful remote checkpoint before any click. Network failures leave it on hold.
  await reserve();
  try{
    const response=await browser.call("submit",target);
    if(response && !response.clicked && (response.state==="found" || response.state==="wrong"))
      return {status:"review",reason:publicIssues(response.issues,person)};
  }catch{ /* navigation can replace the page before the command replies */ }
  for(let i=0;i<18;i++){
    await snooze(550);
    try{if((await browser.call("receipt",target))?.confirmed)return {status:"sent",reason:"Employer confirmation displayed."};}catch{}
  }
  return {status:"check",reason:"Submit attempted. Verify the employer receipt before reapplying."};
}
const safe=text=>String(text||"").replace(/[\r\n]+/g," ").replace(/([\\|\[\]<>])/g,"\\$1");
async function saveLedger(folder,rows) {
  const lines=["# Application status","", "A submission counts after the employer displays a confirmation. Filled fields are recreated for each attempt. The outcome lists what still needs attention.","",
    "| Status | Position | Outcome | Updated (UTC) | Filled fields |","| --- | --- | --- | --- | --- |"];
  for(const r of [...rows].reverse())lines.push("| "+safe(statusLabels[r.status])+" | ["+safe(r.title)+"]("+r.url+") | "+safe(r.reason)+" | "+r.updated.replace("T"," ").slice(0,16)+" | "+safe((r.completedFields||[]).join(" · "))+" |");
  await writeFile(join(folder,"applications.json"),JSON.stringify(rows,null,2)+"\n");
  await writeFile(join(folder,"applications.md"),lines.join("\n")+"\n");
  git("-C",folder,"add","--","applications.json","applications.md");
  if(!git("-C",folder,"diff","--cached","--name-only"))return;
  git("-C",folder,"-c","user.name=github-actions","-c","user.email=41898282+github-actions[bot]@users.noreply.github.com","commit","-qm","Update application status");
  const commit=git("-C",folder,"rev-parse","HEAD");
  git("push","origin",commit+":refs/heads/"+branch);
}
async function main() {
  const person=applicant(process.env);
  const fingerprint=createHash("sha256").update(person.resume.base64).update(JSON.stringify(person.answers)).update(JSON.stringify(person.profile)).digest("hex").slice(0,20);
  const revision="6:"+(process.env.APPLYDESK_REVISION||"1")+":"+fingerprint;
  git("fetch","--quiet","origin","refs/heads/"+branch);
  const dir=await mkdtemp(join(tmpdir(),"applydesk-state-"));
  let browser;
  try{
    git("worktree","add","-q","--detach",dir,"FETCH_HEAD");
    const feed=JSON.parse(await readFile(join(dir,"matches.json"),"utf8"));
    if(feed.schema!==1 || !Number.isFinite(Date.parse(feed.verifiedAt)) || Date.now()-Date.parse(feed.verifiedAt)>12*3600000)throw Error("The discovery feed needs a fresh scan.");
    let rows=[];
    try{rows=JSON.parse(await readFile(join(dir,"applications.json"),"utf8"));}catch(err){if(err.code!=="ENOENT")throw err;}
    const byKey=new Map(rows.map(r=>[r.key,r]));
    const pending=feed.matches.filter(j=>{
      if(!eligible(j,person.graduationYear))return false;
      const prior=byKey.get(position(j.url).key);
      return !prior || (prior.status==="review" && prior.revision!==revision);
    });
    const retry=pending.filter(job=>byKey.has(position(job.url).key));
    const jobs=retry.length?retry.slice(0,9):pending.slice(0,3);
    let reservations=0;
    if(jobs.length)browser=await startDriver();
    for(const job of jobs) {
      if(reservations>=3)break;
      const p=position(job.url);
      const row=byKey.get(p.key)||{key:p.key,title:job.title,url:p.url};
      if(!byKey.has(p.key)){rows.push(row);byKey.set(p.key,row);}
      const update=async outcome=>{Object.assign(row,outcome,{revision,updated:new Date().toISOString()});await saveLedger(dir,rows);};
      const outcome=await processForm(browser,job,person,async()=>{await update({status:"check",reason:"Submission reserved. Check the receipt if interrupted."});reservations++;});
      await update(outcome);
    }
    if(!rows.length)await saveLedger(dir,rows);
    const summary=rows.reduce((a,r)=>({...a,[r.status]:(a[r.status]||0)+1}),{});
    console.log("Selected "+jobs.length+" positions. Skipped "+(summary.skipped||0)+", confirmed "+(summary.sent||0)+", needs input "+(summary.review||0)+", check receipt "+(summary.check||0)+".");
  }finally{
    if(browser)await browser.end().catch(()=>{});
    try{git("worktree","remove","--force",dir);}finally{await rm(dir,{recursive:true,force:true});}
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(err=>{
  // Never dump browser requests, environment variables or page contents into CI logs.
  console.error(err.message?.startsWith("Command failed")?"Could not persist application status to the private feed branch.":err.message);
  process.exitCode=1;
});
