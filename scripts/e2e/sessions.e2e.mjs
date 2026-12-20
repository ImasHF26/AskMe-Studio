// Conversations par utilisateur : sauvegarde serveur, cloisonnement, reprise après reconnexion.
const API=process.env.ASKME_API_URL||'http://127.0.0.1:8080/api/v1';
const call=async(m,p,b,t)=>{const r=await fetch(API+p,{method:m,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{})},body:b?JSON.stringify(b):undefined});let d;try{d=await r.json()}catch{d=null}return{status:r.status,data:d}};
const ok=(n,c,d='')=>console.log(`${c?'OK  ':'FAIL'} ${n}${d?' — '+d:''}`);const st=Date.now();
const a=(await call('POST','/auth/register',{email:`a${st}@askme.test`,password:'Password123!',fullName:'A'})).data;
const b=(await call('POST','/auth/register',{email:`b${st}@askme.test`,password:'Password123!',fullName:'B'})).data;
const sid=`session_${st}`;
await call('POST','/copilot/sessions',{id:sid,title:'Ventes par année',messages:[{id:'1',role:'user',text:'ventes par année'}]},a.accessToken);
await call('POST','/copilot/sessions',{id:sid,title:'piratée',messages:[{id:'x',role:'user',text:'écrasé'}]},b.accessToken);
const aSess=(await call('GET',`/copilot/sessions/${sid}`,null,a.accessToken)).data;
ok('B ne peut pas écraser la conversation de A',aSess?.title==='Ventes par année',aSess?.title);
ok('B ne voit pas la conversation de A',!(await call('GET','/copilot/sessions',null,b.accessToken)).data.some(s=>s.id===sid));
await call('POST','/auth/logout',{refreshToken:a.refreshToken});
const a2=(await call('POST','/auth/login',{email:`a${st}@askme.test`,password:'Password123!'})).data;
const list=(await call('GET','/copilot/sessions',null,a2.accessToken)).data;
ok('après reconnexion, A retrouve sa conversation pour la continuer',list[0]?.id===sid,`${list.length} conversation(s)`);
