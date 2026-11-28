'use strict';
const GATT = Object.freeze({service:'8277f15e-7028-45e2-96ab-c1c28a5f4100',write:'8277f15e-7028-45e2-96ab-c1c28a5f4101',status:'8277f15e-7028-45e2-96ab-c1c28a5f4102',ack:'8277f15e-7028-45e2-96ab-c1c28a5f4103'});
const el=id=>document.getElementById(id), show=(id,text)=>el(id).textContent=text;
let busy=false;
async function share(){
 if(busy)return; busy=true;el('share').disabled=true;el('retry').hidden=true;show('result','');
 let device,ack,status,timer,disconnect,ackHandler,statusHandler,settle;
 try{
  if(!window.isSecureContext)throw Error('Abre esta página mediante HTTPS.');
  if(!navigator.bluetooth||!navigator.geolocation)throw Error('Necesitas Android con Chrome y permisos de ubicación y Bluetooth.');
  // Open chooser directly in click handler: user activation must not expire
  // while waiting for the GPS permission/fix. Start both explicit requests here.
  show('geo','Solicitando permiso…');show('bt','Selecciona StudyBuddy');
  const gps=new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,e=>reject(Error(e.code===1?'Permiso de ubicación denegado.':e.code===3?'La ubicación tardó demasiado. Reintenta al aire libre.':'No se pudo obtener la ubicación.')),{enableHighAccuracy:true,timeout:20000,maximumAge:0}));
  const chooser=navigator.bluetooth.requestDevice({filters:[{services:[GATT.service]}]});
  const results=await Promise.allSettled([gps,chooser]);
  if(results[1].status==='fulfilled')device=results[1].value;
  for(const r of results)if(r.status==='rejected')throw r.reason;
  const pos=results[0].value,c=pos.coords;
  if(!Number.isFinite(c.latitude)||Math.abs(c.latitude)>90||!Number.isFinite(c.longitude)||Math.abs(c.longitude)>180||!Number.isFinite(c.accuracy)||c.accuracy<=0)throw Error('El teléfono devolvió una ubicación inválida.');
  const name=el('name').value.trim()||'Mi ubicación';
  if(new TextEncoder().encode(name).length>63||/[\x00-\x1f]/.test(name))throw Error('El nombre debe tener como máximo 63 bytes y no incluir caracteres de control.');
  const payload=new TextEncoder().encode(JSON.stringify({version:1,type:'location',name,latitude:c.latitude,longitude:c.longitude,accuracy:c.accuracy}));
  if(payload.length>512)throw Error('El mensaje supera 512 bytes.');
  show('geo','Ubicación obtenida con permiso');show('bt','Dispositivo seleccionado');show('connection','Conectando…');
  const server=await device.gatt.connect(),service=await server.getPrimaryService(GATT.service);
  const write=await service.getCharacteristic(GATT.write);
  ack=await service.getCharacteristic(GATT.ack);status=await service.getCharacteristic(GATT.status);
  await status.startNotifications();await ack.startNotifications();
  statusHandler=e=>{try{const s=JSON.parse(new TextDecoder().decode(e.target.value));show('connection',`Conectado · microSD: ${s.sd}`);}catch{}};
  status.addEventListener('characteristicvaluechanged',statusHandler);
  show('connection','Conectado');
  const saved=new Promise((resolve,reject)=>{
   settle=reject;
   ackHandler=e=>{try{const a=JSON.parse(new TextDecoder().decode(e.target.value));
    const labels={RECEIVED:'Datos recibidos',VALIDATED:'Coordenadas válidas',SAVED:'Guardado verificado en microSD',ERROR:'Error'};
    if(!labels[a.result])return;show('phase',labels[a.result]);
    if(a.result==='SAVED')resolve();else if(a.result==='ERROR')reject(Error(`StudyBuddy rechazó el guardado: ${a.reason||'error desconocido'}`));
   }catch{}};
   ack.addEventListener('characteristicvaluechanged',ackHandler);
   disconnect=()=>reject(Error('Se perdió la conexión. No se confirmó el guardado; vuelve a intentar.'));
   device.addEventListener('gattserverdisconnected',disconnect);
   timer=setTimeout(()=>reject(Error('No llegó SAVED. No se confirmó el guardado; vuelve a intentar.')),30000);
  });
  // One complete write with response; never split JSON into independent writes.
  const sending=write.writeValueWithResponse(payload);
  await Promise.all([sending,saved]);
  show('result','Ubicación guardada correctamente');
 }catch(e){show('result',e.message||'No se pudo completar. Vuelve a intentar.');el('retry').hidden=false;}
 finally{
  clearTimeout(timer);if(settle)settle(Error('Operación finalizada'));
  if(ack&&ackHandler)ack.removeEventListener('characteristicvaluechanged',ackHandler);
  if(status&&statusHandler)status.removeEventListener('characteristicvaluechanged',statusHandler);
  if(device){if(disconnect)device.removeEventListener('gattserverdisconnected',disconnect);if(device.gatt.connected)device.gatt.disconnect();}
  show('connection','Desconectado');busy=false;el('share').disabled=false;
 }
}
el('share').addEventListener('click',share);el('retry').addEventListener('click',share);
