'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, CalendarDays, MapPin, Plus, Upload } from 'lucide-react';
import { blankEvent, eventCategories, eventContentSchema, eventDateLabel, eventStatuses, eventSubmitSchema, municipalities, type CompanyEvent, type EventAction, type EventContent, type OwnEvents } from '@leek/contracts';
import type { PortalCompany } from '../../lib/portal';
import './event-portal.css';
type Fields=Partial<Record<keyof EventContent,string>>;
function price(value:string) { if(!value.trim())return null; if(!/^\d+(?:[.,]\d{1,2})?$/.test(value))throw new Error('Sisesta hind eurodes, kuni kaks komakohta.'); const result=Math.round(Number(value.replace(',','.'))*100);if(result>100_000_000)throw new Error('Hind on liiga suur.');return result; }
function EventPreview({content,company}:{content:EventContent;company:string}) {
 return <article className="panel event-preview">{content.photo&&<img className="event-cover" src={content.photo} alt="Ürituse kaanepildi eelvaade" width={900} height={450}/>}
  <span className="eyebrow">{content.category}</span><h2>{content.title||'Ürituse nimi'}</h2><p className="muted">Korraldaja: {company}</p>
  <div className="event-preview-facts"><p><CalendarDays size={18}/><span>{eventDateLabel(content.startsAt)}<br/>{eventDateLabel(content.endsAt)}<small>Eesti aeg</small></span></p><p><MapPin size={18}/><span>{[content.venue,content.municipality,content.address].filter(Boolean).join(', ')||'Toimumiskoht lisamata'}</span></p></div>
  <p><strong>{content.admission==='free'?'Tasuta':content.priceCents===null?'Hind korraldaja lehel':`Pilet alates ${new Intl.NumberFormat('et-EE',{style:'currency',currency:'EUR'}).format(content.priceCents/100)}`}</strong></p>
  <section><h3>Üritusest</h3><p className="event-description">{content.description||'Lisa ürituse kirjeldus.'}</p></section>
  <section><h3>Osalemine</h3>{content.participation==='none'?<p>Eelregistreerimine pole vajalik.</p>:<><p>{content.participation==='tickets'?'Piletimüük toimub korraldaja lehel.':'Registreerimine toimub korraldaja lehel.'}</p><p className="event-description">{content.externalUrl||'Link lisamata'}</p></>}</section>
  {(content.contactEmail||content.contactPhone)&&<section><h3>Korraldaja kontakt</h3><p>{content.contactEmail}<br/>{content.contactPhone}</p></section>}
 </article>;
}
export function EventPortal({company,initial,packageNames}:{company:PortalCompany;initial:OwnEvents;packageNames:string[]}) {
 const [items,setItems]=useState(initial.items),[canManage,setCanManage]=useState(initial.canManage);
 const [screen,setScreen]=useState<'list'|'edit'|'preview'>('list'),[selected,setSelected]=useState<CompanyEvent|null>(null);
 const [content,setContent]=useState<EventContent>(blankEvent),[priceInput,setPriceInput]=useState('');
 const [errors,setErrors]=useState<Fields>({}),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[query,setQuery]=useState(''),[filter,setFilter]=useState('all');
 const [cancelling,setCancelling]=useState(false),[reason,setReason]=useState('');
 const waiting=useRef(false),newId=useRef<string|null>(null),fileInput=useRef<HTMLInputElement>(null);
 useEffect(()=>{if(!dirty)return;const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[dirty]);
 const current=selected&&items.find(item=>item.id===selected.id);
 const visible=items.filter(item=>(filter==='all'||item.status===filter)&&item.content.title.toLocaleLowerCase('et').includes(query.toLocaleLowerCase('et')));
 const editable=canManage&&!current?.cancelledAt&&current?.status!=='pending';
 function change<K extends keyof EventContent>(key:K,value:EventContent[K]){setContent(old=>({...old,[key]:value}));setErrors(old=>({...old,[key]:undefined}));setDirty(true);setMessage('');}
 function reset(){setErrors({});setError('');setMessage('');setCancelling(false);setReason('');}
 function create(){reset();setSelected(null);newId.current=crypto.randomUUID();setContent(blankEvent());setPriceInput('');setDirty(false);setScreen('edit');}
 function open(item:CompanyEvent){reset();setSelected(item);setContent(item.content);setPriceInput(item.content.priceCents===null?'':String(item.content.priceCents/100));setDirty(false);setScreen('preview');}
 function back(){if(dirty&&!window.confirm('Kas lahkuda? Salvestamata muudatused kaovad.'))return;setDirty(false);setScreen('list');reset();}
 async function run(task:()=>Promise<void>){if(waiting.current)return;waiting.current=true;setBusy(true);setError('');setMessage('');try{await task();}catch(error){setError(error instanceof Error?error.message:'Toiming ebaõnnestus.');}finally{waiting.current=false;setBusy(false);}}
 async function send(action:EventAction){
  const response=await fetch(`/api/portal/company/${company.id}/events`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(action),signal:AbortSignal.timeout(18000)});
  const payload=await response.json().catch(()=>null);if(!response.ok){if(response.status===403)setCanManage(false);throw new Error(payload?.error??'Ürituse salvestamine ebaõnnestus.');}
  const item=payload as CompanyEvent;setItems(old=>[item,...old.filter(other=>other.id!==item.id)]);setSelected(item);return item;
 }
 function assembled(){return {...content,priceCents:content.admission==='free'?null:price(priceInput),externalUrl:content.participation==='none'?'':content.externalUrl};}
 async function save(action:'draft'|'submit'){await run(async()=>{
  const parsed=(action==='submit'?eventSubmitSchema:eventContentSchema).safeParse(assembled());
  if(!parsed.success){const fields:Fields={};for(const issue of parsed.error.issues)fields[issue.path[0] as keyof EventContent]=issue.message;setErrors(fields);setScreen('edit');throw new Error('Kontrolli märgitud välju.');}
  const item=await send({id:selected?.id??(newId.current??=crypto.randomUUID()),version:selected?.version??null,action,content:parsed.data});
  setContent(item.content);setDirty(false);setScreen('list');setFilter('all');setQuery('');setMessage(action==='submit'?'Üritus saadeti adminile ülevaatusele.':'Ürituse mustand salvestatud.');
 });}
 async function reload(){if(dirty&&!window.confirm('Laadida nimekiri uuesti? Salvestamata muudatused kaovad.'))return;await run(async()=>{
  const response=await fetch(`/api/portal/company/${company.id}/events`,{cache:'no-store',signal:AbortSignal.timeout(15000)});if(!response.ok)throw new Error('Üritusi ei saanud laadida.');const data:OwnEvents=await response.json();setItems(data.items);setCanManage(data.canManage);setDirty(false);setSelected(null);setScreen('list');
 });}
 async function upload(file?:File){if(!file)return;await run(async()=>{
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5*1024*1024)throw new Error('Vali JPG-, PNG- või WebP-pilt, kuni 5 MB.');
  const response=await fetch(`/api/portal/company/${company.id}/image`,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file,signal:AbortSignal.timeout(20000)});const data=await response.json().catch(()=>null);if(!response.ok)throw new Error(data?.error??'Pildi üleslaadimine ebaõnnestus.');change('photo',data.url);
 });}
 function field(name:'title'|'description'|'startsAt'|'endsAt'|'venue'|'address'|'externalUrl'|'contactEmail'|'contactPhone',label:string,type='text',maxLength=250){const id='event-'+name;return <label className={name==='description'?'event-field event-full':'event-field'} htmlFor={id}>{label}{name==='description'?<textarea id={id} rows={7} maxLength={5000} value={content[name]} onChange={e=>change(name,e.target.value)} aria-invalid={Boolean(errors[name])} aria-describedby={errors[name]?id+'-error':undefined}/>:<input id={id} type={type} maxLength={maxLength} value={content[name]} onChange={e=>change(name,e.target.value)} aria-invalid={Boolean(errors[name])} aria-describedby={errors[name]?id+'-error':undefined}/>} {errors[name]&&<span className="event-error" id={id+'-error'}>{errors[name]}</span>}</label>;}
 function select<K extends keyof EventContent>(key:K,label:string,values:Record<string,string>){return <label className="event-field">{label}<select value={String(content[key])} onChange={e=>change(key,e.target.value as EventContent[K])} aria-invalid={Boolean(errors[key])}>{Object.entries(values).map(([value,title])=><option key={value} value={value}>{title}</option>)}</select>{errors[key]&&<span className="event-error">{errors[key]}</span>}</label>;}
 return <div className="event-portal">
  <div className="workspace-heading event-heading"><div><h1>Minu üritused</h1><p>Kutsu inimesi oma ettevõtte töötubadesse, koolitustele ja sündmustele.</p></div>{screen==='list'&&canManage&&<button type="button" className="button" disabled={busy} onClick={create}><Plus size={17}/>Lisa üritus</button>}</div>
  {!canManage&&<section className="panel event-access"><h2>Üritused kuuluvad pakettidesse {packageNames.map(name => `„${name}“`).join(' ja ')}</h2><p>Lisamiseks ja muutmiseks on vajalik kinnitatud ettevõte ning üks neist aktiivsetest pakettidest. Olemasoleva ürituse saad endiselt tühistada või ülevaatuselt tagasi võtta.</p><a className="button" href={`/portaal/pakett?company=${company.id}`}>Vaata pakette</a></section>}
  {message&&<p role="status" className="event-success">{message}</p>}{error&&<div role="alert" className="event-error"><p>{error}</p><button type="button" className="text-link" onClick={reload} disabled={busy}>Laadi nimekiri uuesti</button></div>}
  {screen==='list'?<>
   <div className="event-list-controls"><label>Otsi üritust<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Ürituse nimi"/></label><label>Olek<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Kõik üritused</option>{Object.entries(eventStatuses).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label></div><p className="muted" aria-live="polite">{visible.length} üritust</p>
   <ul className="event-list">{visible.map(item=><li className="panel event-row" key={item.id}><div className="event-row-image">{item.content.photo?<img src={item.content.photo} width={100} height={85} alt=""/>:<CalendarDays size={30}/>}</div><div className="event-row-main"><span className="eyebrow">{item.content.category}</span><h2><button type="button" onClick={()=>open(item)}>{item.content.title||'Pealkirjata mustand'}</button></h2><p>{eventDateLabel(item.content.startsAt)} · {item.content.venue||'Toimumiskoht lisamata'}</p>{item.published&&['draft','pending','returned'].includes(item.status)&&<small>Varasem kinnitatud versioon säilib.</small>}</div><div className="event-row-actions"><span className="badge" data-status={item.status}>{eventStatuses[item.status]}</span><button type="button" className="text-link" onClick={()=>open(item)}>Ava üritus →</button>{item.published&&<a className="text-link" href={`/uritused/${item.id}`}>Avalik leht ↗</a>}</div></li>)}</ul>
   {!visible.length&&<section className="panel event-empty"><CalendarDays size={34}/><h2>{items.length?'Sobivaid üritusi ei leitud':'Sinu esimene üritus algab siit'}</h2><p>{items.length?'Muuda otsingut või olekufiltrit.':'Lisa sündmuse aeg, koht ja kirjeldus ning saada üritus adminile ülevaatuseks.'}</p>{items.length?<button type="button" className="button secondary" onClick={()=>{setQuery('');setFilter('all');}}>Tühjenda filtrid</button>:canManage&&<button type="button" className="button" onClick={create}>Lisa esimene üritus</button>}</section>}
  </>:<>
   <button type="button" className="text-link event-back" onClick={back} disabled={busy}><ArrowLeft size={16}/>Tagasi ürituste juurde</button>
   {selected?.note&&<p className="event-notice"><strong>Admini märkus</strong><br/>{selected.note}</p>}
   {current?.published&&!current.cancelledAt&&['draft','pending','returned'].includes(current.status)&&<p className="event-notice">Muudad uut versiooni. Varasem kinnitatud sisu säilib kuni admini uue otsuseni. Tühistamine rakendub kohe.</p>}
   {current?.cancelledAt&&<p className="event-notice" role="status"><strong>Üritus on tühistatud</strong><br/>{current.cancellationReason}</p>}
   {screen==='edit'?<form className="panel event-editor" noValidate onSubmit={(e:FormEvent)=>{e.preventDefault();void save('submit');}}><fieldset disabled={busy||!editable}>
    <h2>{selected?'Muuda üritust':'Uus üritus'}</h2><p className="muted">Tärniga väljad on ülevaatusele saatmisel kohustuslikud.</p>
    <div className="event-fields">{field('title','Ürituse nimi *','text',120)}{select('category','Kategooria',Object.fromEntries(eventCategories.map(value=>[value,value])))}
     <div className="event-field event-full"><span>Kaanepilt</span>{content.photo&&<img className="event-upload-preview" src={content.photo} width={300} height={150} alt="Kaanepildi eelvaade"/>}<div className="event-upload-actions"><button type="button" className="button secondary" onClick={()=>fileInput.current?.click()}><Upload size={16}/>{content.photo?'Vaheta pilti':'Vali pilt'}</button>{content.photo&&<button type="button" className="text-link" onClick={()=>change('photo','')}>Eemalda pilt</button>}</div><small>JPG, PNG või WebP, kuni 5 MB. Kaanepilt on valikuline.</small><input ref={fileInput} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={e=>{void upload(e.currentTarget.files?.[0]);e.currentTarget.value='';}}/>{errors.photo&&<span className="event-error">{errors.photo}</span>}</div>
     {field('startsAt','Algus *','datetime-local')}{field('endsAt','Lõpp *','datetime-local')}<p className="event-full event-time-note">Kõik kuupäevad ja kellaajad on Eesti aja järgi (Europe/Tallinn).</p>
     {select('municipality','Omavalitsus *',{'':'Vali omavalitsus',...Object.fromEntries(municipalities.map(value=>[value,value]))})}{field('venue','Toimumiskoha nimi *','text',160)}{field('address','Täpne aadress')}
     {select('admission','Sissepääs',{free:'Tasuta',paid:'Tasuline'})}{content.admission==='paid'&&<label className="event-field">Pilet alates (€)<input inputMode="decimal" maxLength={12} value={priceInput} onChange={e=>{setPriceInput(e.target.value);setDirty(true);}}/><small>Võid jätta tühjaks: „Hind korraldaja lehel“.</small>{errors.priceCents&&<span className="event-error">{errors.priceCents}</span>}</label>}
     {select('participation','Kuidas saab osaleda?',{none:'Eelregistreerimine pole vajalik',registration:'Registreerimine välisel lehel',tickets:'Piletimüük välisel lehel'})}{content.participation!=='none'&&field('externalUrl',content.participation==='tickets'?'Piletimüügi link *':'Registreerimise link *','url',2048)}
     {field('description','Ürituse kirjeldus *')}{field('contactEmail','Korraldaja e-post','email',254)}{field('contactPhone','Korraldaja telefon','tel',30)}
    </div></fieldset><div className="event-savebar"><span className="muted">{dirty?'Salvestamata muudatused':'Üritus avaldatakse pärast admini kinnitust.'}</span><div><button type="button" className="button secondary" disabled={busy} onClick={()=>{try{setContent(assembled());setScreen('preview');setError('');}catch(error){setError((error as Error).message);}}}>Eelvaade</button><button type="button" className="button secondary" disabled={busy||!editable} onClick={()=>save('draft')}>Salvesta mustand</button><button type="submit" className="button" disabled={busy||!editable}>{busy?'Salvestan…':'Saada ülevaatusele'}</button></div></div></form>:
    <div className="event-preview-layout"><EventPreview content={content} company={company.name}/><aside className="panel event-management"><h2>Ürituse haldus</h2><p><span className="badge" data-status={current?.status??'draft'}>{eventStatuses[current?.status??'draft']}</span></p>
     {editable&&<button className="button" type="button" disabled={busy} onClick={()=>setScreen('edit')}>{selected?'Muuda üritust':'Tagasi vormile'}</button>}
     {current?.status==='pending'&&<button className="button secondary" type="button" disabled={busy} onClick={()=>run(async()=>{await send({id:current.id,version:current.version,action:'withdraw'});setMessage('Üritus võeti ülevaatuselt tagasi.');})}>Võta ülevaatuselt tagasi</button>}
     {current&&!current.cancelledAt&&<button className="button secondary" type="button" disabled={busy} onClick={()=>setCancelling(true)}>Tühista üritus</button>}
     {cancelling&&current&&<div className="event-cancel-box"><h3>Tühista üritus</h3><p>Tühistamine rakendub kohe. Ürituse andmed ja põhjus jäävad alles. Seda toimingut ei saa tagasi võtta.</p><label>Tühistamise põhjus<textarea rows={3} value={reason} maxLength={1000} onChange={e=>setReason(e.target.value)}/></label><button className="button" type="button" disabled={busy} onClick={()=>run(async()=>{if(reason.trim().length<5)throw new Error('Lisa vähemalt viiemärgiline tühistamise põhjus.');await send({id:current.id,version:current.version,action:'cancel',reason:reason.trim()});setCancelling(false);setDirty(false);setScreen('list');setMessage('Üritus on tühistatud.');})}>Kinnita tühistamine</button><button className="text-link" type="button" disabled={busy} onClick={()=>setCancelling(false)}>Loobu</button></div>}
     {!selected&&<p className="muted">See on eelvaade. Ülevaatusele saad ürituse saata vormilt.</p>}
    </aside></div>}
  </>}
 </div>;
}
