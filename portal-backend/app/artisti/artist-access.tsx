"use client";
import {useEffect,useState} from "react";
export default function ArtistAccess({artistId}:{artistId:string}){
 const [email,setEmail]=useState("");
 const [enabled,setEnabled]=useState(false);
 const [busy,setBusy]=useState(false);
 const [driveUrl,setDriveUrl]=useState<string|null>(null);
 const [message,setMessage]=useState("");
 useEffect(()=>{
  const c=new AbortController();
  fetch("/api/artist-access?artistId="+encodeURIComponent(artistId),{signal:c.signal,cache:"no-store"})
   .then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error);return d;})
   .then(d=>{setEmail(d.access.email??"");setEnabled(Boolean(d.access.enabled));setDriveUrl(d.driveUrl??null);setMessage("");})
   .catch(e=>{if(!c.signal.aborted)setMessage(e instanceof Error?e.message:"Accesso non disponibile");});
  return ()=>c.abort();
 },[artistId]);
 async function save(next:boolean){
  setBusy(true);setMessage("");
  try{
   const r=await fetch("/api/artist-access",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({artistId,email,enabled:next})});
   const d=await r.json();if(!r.ok)throw Error(d.error);
   setEmail(d.email??email.trim().toLowerCase());setEnabled(d.enabled);setDriveUrl(d.driveUrl??null);
   setMessage(d.driveError?(d.enabled?"Email salvata e Area Artista attiva. Cartella Drive da sincronizzare. ":"Accesso al portale disabilitato. La revoca dei permessi della cartella Drive richiede ancora la sincronizzazione. ")+d.driveError:d.enabled?"Area Artista abilitata.":"Accesso disabilitato.");
  }catch(e){setMessage(e instanceof Error?e.message:"Modifica non riuscita");}
  finally{setBusy(false);}
 }
 return <section className="card">
  <h3>Accesso Area Artista</h3>
  <p className="small">Account Google verificato. L'artista accede solo ai propri materiali pubblicati, mai al gestionale del team.</p>
  <label>Email autorizzata<input disabled={busy} type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="artista@example.com" maxLength={254}/></label>
  <div className="dialog-actions">
   <div className="artist-permission-control"><span className={"artist-permission-state "+(enabled?"is-active":"is-inactive")}>{enabled?"Accesso attivo":"Accesso disabilitato"}</span><label className="artist-permission-switch"><input type="checkbox" role="switch" aria-label="Abilita accesso artista" checked={enabled} disabled={busy} onChange={e=>void save(e.target.checked)}/><span className="artist-permission-slider" aria-hidden="true"/><span className="artist-permission-label">Abilita accesso artista</span></label></div>
   <button className="secondary" disabled={busy||!email.trim()} onClick={()=>void save(enabled)}>{enabled?"Salva e sincronizza Drive":"Salva email"}</button>
  </div>
  {enabled?<p className="small">{driveUrl?<><a href={driveUrl} target="_blank" rel="noopener noreferrer">Apri cartella condivisa ↗</a> · La cartella si trova in Archivio → Artisti → scheda artista. Ogni file che aggiungi qui è visibile all’artista.</>:"Cartella Drive da sincronizzare."}</p>:null}
  {message?<p role="status">{message}</p>:null}
 </section>;
}