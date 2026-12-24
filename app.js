'use strict';
const $=id=>document.getElementById(id),ROOT='',DATA='/historie.json',KEY='wf_appkey';
let writeBusy=false,bookPage=0,budgets={},recurring=[],token='',rows=[],page='dashboard',editingId=null,changesById=new Map(),extraCategories=[],extraPersons=[],incomeCategoryNames=new Set(['Gehalt','Vermietung','Geschenke','Wohnung Rosenheim','Kindergeld']),syncBusy=false,lastSignature='',lastSync=0,latestEventById=new Map(),conflictEvents=[];
const eur=c=>new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(c/100),sum=a=>a.reduce((s,r)=>s+Math.abs(r[3]),0);
const safe=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const status=s=>{const el=$('notice');if(!el)return;el.textContent=s;el.dataset.state=/fehlgeschlagen|Konflikt|ACHTUNG|nicht gefunden|Fehler|abgelaufen/i.test(s)?'error':/geladen|gespeichert|erfolgreich|Verbunden/i.test(s)?'ok':'busy';};
  function improveDropboxStatus(){
    const el=$('notice'),main=$('main'),connect=$('connect');if(!el||!main||!connect)return;
    const style=document.createElement('style');
    style.textContent=`#wfDropboxStatus{position:sticky;top:0;z-index:2147483000;max-width:100%;padding:4px 8px;background:var(--bg,#f8fafc)}#notice.wf-status{display:flex!important;align-items:center;gap:8px;min-height:32px;padding:6px 12px!important;margin:0!important;border-radius:12px!important;background:#eff6ff!important;color:#27547d!important;border:1px solid #dceafa!important;font-size:12px!important;line-height:1.4!important;box-shadow:0 2px 8px #16395c10!important}#notice.wf-status:before{content:'●';font-size:10px;color:#4489c9}#notice.wf-status[data-state=ok]{background:#ecfdf5!important;border-color:#b9e8d2!important;color:#166047!important}#notice.wf-status[data-state=ok]:before{color:#19986a}#notice.wf-status[data-state=error]{background:#fff1f2!important;border-color:#fecdd3!important;color:#9f1239!important}#notice.wf-status[data-state=error]:before{color:#e11d48}`;
    document.head.append(style);el.classList.add('wf-status');el.setAttribute('role','status');el.setAttribute('aria-live','polite');
    const holder=document.createElement('div');holder.id='wfDropboxStatus';main.parentNode.insertBefore(holder,main);
    function place(){if(connect.classList.contains('hidden')){holder.hidden=false;holder.append(el)}else{holder.hidden=true;connect.prepend(el)}}
    new MutationObserver(place).observe(connect,{attributes:true,attributeFilter:['class']});place();
  }
  improveDropboxStatus();
  function reorderEntryFields(){
    const note=$('note'),person=$('person');if(!note||!person)return;
    const noteField=note.closest('.field')||note.parentElement;
    const personField=person.closest('.field')||person.parentElement;
    if(noteField&&personField&&noteField!==personField&&personField.parentElement){
      personField.parentElement.insertBefore(noteField,personField);
    }
  }
  reorderEntryFields();
const uri=location.origin+location.pathname;
$('key').value=localStorage.getItem(KEY)||'';
const base64=a=>btoa(String.fromCharCode(...a)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const random=()=>base64(crypto.getRandomValues(new Uint8Array(32)));
async function challenge(v){return base64(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))))}
$('login').addEventListener('click',async()=>{const key=$('key').value.trim();if(!key)return status('Bitte den Dropbox App-Schlüssel eintragen.');localStorage.setItem(KEY,key);const verifier=random(),state=random();sessionStorage.setItem('wf_verifier',verifier);sessionStorage.setItem('wf_state',state);const q=new URLSearchParams({client_id:key,response_type:'code',redirect_uri:uri,token_access_type:'online',code_challenge_method:'S256',code_challenge:await challenge(verifier),state});location.assign('https://www.dropbox.com/oauth2/authorize?'+q)});
async function authorize(){const p=new URLSearchParams(location.search),code=p.get('code');if(!code){token=sessionStorage.getItem('wf_access')||'';return}if(p.get('state')!==sessionStorage.getItem('wf_state'))throw Error('Anmeldung: Sicherheitsprüfung fehlgeschlagen.');const verifier=sessionStorage.getItem('wf_verifier');if(!verifier)throw Error('Anmeldesitzung abgelaufen.');const body=new URLSearchParams({code,grant_type:'authorization_code',client_id:localStorage.getItem(KEY),code_verifier:verifier,redirect_uri:uri});const res=await fetch('https://api.dropboxapi.com/oauth2/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body});if(!res.ok)throw Error('Dropbox-Anmeldung fehlgeschlagen ('+res.status+').');token=(await res.json()).access_token;sessionStorage.setItem('wf_access',token);sessionStorage.removeItem('wf_verifier');sessionStorage.removeItem('wf_state');history.replaceState({},'',location.pathname)}
async function rpc(endpoint,body){const res=await fetch('https://api.dropboxapi.com/2/'+endpoint,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});if(!res.ok){const detail=(await res.text()).slice(0,350);throw Error('Dropbox '+endpoint+': '+res.status+' '+detail)}return res.json()}
// Local cache is only a read-only preview. Writes always require a fresh Dropbox check.
const cacheDB=()=>new Promise((resolve,reject)=>{const r=indexedDB.open('weigoldt-readcache-v1',1);r.onupgradeneeded=()=>{const d=r.result;if(!d.objectStoreNames.contains('items'))d.createObjectStore('items')};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
async function cacheGet(key){try{const d=await cacheDB();return await new Promise(resolve=>{const t=d.transaction('items','readonly'),q=t.objectStore('items').get(key);q.onsuccess=()=>resolve(q.result);q.onerror=()=>resolve(null);t.oncomplete=()=>d.close()})}catch{return null}}
async function cachePut(key,value){try{const d=await cacheDB();await new Promise(resolve=>{const t=d.transaction('items','readwrite');t.objectStore('items').put(value,key);t.oncomplete=resolve;t.onerror=resolve});d.close()}catch{}}
async function cachedDownload(f){const key='file:'+f.name+':'+f.rev,found=await cacheGet(key);if(found!==null&&found!==undefined)return found;const value=await download(f.path_lower);await cachePut(key,value);return value}
async function previewCache(){const snapshot=await cacheGet('snapshot');if(!snapshot||!Array.isArray(snapshot.rows))return;rows=snapshot.rows;budgets=snapshot.budgets||{};extraCategories=snapshot.extraCategories||[];extraPersons=snapshot.extraPersons||[];recurring=snapshot.recurring||[];incomeCategoryNames=new Set(snapshot.incomeCategories||['Gehalt','Vermietung','Geschenke','Wohnung Rosenheim','Kindergeld']);if(token)showConnected();render();renderPlanning();status('Lokale Vorschau vom '+new Date(snapshot.time).toLocaleString('de-DE')+' · Dropbox wird aktualisiert. Speichern nur online.');}
async function savePreview(){await cachePut('snapshot',{time:Date.now(),rows,budgets,extraCategories,extraPersons,recurring,incomeCategories:[...incomeCategoryNames]})}
async function download(path){const res=await fetch('https://content.dropboxapi.com/2/files/download',{method:'POST',headers:{Authorization:'Bearer '+token,'Dropbox-API-Arg':JSON.stringify({path})}});if(!res.ok)throw Error('Dropbox-Download: '+res.status);return res.json()}
async function upload(path,content){if(writeBusy)throw Error('Eine Speicherung läuft bereits. Bitte warten.');writeBusy=true;try{const res=await fetch('https://content.dropboxapi.com/2/files/upload',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream','Dropbox-API-Arg':JSON.stringify({path,mode:'add',autorename:false,mute:true})},body:JSON.stringify(content)});if(!res.ok)throw Error('Dropbox-Speichern: '+res.status);return await res.json()}finally{writeBusy=false}}
async function list(){try{let p=await rpc('files/list_folder',{path:ROOT,recursive:false,limit:2000});let result=p.entries;while(p.has_more){p=await rpc('files/list_folder/continue',{cursor:p.cursor});result.push(...p.entries)}return result}catch(e){if(String(e).includes('409'))throw Error('Dropbox-App-Ordner nicht gefunden. Keine Daten verändert.');throw e}}
async function load(){if(syncBusy)return;syncBusy=true;try{status('Dropbox-Daten werden geladen …');const files=await list();const incomingSignature=signature(files);const baseFile=files.find(f=>f.name==='historie.json');if(!baseFile)throw Error('Historie nicht gefunden');const base=await cachedDownload(baseFile);if(!base||!Array.isArray(base.rows))throw Error('Historie nicht gefunden. Keine Daten verändert.');const originals=base.rows.map(r=>[...r]);const changes=files.filter(f=>f['.tag']==='file'&&f.name.startsWith('buchung_')&&f.name.endsWith('.json'));const events=files.filter(f=>f['.tag']==='file'&&f.name.startsWith('aenderung_')&&f.name.endsWith('.json')).sort((a,b)=>(a.server_modified||'').localeCompare(b.server_modified||'')||a.name.localeCompare(b.name));
for(const f of changes){const item=await cachedDownload(f);if(item&&Array.isArray(item.row)&&item.row.length>=8)originals.push(item.row)}
const byId=new Map(originals.map(r=>[String(r[0]),r]));changesById=new Map();latestEventById=new Map();conflictEvents=[];const deleted=new Set();
for(const f of events){const ev=await cachedDownload(f);if(!ev||!['edit','delete'].includes(ev.action)||!Object.hasOwn(ev,'target'))continue;const id=String(ev.target),current=latestEventById.get(id)||null;if(!byId.has(id)&&!deleted.has(id))continue;
// A repeated deletion is idempotent: the target is already absent.
// Ignore it before checking the parent pointer; do not modify Dropbox files.
if(deleted.has(id)){
  if(ev.action==='delete')continue;
  conflictEvents.push({id,file:f.name,action:ev.action});
  continue;
}
if(Object.hasOwn(ev,'parent')&&ev.parent!==current){conflictEvents.push({id,file:f.name,action:ev.action});continue}
if(ev.action==='delete'){byId.delete(id);deleted.add(id)}else if(Array.isArray(ev.row)&&ev.row.length>=8&&String(ev.row[0])===id){byId.set(id,ev.row)}else continue;
latestEventById.set(id,f.name);changesById.set(id,ev)}
rows=[...byId.values()];extraCategories=[];extraPersons=[];incomeCategoryNames=new Set(['Gehalt','Vermietung','Geschenke','Wohnung Rosenheim','Kindergeld']);const budgetFile=files.filter(f=>f['.tag']==='file'&&/^budget_.*\.json$/.test(f.name)).sort((a,b)=>(a.server_modified||'').localeCompare(b.server_modified||''));budgets={};for(const f of budgetFile){const b=await cachedDownload(f);if(b&&b.category&&Number.isSafeInteger(b.cents)&&b.cents>=0)budgets[b.category]=b.cents}const recurringMap=new Map();for(const f of files.filter(f=>f['.tag']==='file'&&/^regel_.*\.json$/.test(f.name)).sort((a,b)=>(a.server_modified||'').localeCompare(b.server_modified||'')||a.name.localeCompare(b.name))){const r=await cachedDownload(f);if(r&&r.id){if(r.disabled)recurringMap.delete(r.id);else if(r.category)recurringMap.set(r.id,r)}}recurring=[...recurringMap.values()];const taxFiles=files.filter(f=>f['.tag']==='file'&&f.name.startsWith('verwaltung_')&&f.name.endsWith('.json')).sort((a,b)=>(a.server_modified||'').localeCompare(b.server_modified||'')||a.name.localeCompare(b.name));for(const f of taxFiles){const event=await cachedDownload(f);if(!event||!['category','person'].includes(event.kind)||!['add','rename','remove'].includes(event.action))continue;const index=event.kind==='category'?4:5,extra=event.kind==='category'?extraCategories:extraPersons,old=String(event.old||'').trim(),name=String(event.name||'').trim();if(event.action==='add'&&name&&!extra.includes(name))extra.push(name);if(event.action==='rename'&&old&&name){if(event.kind==='category'&&incomeCategoryNames.has(old)){incomeCategoryNames.delete(old);incomeCategoryNames.add(name)}for(const r of rows)if(String(r[index]).trim()===old)r[index]=name;const i=extra.indexOf(old);if(i>=0)extra.splice(i,1);if(!extra.includes(name))extra.push(name)}if(event.action==='remove'&&old){const i=extra.indexOf(old);if(i>=0)extra.splice(i,1)}}lastSignature=incomingSignature;showConnected();render();renderPlanning();status('Verbunden. '+rows.length.toLocaleString('de-DE')+' Buchungen geladen.'+(conflictEvents.length?' ACHTUNG: '+conflictEvents.length+' Bearbeitungskonflikt(e) erkannt.':''));lastSync=Date.now();await savePreview();setTimeout(()=>createBackup(false),1500);}finally{syncBusy=false}}
// A daily, immutable snapshot of the original history and every journal file.
// This runs only while the web app is open, not as a background service.
let backupBusy=false,backupLastAttempt='';
function backupDate(){return new Date().toISOString().slice(0,10)}
function backupName(day){return '/sicherung_'+day+'.json'}
function isJournalFile(f){return f['.tag']==='file'&&(f.name==='historie.json'||/^(buchung_|aenderung_|verwaltung_|budget_|regel_).*\.json$/.test(f.name))}
async function createBackup(manual=false){
 if(!token||backupBusy)return;
 const day=backupDate();
 if(!manual&&backupLastAttempt===day)return;
 backupBusy=true;
 try{
  const files=await list();
  if(files.some(f=>f['.tag']==='file'&&f.name==='sicherung_'+day+'.json')){
   backupLastAttempt=day;
   if(manual)status('Eine Sicherung für heute ist bereits in Dropbox vorhanden.');
   return;
  }
  const sourceFiles=files.filter(isJournalFile).sort((a,b)=>a.name.localeCompare(b.name));
  if(!sourceFiles.some(f=>f.name==='historie.json'))throw Error('historie.json fehlt. Sicherung wurde nicht erstellt.');
  const contents=[];
  for(const f of sourceFiles){
   const value=await download(f.path_lower);
   if(value===null)throw Error('Quelldatei nicht lesbar: '+f.name);
   contents.push({name:f.name,rev:f.rev,content:value});
  }
  // Detect changes while copying, so a partial/inconsistent snapshot is not accepted.
  const after=await list();
  if(signature(after)!==signature(files))throw Error('Daten wurden während der Sicherung geändert. Bitte erneut versuchen.');
  const snapshot={format:'weigoldt-backup-v1',createdAt:new Date().toISOString(),sourceFiles:contents};
  try{await upload(backupName(day),snapshot)}catch(e){
   // Another device may have completed today's backup in parallel.
   if(!String(e).includes('409'))throw e;
   const existing=await list();
   if(!existing.some(f=>f.name==='sicherung_'+day+'.json'))throw e;
  }
  backupLastAttempt=day;
  if(manual)status('Sicherung vom '+day+' erfolgreich in Dropbox gespeichert ('+contents.length+' Quelldateien).');
 }catch(e){
  status('Datensicherung fehlgeschlagen: '+e.message+' Bitte CSV zusätzlich exportieren.');
 }finally{backupBusy=false}
}
function addBackupButton(){
 const settings=$('settings');if(!settings||$('backupNow'))return;
 const card=document.createElement('div');card.className='card';
 const heading=document.createElement('h2');heading.textContent='Automatische Datensicherung';
 const p=document.createElement('p');p.textContent='Einmal täglich beim Öffnen der App wird eine unveränderliche Sicherung aller Buchungs- und Änderungsdateien in Dropbox angelegt. Die App muss dazu geöffnet und mit Dropbox verbunden sein.';
 const b=document.createElement('button');b.type='button';b.id='backupNow';b.className='btn alt';b.textContent='Jetzt sichern';b.addEventListener('click',()=>createBackup(true));
 const note=document.createElement('p');note.className='muted';note.textContent='Sicherungen heißen sicherung_JJJJ-MM-TT.json. Wiederherstellung erfolgt noch nicht automatisch. Bitte weiterhin regelmäßig CSV exportieren und extern aufbewahren.';
 card.append(heading,p,b,note);settings.prepend(card);
}
addBackupButton();
  function addRestorePreview(){
    const settings=$('settings');if(!settings||$('backupInspect'))return;
    const card=document.createElement('section');card.className='card';
    const title=document.createElement('h2');title.textContent='Sicherung prüfen';
    const info=document.createElement('p');info.textContent='Vorhandene Sicherungen prüfen, testweise im Speicher rekonstruieren und herunterladen. Es werden keine Buchungen in Dropbox verändert. Die Simulation ist noch keine echte Wiederherstellung.';
    const button=document.createElement('button');button.type='button';button.id='backupInspect';button.className='btn alt';button.textContent='Sicherungen anzeigen';
    const result=document.createElement('div');result.id='backupInspectResults';result.setAttribute('aria-live','polite');
    button.addEventListener('click',async()=>{
      if(!token){result.textContent='Bitte zuerst mit Dropbox verbinden.';return}
      button.disabled=true;result.textContent='Sicherungen werden gesucht …';
      try{
        const files=(await list()).filter(f=>f['.tag']==='file'&&/^(sicherung_\d{4}-\d{2}-\d{2}|monatssicherung_\d{4}-\d{2})\.json$/.test(f.name)).sort((a,b)=>b.name.localeCompare(a.name));
        result.replaceChildren();if(!files.length){result.textContent='Keine Sicherungen gefunden.';return}
        for(const f of files){
          const line=document.createElement('div');line.style.cssText='padding:10px 0;border-bottom:1px solid #e5e7eb';
          const label=document.createElement('strong');label.textContent=f.name+' ';
          const inspect=document.createElement('button');inspect.type='button';inspect.className='btn alt';inspect.textContent='Prüfen / herunterladen';
          const details=document.createElement('div');details.className='muted';
          inspect.addEventListener('click',async()=>{inspect.disabled=true;details.textContent='Sicherung wird geprüft …';try{
            const data=await download(f.path_lower);
            if(!data||data.format!=='weigoldt-backup-v1'||!Array.isArray(data.sourceFiles)||!data.sourceFiles.some(x=>x.name==='historie.json'&&Array.isArray(x.content?.rows)))throw Error('Sicherungsformat oder Historie ungültig');
            const names=data.sourceFiles.map(x=>x.name);if(new Set(names).size!==names.length||data.sourceFiles.some(x=>!x.name||!Object.hasOwn(x,'content')))throw Error('Unvollständige Dateiliste');
            const count=data.sourceFiles.find(x=>x.name==='historie.json').content.rows.length;
              // Test restoration only: replay snapshot in memory, never write to Dropbox.
              const restored=new Map(data.sourceFiles.find(x=>x.name==='historie.json').content.rows.map(r=>[String(r[0]),r]));
              const additions=data.sourceFiles.filter(x=>/^buchung_.*\.json$/.test(x.name));
              for(const x of additions){const r=x.content?.row;if(Array.isArray(r)&&r.length>=8)restored.set(String(r[0]),r)}
              const edits=data.sourceFiles.filter(x=>/^aenderung_.*\.json$/.test(x.name)).sort((a,b)=>String(a.content?.at||'').localeCompare(String(b.content?.at||''))||a.name.localeCompare(b.name));
              const parents=new Map(),removed=new Set();let conflicts=0;
              for(const x of edits){const ev=x.content,id=String(ev?.target||'');if(!restored.has(id)&&!removed.has(id))continue;
                if(removed.has(id)){if(ev.action!=='delete')conflicts++;continue}
                if(Object.hasOwn(ev,'parent')&&ev.parent!==(parents.get(id)||null)){conflicts++;continue}
                if(ev.action==='delete'){restored.delete(id);removed.add(id)}
                else if(ev.action==='edit'&&Array.isArray(ev.row)&&String(ev.row[0])===id)restored.set(id,ev.row);
                else continue;
                parents.set(id,x.name);
              }
              const liveCount=rows.length;
              const currentRows=new Map(rows.map(r=>[String(r[0]),r]));
              const added=[...currentRows].filter(([id])=>!restored.has(id));
              const missing=[...restored].filter(([id])=>!currentRows.has(id));
              const modified=[...currentRows].filter(([id,r])=>restored.has(id)&&JSON.stringify(r)!==JSON.stringify(restored.get(id)));


            details.textContent=`Test-Wiederherstellung (ohne Dropbox-Änderung): ${restored.size.toLocaleString('de-DE')} Buchungen in der Sicherung, aktuell ${liveCount.toLocaleString('de-DE')}. ${conflicts} mögliche Konflikte bei der Simulation. Erstellt: ${data.createdAt||'unbekannt'} · ${count.toLocaleString('de-DE')} historische Buchungen · ${names.length} Quelldateien. `;
              const comparison=document.createElement('div');comparison.style.cssText='margin:10px 0;padding:12px;border-radius:10px;background:#f0f6ff;color:#173b62';
              const heading=document.createElement('strong');heading.textContent='Änderungsvergleich zur aktuellen App';comparison.append(heading);
              const summary=document.createElement('p');summary.textContent=`Neu seit Sicherung: ${added.length} · In Sicherung, aktuell nicht vorhanden: ${missing.length} · Inhaltlich unterschiedlich: ${modified.length}.`;
              comparison.append(summary);
              function showExamples(label,items){if(!items.length)return;const block=document.createElement('details');const title=document.createElement('summary');title.textContent=label+' (erste 10)';block.append(title);
                const ul=document.createElement('ul');for(const [id,r] of items.slice(0,10)){const li=document.createElement('li');li.textContent=`${String(r[1]||'')} · ${String(r[4]||'')} · ${eur(Number(r[3])||0)} · ID ${id}`;ul.append(li)}block.append(ul);comparison.append(block)}
              showExamples('Neue Buchungen',added);showExamples('Nicht mehr vorhandene Buchungen',missing);showExamples('Veränderte Buchungen',modified);
              const caution=document.createElement('p');caution.textContent='Hinweis: Der Vergleich ist eine Vorschau. Umbenannte Kategorien können als Änderungen erscheinen. Es werden keine Daten wiederhergestellt.';comparison.append(caution);
              details.append(comparison);

            const a=document.createElement('a');a.textContent='Geprüfte Sicherung herunterladen';a.className='btn alt';
            const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));a.href=url;a.download=f.name;
            a.addEventListener('click',()=>setTimeout(()=>URL.revokeObjectURL(url),60000),{once:true});details.append(a);
              const stage=document.createElement('button');stage.type='button';stage.className='btn alt';stage.textContent='Wiederherstellung sicher testen';
              const stageInfo=document.createElement('p');stageInfo.className='muted';stageInfo.textContent='Testet die Wiederherstellung in einer getrennten Dropbox-Testdatei. Eure aktuellen Buchungen bleiben unverändert.';
              stage.addEventListener('click',async()=>{
                if(conflicts>0){stageInfo.textContent='Test abgebrochen: Die Sicherung enthält mögliche Konflikte.';return}
                if(!confirm('Test-Wiederherstellung vorbereiten? Die aktiven Buchungen bleiben unverändert.'))return;
                if(prompt('Zur Bestätigung WIEDERHERSTELLEN eingeben:')!=='WIEDERHERSTELLEN'){stageInfo.textContent='Abgebrochen: Bestätigung fehlt.';return}
                stage.disabled=true;stageInfo.textContent='Sicherheitskopie und Testdatei werden erstellt …';
                try{
                  const before=await list(),beforeSignature=signature(before);
                  if(beforeSignature!==lastSignature)throw Error('Dropbox-Daten haben sich geändert. Bitte erst aktualisieren.');
                  const sources=before.filter(isJournalFile).sort((a,b)=>a.name.localeCompare(b.name));
                  if(!sources.some(x=>x.name==='historie.json'))throw Error('Aktuelle Historie fehlt.');
                  const saved=[];
                  for(const f of sources){const value=await download(f.path_lower);saved.push({name:f.name,rev:f.rev,content:value})}
                  if(signature(await list())!==beforeSignature)throw Error('Während der Sicherung wurden Daten geändert.');
                  const currentBackup={format:'weigoldt-backup-v1',createdAt:new Date().toISOString(),sourceFiles:saved};
                  const id=crypto.randomUUID();
                  const backupPath='/vor_wiederherstellung_'+id+'.json';
                  await upload(backupPath,currentBackup);
                  const checkBackup=await download(backupPath);
                  if(!checkBackup||checkBackup.sourceFiles?.length!==saved.length)throw Error('Sicherheitskopie konnte nicht geprüft werden.');
                  const stagePath='/wiederherstellung_test_'+id+'.json';
                  await upload(stagePath,{format:'weigoldt-restore-test-v1',createdAt:new Date().toISOString(),sourceBackup:f.name,selectedBackup:data,activeBackup:backupPath,previewCount:restored.size});
                  const test=await download(stagePath);
                  if(!test||test.format!=='weigoldt-restore-test-v1'||test.previewCount!==restored.size)throw Error('Testdatei konnte nicht verifiziert werden.');
                  if(signature(await list())!==beforeSignature)throw Error('Aktive Buchungen wurden zwischenzeitlich geändert. Bitte prüfen.');
                  stageInfo.textContent='Test erfolgreich: Sicherheitskopie und getrennte Testdatei in Dropbox geprüft. Die aktive Historie wurde nicht überschrieben.';
                }catch(err){stageInfo.textContent='Test fehlgeschlagen: '+err.message+' Aktive Buchungen wurden von dieser Funktion nicht überschrieben.'}
                finally{stage.disabled=false}
              });
              details.append(stage,stageInfo);
              const merge=document.createElement('button');merge.type='button';merge.className='btn alt';merge.textContent='Zusammengeführte Sicherung herunterladen';
              const mergeInfo=document.createElement('p');mergeInfo.className='muted';mergeInfo.textContent='Erstellt eine separate JSON-Datei mit aktuellen und gesicherten Quelldateien. Es werden keine aktiven Dropbox-Dateien geändert.';
              merge.addEventListener('click',async()=>{
                merge.disabled=true;mergeInfo.textContent='Aktuelle Quelldateien werden verglichen …';
                try{
                  if(conflicts)throw Error('Sicherung enthält mögliche Konflikte.');
                  const before=await list(),sig=signature(before);if(sig!==lastSignature)throw Error('Dropbox-Daten haben sich geändert. Bitte aktualisieren.');
                  const existing=before.filter(isJournalFile).sort((a,b)=>a.name.localeCompare(b.name));
                  const merged=new Map();
                  for(const x of data.sourceFiles){if(!isJournalFile({'.tag':'file',name:x.name})||!x.content)throw Error('Ungültige Quelldatei in Sicherung: '+x.name);merged.set(x.name,x)}
                  let currentCount=0,backupOnly=merged.size;
                  for(const f of existing){const content=await download(f.path_lower);if(content===null)throw Error('Quelldatei nicht lesbar: '+f.name);const previous=merged.get(f.name);if(previous&&JSON.stringify(previous.content)!==JSON.stringify(content)){throw Error('Abweichender Inhalt bei gleicher Datei: '+f.name+'; manuelle Prüfung nötig.')}if(previous)backupOnly--;merged.set(f.name,{name:f.name,rev:f.rev,content});currentCount++}
                  if(signature(await list())!==sig)throw Error('Daten während des Vergleichs geändert.');
                  const out={format:'weigoldt-backup-v1',createdAt:new Date().toISOString(),sourceFiles:[...merged.values()].sort((a,b)=>a.name.localeCompare(b.name))};
                  const blob=new Blob([JSON.stringify(out)],{type:'application/json'}),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='Weigoldt_Zusammengefuehrte_Sicherung.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
                  mergeInfo.textContent=`Zusammengeführte Sicherung heruntergeladen: ${currentCount} aktuelle Quelldateien und ${backupOnly} nur in der Sicherung vorhandene Dateien. Bitte mit dem separaten Prüfprogramm kontrollieren. Keine Dropbox-Buchungen verändert.`;
                }catch(e){mergeInfo.textContent='Zusammenführung abgebrochen: '+e.message}
                finally{merge.disabled=false}
              });
              details.append(merge,mergeInfo);


          }catch(e){details.textContent='Prüfung fehlgeschlagen: '+e.message}finally{inspect.disabled=false}});
          line.append(label,inspect,details);result.append(line);
        }
      }catch(e){result.textContent='Sicherungen konnten nicht geladen werden: '+e.message}finally{button.disabled=false}
    });
    card.append(title,info,button,result);settings.prepend(card);
  }
  addRestorePreview();
  function addPlanningSettings(){
    const settings=$('settings');if(!settings||$('wfBudgetCard'))return;
    const card=document.createElement('section');card.id='wfBudgetCard';card.className='card';
    card.innerHTML='<h2>Monatsbudgets je Kategorie</h2><p>Budget pro Ausgabenkategorie in Euro. Die Werte werden als neue Dateien in Dropbox gespeichert.</p><label>Kategorie <select id="wfBudgetCategory"></select></label><label> Monatsbudget (€) <input id="wfBudgetAmount" type="number" min="0" step="0.01"></label><button id="wfBudgetSave" type="button" class="btn alt">Budget speichern</button><div id="wfBudgetOverview" aria-live="polite"></div>';
    const recur=document.createElement('section');recur.className='card';recur.innerHTML='<h2>Wiederkehrende Buchungen</h2><p>Vorlagen werden nur nach ausdrücklicher Bestätigung als Buchung gespeichert.</p><label>Bezeichnung <input id="wfRepeatLabel"></label><label>Betrag (€) <input id="wfRepeatAmount" type="number" min="0.01" step="0.01"></label><label>Kategorie <select id="wfRepeatCategory"></select></label><label>Intervall <select id="wfRepeatCycle"><option value="1">Monatlich</option><option value="3">Vierteljährlich</option><option value="12">Jährlich</option></select></label><label>Nächste Fälligkeit <input type="date" id="wfRepeatDue"></label><button type="button" class="btn alt" id="wfRepeatSave">Vorlage speichern</button><button type="button" class="btn alt" id="wfRepeatCancel">Bearbeitung abbrechen</button><div id="wfRepeatList" aria-live="polite"></div>';
    settings.prepend(recur);settings.prepend(card);
    $('wfBudgetSave').addEventListener('click',async()=>{const category=$('wfBudgetCategory').value,amount=Number($('wfBudgetAmount').value);if(!category||!Number.isFinite(amount)||amount<0||amount>10000000)return status('Budgetbetrag prüfen.');try{await upload('/budget_'+crypto.randomUUID()+'.json',{category,cents:Math.round(amount*100),at:new Date().toISOString()});await load();status('Monatsbudget gespeichert.')}catch(e){status('Budget fehlgeschlagen: '+e.message)}});
    $('wfRepeatSave').addEventListener('click',async()=>{const label=$('wfRepeatLabel').value.trim(),category=$('wfRepeatCategory').value,amount=Number($('wfRepeatAmount').value),due=$('wfRepeatDue').value,cycle=Number($('wfRepeatCycle').value);if(!label||!category||!/^\d{4}-\d{2}-\d{2}$/.test(due)||!Number.isFinite(amount)||amount<=0||amount>10000000)return status('Wiederholung: Angaben prüfen.');const id=$('wfRepeatSave').dataset.editId||crypto.randomUUID();try{await upload('/regel_'+crypto.randomUUID()+'.json',{id,label,category,cents:Math.round(amount*100),cycle,due});delete $('wfRepeatSave').dataset.editId;$('wfRepeatSave').textContent='Vorlage speichern';await load();status('Vorlage gespeichert.')}catch(e){status('Vorlage fehlgeschlagen: '+e.message)}});
    $('wfRepeatCancel').addEventListener('click',()=>{delete $('wfRepeatSave').dataset.editId;$('wfRepeatSave').textContent='Vorlage speichern'});
      $('wfBudgetCategory').addEventListener('change',()=>{$('wfBudgetAmount').value=Object.hasOwn(budgets,$('wfBudgetCategory').value)?(budgets[$('wfBudgetCategory').value]/100).toFixed(2):''});
      $('wfRepeatList').addEventListener('click',async e=>{const edit=e.target.closest('[data-edit-repeat]'),disable=e.target.closest('[data-disable-repeat]');if(!edit&&!disable)return;const r=recurring.find(x=>x.id===(edit||disable).dataset[edit?'editRepeat':'disableRepeat']);if(!r)return;if(edit){$('wfRepeatLabel').value=r.label;$('wfRepeatAmount').value=(r.cents/100).toFixed(2);$('wfRepeatCategory').value=r.category;$('wfRepeatCycle').value=r.cycle;$('wfRepeatDue').value=r.due;$('wfRepeatSave').dataset.editId=r.id;$('wfRepeatSave').textContent='Änderung speichern';return}if(!confirm('Diese Vorlage deaktivieren? Bereits gebuchte Ausgaben bleiben erhalten.'))return;try{await upload('/regel_'+crypto.randomUUID()+'.json',{id:r.id,disabled:true,at:new Date().toISOString()});await load()}catch(err){status('Deaktivierung fehlgeschlagen: '+err.message)}});
      $('wfRepeatList').addEventListener('click',async e=>{const b=e.target.closest('[data-confirm-repeat]');if(!b)return;const r=recurring.find(x=>x.id===b.dataset.confirmRepeat);if(!r)return;const date=b.dataset.due;if(!confirm(`Buchung ${r.label} am ${date} über ${eur(r.cents)} erfassen?`))return;try{const id='regel_'+r.id+'_'+date;const path='/buchung_'+id+'.json';const files=await list();if(files.some(f=>f.path_lower===path.toLowerCase()))return status('Diese Fälligkeit wurde bereits gebucht.');await upload(path,{row:[id,date,'Ausgabe',-r.cents,r.category,'','',r.label]});await load();status('Wiederkehrende Buchung gespeichert.');}catch(err){status('Buchung fehlgeschlagen: '+err.message)}});
  }
  function renderPlanning(){if(!$('wfBudgetCard'))return;const cats=[...new Set(rows.filter(r=>r[2]==='Ausgabe').map(r=>r[4]))].sort((a,b)=>a.localeCompare(b,'de'));for(const id of ['wfBudgetCategory','wfRepeatCategory']){const el=$(id),selected=el.value;el.replaceChildren(...cats.map(x=>new Option(x,x)));if(cats.includes(selected))el.value=selected}const month=$('month').value;const box=$('wfBudgetOverview');box.replaceChildren();for(const [cat,cents] of Object.entries(budgets).sort()){const spent=sum(rows.filter(r=>r[2]==='Ausgabe'&&r[4]===cat&&r[1].startsWith(month)));const line=document.createElement('p');line.textContent=`${cat}: ${eur(spent)} von ${eur(cents)} (${eur(cents-spent)} übrig)`;if(spent>cents)line.style.color='#b42336';box.append(line)}
    const out=$('wfRepeatList');out.replaceChildren();for(const r of recurring){const title=document.createElement('p');title.textContent=`${r.label} · ${eur(r.cents)} · `;for(const [txt,attr] of [['Bearbeiten','editRepeat'],['Deaktivieren','disableRepeat']]){const btn=document.createElement('button');btn.type='button';btn.className='btn alt';btn.textContent=txt;btn.dataset[attr]=r.id;title.append(btn)}out.append(title);const date=r.due;if(!/^\d{4}-\d{2}-\d{2}$/.test(date))continue;const due=new Date(date+'T12:00:00');if(!Number.isFinite(due.getTime()))continue;const today=new Date();const list=[];for(let n=0;n<24;n++){const d=new Date(due);d.setMonth(d.getMonth()+n*r.cycle);if(d>today)break;list.push(d.toISOString().slice(0,10))}for(const dt of list.slice(-5)){if(rows.some(x=>String(x[0])==='regel_'+r.id+'_'+dt))continue;const row=document.createElement('p');row.textContent=`${r.label} · ${dt} · ${eur(r.cents)} `;const btn=document.createElement('button');btn.type='button';btn.className='btn alt';btn.textContent='Jetzt buchen';btn.dataset.confirmRepeat=r.id;btn.dataset.due=dt;row.append(btn);out.append(row)}}
  }
  addPlanningSettings();

function signature(files){return files.filter(f=>f['.tag']==='file'&&(f.name==='historie.json'||f.name.startsWith('buchung_')||f.name.startsWith('aenderung_')||f.name.startsWith('verwaltung_')||f.name.startsWith('budget_')||f.name.startsWith('regel_'))).map(f=>f.name+':'+(f.rev||'')).sort().join('|')}
async function checkUpdates(){if(!token||syncBusy||document.visibilityState!=='visible')return;syncBusy=true;try{const files=await list();const current=signature(files);syncBusy=false;if(current!==lastSignature){if(editingId||document.activeElement?.closest('#entry')){status('Neue Dropbox-Daten vorhanden. Bitte Bearbeitung abschließen und unter Einstellungen aktualisieren.');return}await load()}else{lastSync=Date.now()}}catch(e){status('Automatische Aktualisierung fehlgeschlagen: '+e.message)}finally{syncBusy=false}}
setInterval(checkUpdates,120000);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&Date.now()-lastSync>30000)checkUpdates()});
function showConnected(){$('connect').classList.add('hidden');$('main').classList.remove('hidden');$('nav').classList.remove('hidden')}
const today=new Date(),localDate=new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().slice(0,10);
$('date').value=localDate;$('month').value=localDate.slice(0,7);
function shift(n){const [y,m]=$('month').value.split('-').map(Number);if(!y||!m)return;const d=new Date(y,m-1+n,1);$('month').value=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');dashboard()}
$('prev').addEventListener('click',()=>shift(-1));$('next').addEventListener('click',()=>shift(1));$('month').addEventListener('change',()=>{dashboard();renderPlanning()});
function bars(id,entries,limit=5){const top=[...entries].filter(x=>x[1]>0).sort((a,b)=>b[1]-a[1]).slice(0,limit),max=top[0]?.[1]||1;$(id).innerHTML=top.length?top.map(([c,v])=>`<div class="barrow" ${id==='bars'?`data-category="${safe(c)}" role="button" tabindex="0" title="Buchungen anzeigen"`: ''}><span>${safe(c)}</span><div class="track"><div class="bar" style="width:${100*v/max}%"></div></div><b>${eur(v)}</b></div>`).join(''):'<p class="empty">Keine Ausgaben vorhanden.</p>'}
$('bars').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.target.closest('[data-category]')?.click()}});$('bars').addEventListener('click',e=>{const b=e.target.closest('[data-category]');if(!b)return;const category=b.dataset.category,month=$('month').value;bookPage=0;for(const suffix of ['Min','Max','Note'])$('book'+suffix).value='';$('bookFrom').value=month+'-01';const [y,m]=month.split('-').map(Number);$('bookTo').value=month+'-'+String(new Date(y,m,0).getDate()).padStart(2,'0');$('bookType').value='Ausgabe';filterCategories('book');$('bookCategory').value=category;tab('searchpage');bookings()});
function renderDashboardBudgets(month){
    let card=$('wfDashboardBudgets');if(!card){card=document.createElement('section');card.id='wfDashboardBudgets';card.className='card';const heading=document.createElement('h2');heading.textContent='Monatsbudgets';card.append(heading);const dashboard=$('dashboard');const target=$('bars')?.closest('.card');if(target&&target.parentElement===dashboard)target.after(card);else dashboard.append(card)}
    card.querySelectorAll('.wf-budget-item,.wf-budget-empty').forEach(x=>x.remove());
    const entries=Object.entries(budgets).sort((a,b)=>a[0].localeCompare(b[0],'de'));
    if(!entries.length){const empty=document.createElement('p');empty.className='wf-budget-empty muted';empty.textContent='Noch keine Monatsbudgets festgelegt. Unter Einstellungen kannst du Budgets pro Kategorie anlegen.';card.append(empty);return}
    for(const [category,limit] of entries){const spent=sum(rows.filter(r=>r[2]==='Ausgabe'&&r[4]===category&&r[1].startsWith(month)));const percent=limit>0?spent/limit*100:(spent>0?100:0);const color=spent>limit?'#c2414b':percent>=80?'#d28b24':'#16866c';const item=document.createElement('div');item.className='wf-budget-item';item.style.cssText='margin:14px 0;padding:13px;border:1px solid #e2eaf3;border-radius:13px;background:#fbfdff';const title=document.createElement('div');title.style.cssText='display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-weight:650';const name=document.createElement('span');name.textContent=category;const amount=document.createElement('span');amount.textContent=eur(spent)+' / '+eur(limit);title.append(name,amount);const track=document.createElement('div');track.style.cssText='height:9px;border-radius:9px;background:#e4ebf5;overflow:hidden;margin:10px 0';const bar=document.createElement('div');bar.style.cssText=`height:100%;width:${Math.min(100,Math.max(0,percent))}%;background:${color};border-radius:9px`;track.append(bar);const rest=document.createElement('div');rest.style.cssText='font-size:13px';rest.style.color=color;rest.textContent=spent>limit?eur(spent-limit)+' über Budget':eur(limit-spent)+' verfügbar';item.append(title,track,rest);card.append(item)}
  }
  function dashboard(){const month=$('month').value;if(!/^\d{4}-\d{2}$/.test(month))return;const list=rows.filter(r=>r[1].startsWith(month)).sort((a,b)=>b[1].localeCompare(a[1]));const ex=list.filter(r=>r[2]==='Ausgabe'),inc=list.filter(r=>r[2]!=='Ausgabe'),expense=sum(ex),income=sum(inc);$('expense').textContent=eur(expense);$('income').textContent=eur(income);$('balance').textContent=eur(income-expense);$('balance').style.color=income-expense>=0?'#16866c':'#cf4e5a';const cats=new Map();for(const r of ex)cats.set(r[4],(cats.get(r[4])||0)+Math.abs(r[3]));bars('bars',cats,10);renderDashboardBudgets(month);$('recent').innerHTML=list.length?list.slice(0,6).map(r=>`<div class="entry"><div class="txt"><b>${safe(r[4])}</b><small>${safe(r[1].split('-').reverse().join('.'))} · ${safe(r[7]||r[5]||'')}</small></div><span class="money ${r[2]==='Ausgabe'?'neg':'pos'}">${r[2]==='Ausgabe'?'−':'+'}${eur(Math.abs(r[3]))}</span></div>`).join(''):'<p class="empty">Keine Buchungen in diesem Monat.</p>'}
function tab(name){page=name;for(const id of ['dashboard','bookings','searchpage','analysis','settings'])$(id).classList.toggle('hidden',id!==name);document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===name));window.scrollTo({top:0,behavior:'smooth'})}
document.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>{tab(b.dataset.page);if(b.dataset.page==='searchpage')bookings()}));$('quickadd').addEventListener('click',()=>tab('bookings'));
function makeFilters(prefix){$(prefix+'Filters').innerHTML=`<div class="row"><div class="field"><label for="${prefix}From">Datum von</label><input id="${prefix}From" type="date"></div><div class="field"><label for="${prefix}To">Datum bis</label><input id="${prefix}To" type="date"></div><div class="field"><label for="${prefix}Type">Art</label><select id="${prefix}Type"><option value="*">Alle</option><option>Ausgabe</option><option>Einnahmen</option></select></div><div class="field"><label for="${prefix}Min">Betrag ab (€)</label><input id="${prefix}Min" type="number" min="0" step="0.01"></div><div class="field"><label for="${prefix}Max">Betrag bis (€)</label><input id="${prefix}Max" type="number" min="0" step="0.01"></div><div class="field"><label for="${prefix}Category">Kategorie</label><select id="${prefix}Category"><option value="*">Alle</option></select></div><div class="field"><label for="${prefix}Person">Person / Zuordnung</label><select id="${prefix}Person"><option value="*">Alle</option></select></div><div class="field"><label for="${prefix}Note">Notiz</label><input id="${prefix}Note"></div></div><button class="btn alt" id="${prefix}Reset">Filter zurücksetzen</button>`;for(const suffix of ['From','To','Type','Min','Max','Category','Person','Note'])$(prefix+suffix).addEventListener('input',()=>{if(suffix==='Type'){filterCategories(prefix);if(prefix==='book')bookPage=0}if(prefix==='book'){if(suffix!=='Type')bookPage=0;bookings()}else analysis()});$(prefix+'Reset').addEventListener('click',()=>{for(const suffix of ['From','To','Min','Max','Note'])$(prefix+suffix).value='';for(const suffix of ['Type','Category','Person'])$(prefix+suffix).value='*';filterCategories(prefix);if(prefix==='book'){bookPage=0;bookings()}else analysis()})}
makeFilters('book');makeFilters('analysis');
(function addSearchControls(){const filters=$('bookFilters');if(!filters)return;const area=document.createElement('div');area.className='row';const field=document.createElement('div');field.className='field';const label=document.createElement('label');label.htmlFor='bookSort';label.textContent='Sortieren nach';const select=document.createElement('select');select.id='bookSort';for(const [value,name] of [['date-desc','Datum (neueste zuerst)'],['type','Art'],['amount-asc','Betrag aufsteigend'],['amount-desc','Betrag absteigend'],['category','Kategorie'],['person','Person / Zuordnung']])select.add(new Option(name,value));select.addEventListener('change',()=>{bookPage=0;bookings()});field.append(label,select);const newButton=document.createElement('button');newButton.type='button';newButton.className='btn';newButton.textContent='＋ Neue Buchung';newButton.addEventListener('click',()=>{resetEditor();tab('bookings');$('amount').focus()});area.append(field,newButton);filters.append(area)})();
function refreshCategoryChoices(available){const categories=available||[...new Set([...rows.map(r=>r[4]),...extraCategories].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'de')),kind=$('kind').value,selected=$('category').value;const filtered=categories.filter(x=>kind==='Einnahmen'?incomeCategoryNames.has(x):!incomeCategoryNames.has(x));$('category').replaceChildren(new Option('Kategorie wählen',''),...filtered.map(x=>new Option(x,x)));if(filtered.includes(selected))$('category').value=selected}
$('kind').addEventListener('change',()=>refreshCategoryChoices());
function choices(){const cats=[...new Set([...rows.map(r=>r[4]),...extraCategories].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'de')),persons=[...new Set([...rows.map(r=>String(r[5]||'').trim()),...extraPersons].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'de'));refreshCategoryChoices(cats);$('persons').replaceChildren(...persons.map(x=>new Option(x,x)));for(const prefix of ['book','analysis'])for(const [suffix,items] of [['Category',cats],['Person',persons]]){const el=$(prefix+suffix),old=el.value;el.replaceChildren(new Option('Alle','*'));if(suffix==='Person')el.add(new Option('Ohne Zuordnung',''));for(const x of items)el.add(new Option(x,x));if([...el.options].some(o=>o.value===old))el.value=old}filterCategories('book');filterCategories('analysis')}
function filterCategories(prefix){const el=$(prefix+'Category'),old=el.value,type=$(prefix+'Type').value;const cats=[...new Set([...rows.map(r=>r[4]),...extraCategories].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'de')).filter(c=>type==='*'||(type==='Einnahmen'?incomeCategoryNames.has(c):!incomeCategoryNames.has(c)));el.replaceChildren(new Option('Alle','*'),...cats.map(c=>new Option(c,c)));el.value=cats.includes(old)?old:'*'}
  function searchSummary(list,pages){const ex=sum(list.filter(r=>r[2]==='Ausgabe')),inc=sum(list.filter(r=>r[2]!=='Ausgabe')),type=$('bookType').value;const box=$('bookCount');box.replaceChildren();box.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:9px;margin:12px 0';const entries=[['Treffer',list.length.toLocaleString('de-DE')],...(type==='Einnahmen'?[['Einnahmen',eur(inc)]]:type==='Ausgabe'?[['Ausgaben',eur(ex)]]:[['Einnahmen',eur(inc)],['Ausgaben',eur(ex)]]),['Seite',`${bookPage+1} / ${pages}`]];for(const [label,value] of entries){const card=document.createElement('div');card.style.cssText='background:#f1f7ff;border:1px solid #dbeafe;border-radius:12px;padding:12px;color:#173c68';const small=document.createElement('div');small.textContent=label;small.style.cssText='font-size:12px;margin-bottom:5px';const strong=document.createElement('strong');strong.textContent=value;strong.style.cssText='font-size:17px';card.append(small,strong);box.append(card)}}
  function filtered(prefix){const from=$(prefix+'From').value,to=$(prefix+'To').value,type=$(prefix+'Type').value,minText=$(prefix+'Min').value,maxText=$(prefix+'Max').value,cat=$(prefix+'Category').value,person=$(prefix+'Person').value,note=$(prefix+'Note').value.toLocaleLowerCase('de');const min=minText===''?null:Number(minText),max=maxText===''?null:Number(maxText);if((from&&to&&from>to)||(min!==null&&(!Number.isFinite(min)||min<0))||(max!==null&&(!Number.isFinite(max)||max<0))||(min!==null&&max!==null&&min>max))return [];return rows.filter(r=>(!from||r[1]>=from)&&(!to||r[1]<=to)&&(type==='*'||r[2]===type)&&(min===null||Math.abs(r[3])>=Math.round(min*100))&&(max===null||Math.abs(r[3])<=Math.round(max*100))&&(cat==='*'||r[4]===cat)&&(person==='*'||String(r[5]||'').trim()===person)&&(!note||String(r[7]||'').toLocaleLowerCase('de').includes(note)))}
function bookings(){const list=filtered('book');const mode=$('bookSort')?.value||'date-desc';const text=(v)=>String(v||'');const compare=(a,b)=>{switch(mode){case 'type':return text(a[2]).localeCompare(text(b[2]),'de')||text(b[1]).localeCompare(text(a[1]));case 'amount-asc':return Math.abs(a[3])-Math.abs(b[3]);case 'amount-desc':return Math.abs(b[3])-Math.abs(a[3]);case 'category':return text(a[4]).localeCompare(text(b[4]),'de')||text(b[1]).localeCompare(text(a[1]));case 'person':return text(a[5]).localeCompare(text(b[5]),'de')||text(b[1]).localeCompare(text(a[1]));default:return text(b[1]).localeCompare(text(a[1]))}};list.sort(compare);const pages=Math.max(1,Math.ceil(list.length/50));bookPage=Math.min(bookPage,pages-1);const ex=sum(list.filter(r=>r[2]==='Ausgabe')),inc=sum(list.filter(r=>r[2]!=='Ausgabe'));searchSummary(list,pages);let controls=$('wfBookPages');if(!controls){controls=document.createElement('div');controls.id='wfBookPages';controls.style.cssText='display:flex;gap:12px;align-items:center;justify-content:center;margin:12px 0';$('bookResults').after(controls)}controls.replaceChildren();const prev=document.createElement('button'),next=document.createElement('button');prev.type=next.type='button';prev.className=next.className='btn alt';prev.textContent='Zurück';next.textContent='Weiter';prev.disabled=bookPage===0;next.disabled=bookPage>=pages-1;prev.addEventListener('click',()=>{bookPage--;bookings()});next.addEventListener('click',()=>{bookPage++;bookings()});controls.append(prev,next);$('bookResults').innerHTML=list.slice(bookPage*50,bookPage*50+50).map(r=>`<div class="result"><div><b>${safe(r[4])}</b><small>${safe(r[1])} · ${safe(r[5]||'')} · ${safe(r[7]||'')}</small></div><div><strong class="${r[2]==='Ausgabe'?'neg':'pos'}">${eur(r[3])}</strong><div style="display:flex;gap:5px;margin-top:6px"><button type="button" class="btn alt" data-edit="${safe(r[0])}">✎</button><button type="button" class="btn danger" data-delete="${safe(r[0])}">✕</button></div></div></div>`).join('')||'<p class="empty">Keine Buchungen gefunden.</p>'}
function analysis(){const list=filtered('analysis'),ex=list.filter(r=>r[2]==='Ausgabe'),inc=list.filter(r=>r[2]!=='Ausgabe');$('analysisTotals').textContent=`${list.length.toLocaleString('de-DE')} Buchungen · Ausgaben ${eur(sum(ex))} · Einnahmen ${eur(sum(inc))}`;const years=new Map(),cats=new Map();for(const r of ex){const year=r[1].slice(0,4);years.set(year,(years.get(year)||0)+Math.abs(r[3]));cats.set(r[4],(cats.get(r[4])||0)+Math.abs(r[3]))}bars('years',years,30);bars('analysisBars',cats,50)}
function render(){choices();dashboard();bookings();analysis();manageOptions();const c=$('conflicts');c.classList.toggle('hidden',!conflictEvents.length);c.textContent=conflictEvents.length?'Konflikte erkannt: '+conflictEvents.map(x=>'Buchung '+x.id+' ('+x.file+')').join(', ')+'. Die Änderungen sind in Dropbox erhalten, werden aber nicht automatisch zusammengeführt. Bitte vor weiteren Änderungen die betroffenen Buchungen prüfen.':''}
async function assertFresh(id){if(conflictEvents.some(c=>c.id===String(id)))throw Error('Für diese Buchung liegt bereits ein Konflikt vor. Bitte nicht weiter bearbeiten.');const files=await list();const current=files.filter(f=>f['.tag']==='file'&&f.name.startsWith('aenderung_')&&f.name.endsWith('.json')).sort((a,b)=>(a.server_modified||'').localeCompare(b.server_modified||'')||a.name.localeCompare(b.name));const snapshot=signature(files);if(snapshot!==lastSignature)throw Error('Dropbox-Daten haben sich geändert. Bitte erst „Daten aktualisieren“ wählen und dann erneut bearbeiten.');return latestEventById.get(String(id))||null}
function resetEditor(){editingId=null;$('entry').reset();$('date').value=localDate;$('entryTitle').textContent='Neue Buchung';$('entrySave').textContent='Buchung speichern';$('entryCancel').classList.add('hidden')}
$('entryCancel').addEventListener('click',resetEditor);
$('bookResults').addEventListener('click',async e=>{const edit=e.target.closest('[data-edit]'),del=e.target.closest('[data-delete]');if(!edit&&!del)return;const id=String((edit||del).dataset.edit||(edit||del).dataset.delete),r=rows.find(x=>String(x[0])===id);if(!r)return;if(edit){editingId=id;$('date').value=r[1];$('kind').value=r[2];refreshCategoryChoices();if(![...$('category').options].some(o=>o.value===r[4]))$('category').add(new Option(r[4]+' (bestehende Buchung)',r[4]));$('amount').value=(Math.abs(r[3])/100).toFixed(2);$('category').value=r[4];$('person').value=r[5];$('note').value=r[7];$('entryTitle').textContent='Buchung bearbeiten';$('entrySave').textContent='Änderungen speichern';$('entryCancel').classList.remove('hidden');tab('bookings');return}
if(!confirm('Diese Buchung wirklich aus dem Haushaltsbuch entfernen? Die ursprüngliche Datei bleibt als Sicherheitskopie erhalten.'))return;
try{const parent=await assertFresh(id);await upload('/aenderung_'+crypto.randomUUID()+'.json',{action:'delete',target:id,parent,at:new Date().toISOString()});await load();status('Buchung entfernt. Originaldaten bleiben erhalten.')}catch(err){status('Löschen fehlgeschlagen: '+err.message)}});
$('entry').addEventListener('submit',async e=>{e.preventDefault();const val=Number($('amount').value),type=$('kind').value,category=$('category').value.trim();if(!Number.isFinite(val)||val<=0||val>10000000||!category)return status('Bitte Betrag und Kategorie prüfen.');if(!editingId&&($('kind').value==='Einnahmen')!==incomeCategoryNames.has(category))return status('Bitte eine zur Buchungsart passende Kategorie wählen.');const id=editingId||crypto.randomUUID(),row=[id,$('date').value,type,Math.round(val*100)*(type==='Ausgabe'?-1:1),category,$('person').value.trim(),'',$('note').value.trim()];try{if(editingId){const parent=await assertFresh(id);await upload('/aenderung_'+crypto.randomUUID()+'.json',{action:'edit',target:id,parent,row,at:new Date().toISOString()});await load();status('Änderung in Dropbox gespeichert.')}else{const latest=signature(await list());if(latest!==lastSignature)throw Error('Dropbox-Daten haben sich geändert. Bitte aktualisieren und erneut speichern.');await upload('/buchung_'+id+'.json',{row});lastSignature=signature(await list());rows.push(row);render();status('Buchung in Dropbox gespeichert.')}resetEditor();tab('dashboard')}catch(err){status('Speichern fehlgeschlagen: '+err.message)}});

function manageOptions(){for(const [id,values] of [['manageCategory',[...new Set([...rows.map(r=>r[4]),...extraCategories].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'de'))],['managePerson',[...new Set([...rows.map(r=>String(r[5]||'').trim()),...extraPersons].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'de'))]]){const el=$(id),before=el.value;el.replaceChildren(...values.map(x=>new Option(x,x)));if(values.includes(before))el.value=before}}
async function manage(kind,action){const isCat=kind==='category',select=$(isCat?'manageCategory':'managePerson'),input=$(isCat?'categoryLabel':'personLabel'),old=select.value,name=input.value.trim(),index=isCat?4:5,extras=isCat?extraCategories:extraPersons,options=[...new Set([...rows.map(r=>String(r[index]||'').trim()),...extras].filter(Boolean))];if(action==='add'&&(!name||options.some(x=>x.toLocaleLowerCase('de')===name.toLocaleLowerCase('de'))))return status('Bitte einen neuen, eindeutigen Namen eingeben.');if(action==='rename'&&(!old||!name||options.some(x=>x!==old&&x.toLocaleLowerCase('de')===name.toLocaleLowerCase('de'))))return status('Bitte eine bestehende Auswahl und einen neuen, eindeutigen Namen eingeben.');if(action==='remove'&&(!old||rows.some(r=>String(r[index]||'').trim()===old)))return status('Entfernen nur möglich, wenn keine Buchung diesen Eintrag verwendet.');if(action!=='add'&&!confirm('Auswahl '+old+' '+(action==='rename'?'umbenennen':'entfernen')+'?'))return;try{await upload('/verwaltung_'+crypto.randomUUID()+'.json',{kind,action,old,name,at:new Date().toISOString()});await load();status('Änderung gespeichert. Andere Geräte bitte aktualisieren.');input.value=''}catch(err){status('Verwaltung fehlgeschlagen: '+err.message)}}
for(const [id,kind,action] of [['addCategory','category','add'],['renameCategory','category','rename'],['removeCategory','category','remove'],['addPerson','person','add'],['renamePerson','person','rename'],['removePerson','person','remove']])$(id).addEventListener('click',()=>manage(kind,action));
$('refresh').addEventListener('click',()=>load().catch(e=>status(e.message)));
$('logout').addEventListener('click',()=>{token='';sessionStorage.removeItem('wf_access');rows=[];cachePut('snapshot',null);$('connect').classList.remove('hidden');$('main').classList.add('hidden');$('nav').classList.add('hidden');status('Dropbox-Verbindung getrennt.')});
$('export').addEventListener('click',()=>{const quote=s=>'"'+String(s??'').replaceAll('"','""')+'"';const csv='Datum;Art;Betrag;Kategorie;Person;Notiz\r\n'+rows.map(r=>[r[1],r[2],(r[3]/100).toFixed(2).replace('.',','),r[4],r[5],r[7]].map(quote).join(';')).join('\r\n');const u=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=u;a.download='Weigoldt_Haushaltsbuch_Export.csv';a.click();setTimeout(()=>URL.revokeObjectURL(u),2000)});
previewCache().finally(()=>authorize().then(()=>token?load().catch(e=>{status('Offline-Vorschau: '+e.message);$('connect').classList.remove('hidden')}):status('Bitte mit Dropbox verbinden.')).catch(e=>status(e.message)));

(function moveDropboxLoginToSettings(){
  const settings=$('settings'), connect=$('connect');
  if(!settings||!connect)return;
  const section=document.createElement('section');
  section.className='card';
  section.style.cssText='margin:16px 0;max-width:100%;box-sizing:border-box';
  const title=document.createElement('h3');title.textContent='Dropbox-Verbindung';
  const btn=document.createElement('button');btn.type='button';btn.className='btn alt';
  btn.textContent='Dropbox-Anmeldung anzeigen';
  const slot=document.createElement('div');slot.style.cssText='max-width:100%;overflow-wrap:anywhere';
  section.append(title,btn,slot);
  settings.append(section);
  btn.addEventListener('click',()=>{
    slot.append(connect);
    connect.classList.remove('hidden');
    connect.style.cssText='position:static;inset:auto;transform:none;width:100%;max-width:100%;box-sizing:border-box;margin:12px 0;z-index:auto';
    connect.scrollIntoView({block:'nearest',behavior:'smooth'});
    const key=$('key');if(key)key.focus({preventScroll:true});
  });
})();
