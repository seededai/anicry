// Immutable alphabet: 62 alphanumerics + £ + 193 CJK characters. Never reorder.
export const ALPHABET = Array.from("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz£" + Array.from({length:193},(_,i)=>String.fromCodePoint(0x4e00+i)).join(""));
export function encodeId(base,season=0) {
 if(!Number.isInteger(base)||base<0||base>=65536||!Number.isInteger(season)||season<0||season>255)throw Error("Invalid ID");
 return ALPHABET[base>>>8]+ALPHABET[base&255]+(season?ALPHABET[season]:"");
}
export function decodeId(id) {
 const a=Array.from(id);if(a.length<2||a.length>3)throw Error("Invalid ID");
 const n=a.map(c=>ALPHABET.indexOf(c));if(n.some(v=>v<0)||(a.length===3&&n[2]===0))throw Error("Invalid ID");
 return {base:n[0]*256+n[1],season:n[2]||0};
}
// LAT2 extends LAT1 with AniDB IDs, title provenance and typed TMDB mappings.
// 17-byte legacy prefix (incl title length), followed by 6 bytes + 9 bytes per mapping.
export function pack(rows) {
 const extended=rows.some(r=>r.anidb||r.titleQuality||r.tmdbMappings),strings=rows.map(r=>new TextEncoder().encode(r.title));
 const size=8+strings.reduce((a,b,i)=>a+17+b.length+(extended?8+9*(rows[i].tmdbMappings?.length||0)+new TextEncoder().encode(rows[i].alias||"").length:0),0);
 const out=new Uint8Array(size),v=new DataView(out.buffer);out.set([76,65,84,extended?2:1]);v.setUint32(4,rows.length,true);let p=8;
 rows.forEach((r,i)=>{encodeId(r.base,r.season);const s=strings[i];if(s.length>65535)throw Error("Title too long");v.setUint16(p,r.base,true);v.setUint8(p+2,r.season||0);for(const [j,k] of ["mal","anilist","tmdb"].entries()){const x=r[k]||0;if(!Number.isInteger(x)||x<0||x>4294967295)throw Error("Invalid external ID");v.setUint32(p+3+j*4,x,true)}v.setUint16(p+15,s.length,true);out.set(s,p+17);p+=17+s.length;
 if(extended){const maps=r.tmdbMappings||[];if(maps.length>255)throw Error("Too many mappings");v.setUint32(p,r.anidb||0,true);v.setUint8(p+4,r.titleQuality||0);v.setUint8(p+5,maps.length);p+=6;const alias=new TextEncoder().encode(r.alias||"");if(alias.length>65535)throw Error("Alias too long");v.setUint16(p,alias.length,true);p+=2;out.set(alias,p);p+=alias.length;for(const m of maps){if(!Number.isInteger(m.id)||m.id<=0||m.id>4294967295||!["tv","movie"].includes(m.kind)||m.season!=null&&(!Number.isInteger(m.season)||m.season<0||m.season>65534)||!Number.isInteger(m.offset||0)||Math.abs(m.offset||0)>32767)throw Error("Invalid typed mapping");v.setUint32(p,m.id,true);v.setUint8(p+4,m.kind==="tv"?1:2);v.setUint16(p+5,m.season??65535,true);v.setInt16(p+7,m.offset||0,true);p+=9}}
 });return out;
}
export function unpack(bytes) {
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);if(bytes.length<8||![0x4c415401,0x4c415402].includes(v.getUint32(0)))throw Error("Invalid LAT version");const extended=bytes[3]===2;let p=8;const rows=[];const count=v.getUint32(4,true);if(count>(bytes.length-8)/17)throw Error("Invalid count");const decoder=new TextDecoder("utf-8",{fatal:true});for(let i=0;i<count;i++){if(p+17>bytes.length)throw Error("Truncated record");const base=v.getUint16(p,true),season=v.getUint8(p+2),len=v.getUint16(p+15,true);if(p+17+len>bytes.length)throw Error("Truncated title");const r={base,season,id:encodeId(base,season),mal:v.getUint32(p+3,true),anilist:v.getUint32(p+7,true),tmdb:v.getUint32(p+11,true),title:decoder.decode(bytes.subarray(p+17,p+17+len))};p+=17+len;
 if(extended){if(p+8>bytes.length)throw Error("Truncated extension");r.anidb=v.getUint32(p,true);r.titleQuality=v.getUint8(p+4);const n=v.getUint8(p+5);r.tmdbMappings=[];p+=6;const aliasLength=v.getUint16(p,true);p+=2;if(p+aliasLength>bytes.length)throw Error("Truncated alias");r.alias=decoder.decode(bytes.subarray(p,p+aliasLength));p+=aliasLength;if(p+9*n>bytes.length)throw Error("Truncated mapping");for(let j=0;j<n;j++){const t=v.getUint8(p+4),s=v.getUint16(p+5,true);if(t!==1&&t!==2)throw Error("Invalid mapping kind");r.tmdbMappings.push({id:v.getUint32(p,true),kind:t===1?"tv":"movie",season:s===65535?null:s,offset:v.getInt16(p+7,true)});p+=9}}
 rows.push(r)}if(p!==bytes.length)throw Error("Trailing data");return rows;
}
export const normalizeTitle=t=>String(t||"").normalize("NFKC").toLowerCase().replace(/[\s_-]+/g," ").trim();
export function createIndex(rows){
 const maps={lite:new Map(),mal:new Map(),anilist:new Map(),tmdb:new Map(),anidb:new Map()};
 function add(k,id,r){const key=String(id),a=maps[k].get(key)||[];if(!a.includes(r))a.push(r);maps[k].set(key,a)}
 for(const r of rows){if(maps.lite.has(r.id))throw Error("Duplicate Lite ID");add("lite",r.id,r);if(r.titleQuality===3)continue;for(const k of ["mal","anilist","anidb"])if(r[k])add(k,r[k],r);if(r.tmdb)add("tmdb",r.tmdb,r);for(const m of r.tmdbMappings||[]){add("tmdb",m.id,r);add("tmdb",m.kind+":"+m.id,r);if(m.season!=null)add("tmdb",m.kind+":"+m.id+":"+m.season,r)}}
 const findAll=(provider,id)=>maps[provider]?.get(String(id))||[];
 return {findAll,find:(p,i)=>{const a=findAll(p,i);return a.length===1?a[0]:null},search:q=>rows.filter(r=>normalizeTitle(r.title).includes(normalizeTitle(q))||normalizeTitle(r.alias).includes(normalizeTitle(q))||r.id===q)}
}
export async function translateTitle(title, language){if(!globalThis.Translator)throw Error("On-device translation is unavailable in this browser.");const detector=globalThis.LanguageDetector;if(!detector)throw Error("On-device language detection unavailable.");const d=await detector.create();let result;try{result=await d.detect(title)}finally{d.destroy?.()}const source=result[0]?.detectedLanguage;if(!source||source==="und")throw Error("Source language unknown.");if(source===language)return title;const t=await globalThis.Translator.create({sourceLanguage:source,targetLanguage:language});try{return await t.translate(title)}finally{t.destroy?.()}}

export function localAPI(rows) {
 const index=createIndex(rows)
 return function request(path) {
  const {pathname,searchParams:q}=new URL(path,'https://liteanime.pages.dev')
  const format=q.get('format')||'json'
  if(!['text','json','id','all'].includes(format))throw Error('Unknown format')
  let row, target
  if(pathname==='/v1/resolve'){
   const name=normalizeTitle(q.get("title"))
   const matches=rows.filter(r=>(normalizeTitle(r.title)===name||normalizeTitle(r.alias)===name)&&(!q.has("season")?r.titleQuality!==3:String(r.season)===q.get("season")))
   if(matches.length>1)throw Error('Choose a season to resolve this title')
   row=matches[0];target='lite'
  }else if(pathname==='/v1/translate'){
   const from=q.get('from')||'lite'
   if(!['lite','mal','anilist','tmdb','anidb'].includes(from))throw Error('Unknown source')
   const matches=index.findAll(from,q.get('id'));if(matches.length>1)throw Error('Ambiguous provider ID; specify type and season');row=matches[0];target=q.get('to')
  }else throw Error('Unknown local route')
  if(!row)throw Error('No match in this snapshot')
  if(!['lite','mal','anilist','tmdb','anidb'].includes(target))throw Error('Unknown provider')
  if(format==='all')return {...row,mappings:{lite:row.id,mal:row.mal||null,anilist:row.anilist||null,tmdb:row.tmdb||null,anidb:row.anidb||null,tmdbMappings:row.tmdbMappings||[]},sample:row.base===1598}
  const id=target==='lite'?row.id:row[target]
  if(!id)throw Error('No mapping available')
  return format==='id'?id:format==='text'?String(id):{id,provider:target,lite:row.id,title:row.title,season:row.season,...(target==='tmdb'?{tmdbMappings:row.tmdbMappings||[]}:{}),sample:row.base===1598}
 }
}
export async function loadAPI(url='/catalogue.lat.gz'){
 const file=await fetch(url)
 if(!file.ok)throw Error('Snapshot unavailable')
 let bytes=new Uint8Array(await file.arrayBuffer())
 if(bytes[0]===31&&bytes[1]===139)bytes=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
 return localAPI(unpack(bytes))
}
export function reconcile(api,aniList,myAnimeList){
 const items=new Map(),unmatched=[]
 for(const [source,records] of [['anilist',aniList],['mal',myAnimeList]])for(const record of records){
  const id=source==='mal'?record.node?.id:record.mediaId
  const progress=source==='mal'?record.list_status?.num_episodes_watched:record.progress
  if(!Number.isSafeInteger(progress)||progress<0||!Number.isSafeInteger(id)){unmatched.push({source,id});continue}
  try{
   const row=api('/v1/translate?from='+source+'&id='+id+'&to=lite')
   if(row.sample)throw Error('Sample')
   const item=items.get(row.id)||{lite:row.id,title:row.title}
   item[source]=progress;items.set(row.id,item)
  }catch{unmatched.push({source,id})}
 }
 return {items:[...items.values()].map(r=>({...r,conflict:r.mal!=null&&r.anilist!=null&&r.mal!==r.anilist})),unmatched}
}

// A single authenticated resolution response contains the entire known mapping.
// No network, API credentials or provider calls are required for conversion.
export function translateResolved(row,provider,format='json'){
 if(!row||row.sample||typeof row.id!=='string'||!['lite','mal','anilist','tmdb','anidb'].includes(provider)||!['json','id','text'].includes(format))throw Error('Invalid resolution or format')
 decodeId(row.id)
 const value=provider==='lite'?row.id:row[provider]||row.mappings?.[provider]
 if(!value)throw Error('No mapping available')
 if(provider!=='lite'&&(!Number.isSafeInteger(value)||value<=0))throw Error('Invalid provider ID')
 return format==='id'?value:format==='text'?String(value):{id:value,provider,lite:row.id,title:row.title,season:row.season,...(provider==='tmdb'?{tmdbMappings:row.tmdbMappings||[]}:{} )}
}
// Accept the documented provider response envelopes, or arrays of list entries.
// Never upload exports, merge contradictory progress or perform writes automatically.
export function reconcileExports(api,aniList,myAnimeList){
 const a=Array.isArray(aniList)?aniList:aniList?.data?.MediaListCollection?.lists?.flatMap(l=>l.entries||[])
 const m=Array.isArray(myAnimeList)?myAnimeList:myAnimeList?.data
 if(!Array.isArray(a)||!Array.isArray(m))throw Error('Expected AniList MediaListCollection and MyAnimeList data arrays')
 return reconcile(api,a,m)
}
