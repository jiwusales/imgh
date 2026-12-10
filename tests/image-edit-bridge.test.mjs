import test from 'node:test';
import assert from 'node:assert/strict';
import {createImageEditBridge,isProductEditorOrigin} from '../image-edit-bridge.js';

const requestId='416dcfe5-350e-4cd6-b4d5-7ca4e99b0f0f';
const parentOrigin='https://jiwusales.github.io';
const dataUrl='data:image/png;base64,iVBORw0KGgo=';
function setup({authenticated=true,search=`?edit=launch&request=${requestId}&parentOrigin=${encodeURIComponent(parentOrigin)}`}={}){
 const messages=[],sources=[],errors=[],applied=[],listeners=new Map();
 const opener={closed:false,postMessage:(data,origin)=>messages.push({data,origin})};
 const root={location:{search},opener,jiwuTools:{authenticated},addEventListener:(type,fn)=>listeners.set(type,fn)};
 const bridge=createImageEditBridge({onSource:async source=>sources.push(source),onError:message=>errors.push(message),onApplied:url=>applied.push(url)},root);
 const receive=(data,extra={})=>listeners.get('message')({data:{requestId,...data},source:opener,origin:parentOrigin,...extra});
 return {messages,sources,errors,applied,root,bridge,receive,listeners};
}

test('origin policy accepts deployed editor and private local routes only',()=>{
 for(const origin of [parentOrigin,'https://jiwu-mac-relay.jiwusales.workers.dev','http://localhost:8787','http://127.0.0.1:8080','https://10.0.0.5','http://192.168.1.3:8000','https://172.16.0.4','http://100.100.0.4','https://m4.local','https://jiwu.proxy.netbird.io'])assert.equal(isProductEditorOrigin(origin),true,origin);
 for(const origin of ['https://evil.example','https://jiwusales.github.io.evil.example','http://jiwusales.github.io','https://jiwusales.github.io/path','https://user:pass@10.0.0.5','null','http://172.32.0.4','http://100.128.0.4','file:///tmp/editor'])assert.equal(isProductEditorOrigin(origin),false,origin);
});

test('waits for login and rejects unrelated windows, origins and requests',async()=>{
 const state=setup({authenticated:false});
 assert.equal(state.messages.length,0);
 await state.receive({type:'jiwu-image-edit-source',dataUrl});
 assert.equal(state.sources.length,0);
 state.root.jiwuTools.authenticated=true;
 state.listeners.get('tools-ready')();
 assert.deepEqual(state.messages[0],{data:{type:'jiwu-image-edit-ready',requestId},origin:parentOrigin});
 await state.receive({type:'jiwu-image-edit-source',dataUrl},{origin:'https://evil.example'});
 await state.receive({type:'jiwu-image-edit-source',dataUrl},{source:{}});
 await state.receive({type:'jiwu-image-edit-source',requestId:'expired-request-id',dataUrl});
 assert.equal(state.sources.length,0);
 await state.receive({type:'jiwu-image-edit-source',dataUrl,sourceUrl:'https://store.example/item.png'});
 assert.deepEqual(state.sources,[{dataUrl,sourceUrl:'https://store.example/item.png'}]);
 await state.receive({type:'jiwu-image-edit-source',dataUrl});
 assert.equal(state.sources.length,1);
});

test('returns explicit uploaded URL and accepts acknowledgement for that URL only',async()=>{
 const state=setup();
 assert.equal(state.bridge.publish('https://image.example/too-early.png'),false);
 await state.receive({type:'jiwu-image-edit-source',dataUrl});
 const url='https://raw.githubusercontent.com/jiwusales/imgh/main/images/result.png';
 assert.equal(state.bridge.publish('javascript:alert(1)'),false);
 assert.equal(state.bridge.publish(url),true);
 assert.deepEqual(state.messages.at(-1),{data:{type:'jiwu-image-edit-result',requestId,url},origin:parentOrigin});
 await state.receive({type:'jiwu-image-edit-ack',url:'https://image.example/old.png'});
 await state.receive({type:'jiwu-image-edit-ack',url},{source:{}});
 assert.deepEqual(state.applied,[]);
 await state.receive({type:'jiwu-image-edit-ack',url});
 assert.deepEqual(state.applied,[url]);
 state.root.opener.closed=true;
 assert.equal(state.bridge.publish(url),false);
});

test('ordinary tool page and invalid handoff stay inactive',()=>{
 for(const search of ['','?edit=history',`?edit=launch&request=${requestId}&parentOrigin=https%3A%2F%2Fevil.example`]){
  const state=setup({search});
  assert.equal(state.bridge.active,false);
  assert.equal(state.messages.length,0);
 }
});

test('bad source is reported without loading and can be retried',async()=>{
 const state=setup();
 await state.receive({type:'jiwu-image-edit-source',dataUrl:'https://store.example/item.png'});
 assert.equal(state.errors.length,1);
 assert.equal(state.messages.at(-1).data.type,'jiwu-image-edit-error');
 assert.equal(state.sources.length,0);
 await state.receive({type:'jiwu-image-edit-source',dataUrl});
 assert.equal(state.sources.length,1);
});

test('parent errors are displayed without reflecting another error message',async()=>{
 const state=setup();
 const before=state.messages.length;
 await state.receive({type:'jiwu-image-edit-error',message:'圖片讀取失敗'});
 assert.deepEqual(state.errors,['圖片讀取失敗']);
 assert.equal(state.messages.length,before);
});
