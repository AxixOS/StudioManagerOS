/**
 * All the script the contract page runs (ADR 0058), written out in full so
 * anybody can read it. It shows the drawing pad, which is hidden without it,
 * and writes what is drawn into the form as strokes of whole numbers in a
 * 600×200 box: the one shape the server takes. A drawing too detailed to fit
 * is thinned, never cut, and one that still does not fit is not sent at all.
 *
 * Without it the page still works: the client types their name. It reads and
 * sends nothing itself; the form is sent by its own button.
 */
export const SIGN_SCRIPT =
  '(function(){' +
  "var pads=document.querySelectorAll('[data-sign-pad]');" +
  'Array.prototype.forEach.call(pads,function(pad){' +
  "var c=pad.querySelector('canvas'),out=pad.querySelector('input[name=drawn]')," +
  "clear=pad.querySelector('[data-sign-clear]');" +
  'if(!c||!out||!c.getContext)return;' +
  'pad.hidden=false;' +
  "var x=c.getContext('2d');" +
  "x.lineWidth=4;x.lineCap='round';x.lineJoin='round';x.strokeStyle=getComputedStyle(c).color;" +
  'var strokes=[],cur=null;' +
  'function at(e){var r=c.getBoundingClientRect();' +
  'return[Math.max(0,Math.min(600,Math.round((e.clientX-r.left)*600/r.width))),' +
  'Math.max(0,Math.min(200,Math.round((e.clientY-r.top)*200/r.height)))];}' +
  'function write(){var step=1,s;do{' +
  's=strokes.filter(function(k){return k.length>1;}).map(function(k){' +
  'var p=k.filter(function(q,i){return i%step===0||i===k.length-1;});' +
  "return'M'+p.map(function(q){return q[0]+','+q[1];}).join(' ');}).join(' ');" +
  'step++;}while(s.length>3000&&step<40);' +
  "out.value=s.length<=3000?s:'';}" +
  "c.addEventListener('pointerdown',function(e){e.preventDefault();" +
  'if(c.setPointerCapture)c.setPointerCapture(e.pointerId);cur=[at(e)];strokes.push(cur);});' +
  "c.addEventListener('pointermove',function(e){if(!cur)return;" +
  'var p=at(e),l=cur[cur.length-1];' +
  'if(Math.abs(p[0]-l[0])+Math.abs(p[1]-l[1])<3)return;' +
  'cur.push(p);x.beginPath();x.moveTo(l[0],l[1]);x.lineTo(p[0],p[1]);x.stroke();});' +
  'function end(){if(cur){cur=null;write();}}' +
  "c.addEventListener('pointerup',end);c.addEventListener('pointercancel',end);" +
  "if(clear)clear.addEventListener('click',function(){strokes=[];cur=null;" +
  "x.clearRect(0,0,c.width,c.height);out.value='';});" +
  '});' +
  '})();';
