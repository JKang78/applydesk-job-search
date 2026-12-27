// Chrome copies this function into an isolated world. All DOM helpers must live inside it.
export async function applicationPage(task, data = {}) {
  const clean = value => String(value || "").normalize("NFKC").toLowerCase().replace(/[’‘]/g,"'").replace(/\s*[*✱∗＊]+\s*/g," ").replace(/\s+/g," ").trim();
  const text = el => (el?.innerText || el?.textContent || "").trim();
  const visible = el => !!el?.getClientRects().length && getComputedStyle(el).visibility !== "hidden";
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const unique = list => [...new Set(list.filter(Boolean))];
  const at = location.origin + location.pathname.replace(/\/$/, "");
  if (task === "receipt") {
    if (!data.origins.includes(location.origin)) return {confirmed:false};
    if (data.company && location.pathname.split("/")[1]?.toLowerCase() !== data.company.toLowerCase()) return {confirmed:false};
    const idInPath = location.pathname.match(/\/jobs\/(\d+)(?:\/|$)|\/([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})(?:\/|$)/i);
    if (idInPath && data.postId && (idInPath[1] || idInPath[2]).toLowerCase() !== data.postId.toLowerCase()) return {confirmed:false};
    const messages = [...document.querySelectorAll("h1,h2,h3,p,[role=status],.confirmation-message,.application-confirmation")];
    return {confirmed:messages.some(el => visible(el) && text(el).length < 500 &&
      /^(?:thank you for applying\b|thanks for applying\b|(?:your |the )?application (?:has been (?:successfully )?(?:submitted|received)|(?:successfully )?(?:submitted|received))\b|we(?:'ve| have) received your application\b)/i.test(text(el))) &&
      ![...document.querySelectorAll('button,input[type=submit]')].some(el => visible(el) && /^(?:submit(?: (?:my|your|this))? application|send application|apply now)$/i.test((text(el) || el.value || "").trim()))};
  }
  if ((data.routes && !data.routes.includes(at)) || (data.exactUrl && data.exactUrl !== location.origin + location.pathname + location.search)) return {state:"wrong", issues:["The tab moved to a different position."]};
  const labelsOf = el => {
    const ids = (el.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean);
    return unique([ids.map(id=>text(document.getElementById(id))).join(" "), el.getAttribute("aria-label"),
      ...Array.from(el.labels || [], l => {
        const copy = l.cloneNode(true);
        copy.querySelectorAll("input,select,textarea,button,option,small,.application-additional").forEach(n=>n.remove());
        return text(copy);
      })]);
  };
  const boxOf = el => el.closest("fieldset,.application-question,.application-additional-field,.field,.form-field,li") || el.closest(".input-wrapper,.application-field");
  const questionOf = el => {
    const box = boxOf(el);
    return text(box?.querySelector("legend,.application-label .text,.application-label,.field-label,.question-label,.label,label"));
  };
  function fieldLabel(el) {
    const direct = labelsOf(el)[0];
    if (el.type==="file") {
      const group=el.closest('[role="group"],fieldset');
      const ids=(group?.getAttribute("aria-labelledby") || "").split(/\s+/);
      const purpose=ids.map(id=>text(document.getElementById(id))).join(" ").trim() || text(group?.querySelector("legend"));
      if (purpose) return purpose;
    }
    const key = el.name || el.id || "";
    return direct || questionOf(el) || el.placeholder || key.replace(/[\[\]_\-]+/g," ").trim();
  }
  const alias = {
    first:["first name","given name","first"], last:["last name","family name","surname","last"],
    full:["full name","name","legal name","full legal name"], email:["email","email address","e-mail","e-mail address"],
    phone:["phone","phone number","mobile phone","mobile number","mobile phone number","telephone","telephone number"],
    city:["city","current city","location (city)","current location","current city of residence"],
    school:["university","school","school name","current school name","college/university","university name","institution name"],
    major:["major","field of study","discipline","field of study/major"], degree:["degree","degree type","current academic degree"],
    website:["website","portfolio","portfolio url","portfolio website","personal website","personal website url"],
    linkedin:["linkedin","linkedin url","linkedin profile","linkedin profile url","urls linkedin"],
    github:["github","github url","github profile","github profile url","urls github"],
    scholar:["google scholar","google scholar profile","google scholar url","google scholar profile url"],
    orcid:["orcid","orcid url","orcid profile url"]
  };
  const profileKey = raw => {
    const label = clean(raw).replace(/\s*\((?:100% )?optional\)\s*$/,"").replace(/:$/,"").trim();
    return Object.keys(alias).find(k=>alias[k].includes(label));
  };
  const resumeInput = el => {
    const names = [el.name, el.id].map(clean);
    const label = clean(fieldLabel(el));
    return /^(?:(?:attach|upload)(?: your)? )?(?:résumé|resume|cv|curriculum vitae)(?:\s*[\/(]\s*(?:cv|resume|résumé)\)?)?(?: file)?(?: \(optional\))?:?$/.test(label) ||
      names.some(name=>["resume","cv","job_application_resume","resume-upload-input"].includes(name));
  };
  const coverInput = el => {
    const group=el.closest('[role="group"],fieldset');
    const heading=(group?.getAttribute("aria-labelledby")||"").split(/\s+/).map(id=>text(document.getElementById(id))).join(" ");
    const label=clean(fieldLabel(el)+" "+heading);
    return !resumeInput(el) && !/transcript|writing sample|references|résumé|resume|combined/.test(label) && (el.id==="cover_letter" || /\bcover(?:ing)? letter\b/.test(label));
  };
  const duplicateSelectInput = el => el.getAttribute("aria-hidden")==="true" && el.tabIndex<0 &&
    !el.id && !el.name && el.parentElement?.querySelector('[role="combobox"]');
  const inputs = root => [...root.querySelectorAll("input,textarea,select")].filter(el => !el.disabled && !duplicateSelectInput(el) &&
    !["hidden","submit","button","reset","image"].includes(el.type) &&
    (visible(el) || (el.type === "file" && !el.parentElement?.closest("[hidden],[aria-hidden=true]"))));
  const candidates = [...document.forms].filter(form => {
    const fields = inputs(form);
    const keys = fields.map(el => profileKey(fieldLabel(el)));
    return !fields.some(el=>el.type==="password") && keys.includes("email") && (keys.includes("first") || keys.includes("full")) &&
      (fields.some(el=>el.type==="file" && resumeInput(el)) || /appl(?:y|ication)|candidate/i.test(form.id+" "+form.className+" "+form.getAttribute("action")+" "+text(form).slice(-750)));
  });
  if (candidates.length !== 1) return {state:"unavailable",issues:[candidates.length ? "More than one application form is visible." : "No supported application form is visible."]};
  const form = candidates[0];
  const buttons = () => [...form.querySelectorAll('button,input[type=submit]')].filter(el=>visible(el) && /^(?:submit(?: (?:my|your|this))? application|send application|apply now)$/i.test((text(el) || el.value || "").trim()));
  if (task === "probe") {
    const description=text(document.body).split(/Apply for this job|indicates a required field/i)[0];
    const transcript=inputs(form).some(el=>/\btranscripts?\b/i.test(fieldLabel(el)) && !/transcripts?.{0,12}not (?:required|accepted|requested)/i.test(fieldLabel(el)));
    const requirements=[];
    if (/single (?:combined )?PDF/i.test(description) && /writing sample|transcript/i.test(description))
      requirements.push("Employer requires a combined application PDF with supporting documents.");
    if (/Last year Bachelor[’']?s, Master[’']?s or PhD degree candidates or recent graduates/i.test(description))
      requirements.push("Employer requires final-year students or recent graduates. Verify eligibility.");
    return {state:"found",title:text(document.querySelector("h1,.posting-headline h2")) || document.title,requirements,transcript,coverRequired:inputs(form).some(el=>coverInput(el) && marked(el))};
  }
  const profile = {...data.profile, full:[data.profile?.first,data.profile?.last].filter(Boolean).join(" ")};
  const saved = data.answers || [];
  const byQuestion = label => saved.find(a=>clean(a.question)===clean(label))?.answer;
  function wanted(el, label) {
    const group = el.closest("fieldset,[role=group]");
    const context = [el.name, el.id, text(group?.querySelector("legend")), group?.getAttribute("aria-label")].join(" ");
    if (/reference|referee|supervisor|recommender|emergency.?contact/i.test(context)) return "";
    if (el.id==="country" && clean(text(el.closest("fieldset")?.querySelector("legend")))==="phone") return byQuestion("Phone dialing country") || "";
    const q=clean(label).replace(/[?:]$/,"");
    const prefs=data.prefs||{};
    if(prefs.date){
      const [year,month,day]=prefs.date.split("-");
      if(q==="internship start date (mm/yyyy)")return prefs.startMonth;
      if(/^(?:date available to begin work|what is your earliest available start date|earliest availability to start at [a-z ]+(?: \(not binding\))?|earliest start date|when (?:can|could) you start|when are you available to start)$/.test(q)){
        if(el.type==="date")return prefs.date;
        if(el.type==="month")return year+"-"+month;
        if(/mm.?dd.?yyyy/i.test(el.placeholder||""))return month+"/"+day+"/"+year;
        return "Available immediately";
      }
    }
    if(prefs.duration && /^(?:internship duration|preferred internship duration)$/.test(q))return prefs.duration;
    if(prefs.workStatus && /^(?:please (?:specify|state) your (?:current )?|what is your (?:current )?)?(?:u\.s\. |us )?(?:visa type|type of work authorization|type of employment authorization)$/.test(q))return prefs.workStatus;
    if(prefs.futureSponsorship && /(?:sponsorship|sponsor)/.test(q) && /in (?:the )?future|ever require/.test(q) && !/switzerland|canada|united kingdom|japan/.test(q))return prefs.futureSponsorship;
    if(prefs.workLocations?.length && /^(?:preferred work location|preferred office location|please indicate your preferred office location)$/.test(q))return prefs.workLocations[0];
    const supplied=byQuestion(label);
    if (supplied) return supplied;
    const education=el.id.match(/^end-(year|month)--(\d+)$/);
    const grad=profile.graduationDate?.match(/^(0[1-9]|1[0-2])\/(20\d{2})$/);
    if (education && grad && form.querySelector('[id="school--'+education[2]+'"]')) {
      return education[1]==="year" ? grad[2] : new Intl.DateTimeFormat("en",{month:"long",timeZone:"UTC"}).format(new Date(Date.UTC(2000,Number(grad[1])-1,1)));
    }
    if (["graduation date (mm/yyyy)","expected graduation date (mm/yyyy)"].includes(clean(label)) && grad) return profile.graduationDate;
    return profile[profileKey(label)] || "";
  }
  const blocked = [], edited = new Set(), choices=[];
  const interest = el => saved.some(a=>a.kind==="interest" && clean(a.question)===clean(fieldLabel(el)) && a.answer==="Yes");
  const allFields = () => inputs(form);
  function putValue(el, value) {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el,value);
    for (const type of ["input","change"]) el.dispatchEvent(new Event(type,{bubbles:true}));
  }
  function marked(el) {
    const group = boxOf(el);
    return el.required || !!el.closest('[aria-required="true"]') ||
      /[*✱∗＊]/.test(fieldLabel(el)) ||
      !!group?.querySelector(':scope > .required,:scope > [data-required=true],:scope > .required-indicator,:scope > .application-required') ||
      /[*✱∗＊]/.test(text(group?.querySelector("legend,.application-label,.field-label,.question-label")));
  }
  function hasChoice(el) {
    const box = el.closest('.select__value-container,[class*="-ValueContainer"],.select-shell,.select__container,.select') || el.parentElement?.parentElement;
    return !!box?.querySelector('[class*="singleValue"],[class*="single-value"],[class*="multiValue"],[class*="multi-value"]') ||
      (el.readOnly && !!el.value.trim()) || el.hasAttribute("aria-valuetext") && !!el.getAttribute("aria-valuetext").trim();
  }
  async function choose(el, label, desired) {
    if (!desired || hasChoice(el) || el.value) return;
    const bachelor=profileKey(label)==="degree" && /^bachelor\b/i.test(desired) && !byQuestion(label);
    el.focus();
    putValue(el,bachelor?"Bachelor":desired);
    el.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowDown",code:"ArrowDown",bubbles:true}));
    for (let i=0;i<9;i++) {
      await delay(130);
      const id = el.getAttribute("aria-controls") || el.getAttribute("aria-owns");
      const list = id && document.getElementById(id);
      const matches = list ? [...list.querySelectorAll('[role="option"]')].filter(o=>visible(o)&&(clean(text(o))===clean(desired) || (bachelor && /^bachelor(?:'s|s)?(?: degree)?$/.test(clean(text(o)))))) : [];
      if (matches.length===1) {
        matches[0].click();
        await delay(100);
        if (hasChoice(el)) edited.add(label);
        break;
      }
    }
    if (!hasChoice(el)) putValue(el,"");
    el.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));
    el.blur();
  }
  for (const el of allFields()) {
    if (task !== "fill" || el.readOnly || !el.isConnected) continue;
    const label = fieldLabel(el);
    const isLetterText=el.tagName==="TEXTAREA" && coverInput(el) && data.letterText;
    const desired = isLetterText?data.letterText:wanted(el,label);
    if (el.type==="file") {
      const isResume=resumeInput(el);
      const doc=isResume ? data.resume : coverInput(el) ? data.coverLetter : null;
      if (!el.files.length && doc) {
        const accepts = el.accept.toLowerCase().split(",").map(x=>x.trim()).filter(Boolean);
        if (accepts.length && !accepts.some(x=>[".pdf","application/pdf","*/*","application/*"].includes(x))) {
          blocked.push(isResume?"Attach a résumé in the requested format.":"Attach a cover letter in the requested format."); continue;
        }
        const bytes = Uint8Array.from(atob(doc.base64), c=>c.charCodeAt(0));
        const transfer = new DataTransfer();
        transfer.items.add(new File([bytes],doc.name,{type:"application/pdf"}));
        el.files = transfer.files;
        for (const event of ["input","change"]) el.dispatchEvent(new Event(event,{bubbles:true}));
        if (el.files.length) edited.add(isResume?"Résumé / CV":"Cover Letter");
      }
    } else if (el.type==="radio") {
      const prompt = questionOf(el);
      const answer = byQuestion(prompt);
      const peers = allFields().filter(f=>f.type==="radio" && el.name && f.name===el.name);
      if (answer && !peers.some(f=>f.checked) && clean(labelsOf(el)[0] || el.value)===clean(answer)) {
        el.click(); edited.add(prompt);
      }
    } else if (el.type==="checkbox" && interest(el)) {
      if (!el.checked) el.click();
      if (el.checked) edited.add("Role interests");
    } else if (["checkbox","password","range","color"].includes(el.type)) {
      continue;
    } else if (el.getAttribute("role")==="combobox" && el.tagName!=="SELECT") {
      if (data.nativeChoices && el.id && desired && !hasChoice(el)) {
        const bachelor=profileKey(label)==="degree" && /^bachelor/i.test(desired);
        const phone=el.id==="country" && clean(text(el.closest("fieldset")?.querySelector("legend")))==="phone";
        const school=profileKey(label)==="school";
        choices.push({id:el.id,label,search:bachelor?"Bachelor":phone?desired.replace(/\s*\+\d+$/,""):desired,
          alternatives:profileKey(label)==="city" && data.prefs?.currentCity===desired && byQuestion("Current country of residence")?[desired,desired+", "+byQuestion("Current country of residence"),desired+", "+desired+", "+byQuestion("Current country of residence")]:data.prefs?.workLocations?.includes(desired)?data.prefs.workLocations:bachelor?[desired,"Bachelor's Degree","Bachelors","Bachelor"]: [desired],school});
      } else if (!data.nativeChoices) await choose(el,label,desired);
    } else if (el.tagName==="SELECT") {
      const current = el.selectedOptions[0];
      if (!desired || el.multiple || (el.value && current && !/^(please )?(select|choose)\b/i.test(text(current)))) continue;
      const matches = [...el.options].filter(o=>!o.disabled && clean(text(o))===clean(desired));
      if (matches.length===1) { putValue(el,matches[0].value); edited.add(label); }
    } else if (desired && !el.value.trim() && ["text","email","tel","url","number","date","month","textarea","search"].includes(el.type)) {
      putValue(el,desired);
      if (el.value) edited.add(isLetterText?"Cover Letter":label);
    }
  }
  if (task==="fill" && edited.size) await delay(350);
  const fields = allFields();
  for (const el of fields) {
    const label = fieldLabel(el) || "Unnamed field";
    const required = marked(el);
    let empty = !el.value?.trim();
    if (el.type==="file") empty = !el.files.length;
    if (el.type==="checkbox") {
      empty=!el.checked;
      const section=el.closest('fieldset,[role="group"]');
      const options=section && [...section.querySelectorAll('input[type="checkbox"]')];
      if(options?.length>1 && el.name && options.every(x=>x.name===el.name) && options.some(interest)){
        if(!options.some(x=>x.checked))blocked.push(text(section.querySelector("legend")) || label);
        continue;
      }
      if (section && !el.required && !el.hasAttribute("aria-required") && section.querySelector('input[type="checkbox"]:checked')) empty=false;
    }
    if (el.type==="radio") empty = !fields.some(f=>f.type==="radio" && f.name===el.name && f.checked);
    if (el.getAttribute("role")==="combobox" && el.tagName!=="SELECT") empty = !hasChoice(el);
    if (el.tagName==="SELECT") empty = !el.value || /^(please )?(select|choose)\b/i.test(text(el.selectedOptions[0]));
    if (required && empty) blocked.push(el.type==="radio" ? questionOf(el) || label : label);
    else if ((el.willValidate && !el.validity.valid) || el.getAttribute("aria-invalid")==="true") blocked.push(label);
  }
  for (const widget of form.querySelectorAll('[aria-required=true]:not(input):not(select):not(textarea),[contenteditable=true],button[role=combobox]')) {
    if (visible(widget) && !widget.querySelector("input,select,textarea")) blocked.push(widget.getAttribute("aria-label") || "Review the custom form control.");
  }
  if (form.matches(":invalid") && !blocked.length) blocked.push("Check the site's required fields.");
  const errors = [...form.querySelectorAll('[role=alert],.field-error,.error-message')].filter(visible).map(text).filter(Boolean);
  blocked.push(...errors);
  if ([...document.querySelectorAll('iframe[src*="captcha"],iframe[title*="captcha" i],.h-captcha,.g-recaptcha,[class*="turnstile"]')].some(visible))
    blocked.push("Complete the site's verification.");
  const submit = buttons();
  if (submit.length!==1 || submit[0].disabled || submit[0].getAttribute("aria-disabled")==="true") blocked.push("Review the submit button on this form.");
  const result = {state:"found",issues:unique(blocked),filled:[...edited],choices};
  if (task==="submit" && !result.issues.length && data.routes?.includes(at)) {
    submit[0].click();
    return {...result, clicked:true};
  }
  return result;
}
