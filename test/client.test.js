import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
import React from 'react'
import renderer, { act } from './helpers/react-test-dom.js'
import { PLUGIN_VERSION } from '../lib/shared/version.js'

test('one UI keeps regional drafts, actions, consent, log exports and diagnostic formats separate',async t=>{
 let api,page,props;const dictionaries={},calls=[],downloads=[],registrations=[]
 const forms=Object.fromEntries(['cn','intl'].map(region=>{
  let snapshot={status:'ready',writable:true,revision:1,value:{cliPath:'',configDir:region+'-profile',model:'',effort:'',timeoutMs:180000}};const listeners=new Set()
  return [region,{getSnapshot:()=>snapshot,subscribe:f=>{listeners.add(f);return()=>listeners.delete(f)},async mutate(ops,revision){assert.equal(revision,snapshot.revision);snapshot={...snapshot,value:{...snapshot.value},revision:revision+1};for(const op of ops)snapshot.value[op.path[0]]=op.value;listeners.forEach(f=>f())}}]
 }))
 const statuses=Object.fromEntries(['cn','intl'].map(r=>[r,{status:'ready',pluginVersion:PLUGIN_VERSION,timeoutMs:180000,activeCalls:0,cliCheck:{state:'available',version:'9.8.7'},setup:{state:'idle'},usage:{calls:r==='cn'?2:7,inputTokens:10,outputTokens:1},catalog:{state:'ready',fetchedAt:1,models:[{id:'same-model',name:r,multiplier:r==='cn'?.2:.7,efforts:[],supportsImages:true}]},accounts:{supported:true,selectedId:null,accounts:[]},logs:{entries:1,failures:0,samples:0,captureArmed:false}}]))
 const sandbox=vm.createContext({React,TextEncoder,TextDecoder,AbortController,setInterval:()=>1,clearInterval(){},clearTimeout(){},setTimeout:()=>1,navigator:{clipboard:{writeText:async()=>{}}},Blob,
  URL:{createObjectURL:()=> 'blob:fixture',revokeObjectURL(){}},document:{body:{appendChild(){}},createElement(){return{click(){downloads.push(this.download)},remove(){}}}},
  window:{__ModuleLoader__:{load(m){api=m.factory(()=>React)}}},
  fetch:async(url,options={})=>{
   const region=url.includes('-intl/')?'intl':'cn';const status=statuses[region];const body=options.body?JSON.parse(options.body):null;calls.push({url,region,body})
   if(url.endsWith('/accounts')&&body?.action==='add')status.accounts.accounts.push({id:'synthetic-'+region,label:body.label,credentialsPresent:false})
   if(url.endsWith('/diagnostics')){
    if(body?.action==='armCapture')status.logs.captureArmed=true
    if(body?.action==='exportLogs'||!body)return{ok:true,json:async()=>({entries:[{region}]})}
   }
   return{ok:true,json:async()=>structuredClone(status)}
  }
 })
 vm.runInContext(await readFile(new URL('../lib/client.js',import.meta.url),'utf8'),sandbox)
 const ctx={effect:fn=>fn(),locale:{register:(ns,v)=>{dictionaries[ns]=v;return()=>{}},bind:ns=>key=>dictionaries[ns].zh[key]},configForms:{get:ns=>forms[ns.endsWith('intl')?'intl':'cn'],whileServed:(ns,fn)=>fn()},layout:{selectPanel(){},panelInfo:{getSnapshot:()=>({activePanelId:null})}},slots:{inject:(name,fn)=>fn(),register(options,component){registrations.push(options);if(options.name==='main'){page=component;props=options.inject()}return()=>{}}}}
 api.apply(ctx)
 assert.equal(registrations.filter(x=>x.name==='sidebar.panellist').length,1)
 assert.equal(registrations.filter(x=>x.name==='plugins.row.config').length,2)
 let tree;await act(async()=>{tree=renderer.create(React.createElement(page,props))});t.after(()=>act(()=>tree.unmount()))
 const region=r=>tree.root.findAllByType('div').find(n=>n.props['data-region']===r)
 const button=(r,label)=>region(r).findAllByType('button').find(n=>n.children.join('')===label)
 // The region switcher is one segmented group: a labelled role=group, not a <nav>,
 // so it is found by its accessible name instead of by element type.
 const regionGroup=()=>tree.root.findAll(n=>n.props&&n.props.role==='group'&&n.props['aria-label']==='配置区域')[0]
 const switchRegion=async name=>{await act(async()=>regionGroup().findAllByType('button').find(n=>n.children.join('')===name).props.onClick())}
 // 2.1.31 replaced the free-text datalist model input with a catalog-backed
 // <select>: the draft is edited through the select's onChange, same contract.
 const cnModelSelect=()=>region('cn').findAllByType('select').find(n=>n.props.value!==undefined&&n.children.some(c=>c&&c.props&&typeof c.props.value==='string'&&c.children.join('').startsWith('跟随模型默认值')))
 await act(async()=>cnModelSelect().props.onChange({target:{value:'cn-only-draft'}}))
 await switchRegion('国际版')
 assert.equal(region('cn').props.hidden,true);assert.equal(region('intl').props.hidden,false)
 assert.equal(button('intl','刷新模型与倍率').props.disabled,false)
 await act(async()=>button('intl','刷新模型与倍率').props.onClick())
 assert.equal(calls.at(-1).region,'intl');assert.equal(forms.cn.getSnapshot().value.model,'')
 await switchRegion('国内版');assert.equal(cnModelSelect().props.value,'cn-only-draft')
 await act(async()=>button('cn','保存设置').props.onClick())
 assert.equal(forms.cn.getSnapshot().value.model,'cn-only-draft');assert.equal(forms.intl.getSnapshot().value.model,'')
 await switchRegion('国际版')
 // One click adds the account and asks for the official sign-in command; the
 // label is generated, never typed.
 await act(async()=>button('intl','新增账号').props.onClick())
 const addCall=calls.findLast(c=>c.body?.action==='add')
 assert.equal(addCall.url,'/plugins/dsh-codebuddy-cli-intl/accounts');assert.equal(addCall.body.label,'账号 1')
 assert.equal(calls.findLast(c=>c.body?.action==='prepareLogin').body.id,'synthetic-intl')
 assert.equal(statuses.cn.accounts.accounts.length,0)
 statuses.intl.usage.lastCall={state:'error',errorCode:'CLI_TIMEOUT',processDiagnostics:{streamReason:'deadline',streamPhase:'after-init',parseStage:'none',frameIndex:2,frameCount:4,frameBytes:20,initCount:1,resultCount:0,lastFrameClass:'assistant',terminationInitiator:'deadline',closeObserved:false,deadlineReached:true},responseDiagnostics:{hasStructuredOutput:false,structuredOutputType:'missing',resultTypeValid:true,finalSubtypeClass:'missing',noticeClass:'network',noticeSource:'stderr'}}
 await act(async()=>button('intl','刷新模型与倍率').props.onClick())
 const text=JSON.stringify(tree.toJSON())
 assert.ok(JSON.stringify(tree.toJSON()).includes('帧 2/4'))
 assert.ok(!text.includes('NaN'))
 // The catalog-backed model <select> keeps the region draft isolated (2.1.31
 // replaced the datalist input; the option list comes from the synced catalog).
 const intlModelSelect=region('intl').findAllByType('select').find(n=>n.children.some(c=>c&&c.props&&typeof c.props.value==='string'&&c.children.join('').startsWith('跟随模型默认值')))
 assert.equal(intlModelSelect.children.some(c=>c&&c.props&&c.props.value==='same-model'),true)
})

test('an unready region is hidden from the picker and the panel',async t=>{
 let api,page,props;const dictionaries={},registrations=[]
 const forms=Object.fromEntries(['cn','intl'].map(region=>{
  let snapshot={status:'ready',writable:true,revision:1,value:{cliPath:'',configDir:region+'-profile',model:'',effort:'',timeoutMs:180000}};const listeners=new Set()
  return [region,{getSnapshot:()=>snapshot,subscribe:f=>{listeners.add(f);return()=>listeners.delete(f)},async mutate(){}}]
 }))
 const statuses={cn:{status:'ready',pluginVersion:PLUGIN_VERSION,timeoutMs:180000,activeCalls:0,cliCheck:{state:'available',version:'9.8.7'},setup:{state:'idle'},usage:{calls:0,inputTokens:0,outputTokens:0},catalog:{state:'ready',fetchedAt:1,models:[]},accounts:{supported:true,selectedId:null,accounts:[]},logs:{entries:0,failures:0,samples:0,captureArmed:false}},intl:{status:'pending'}}
 const sandbox=vm.createContext({React,TextEncoder,TextDecoder,AbortController,setInterval:()=>1,clearInterval(){},clearTimeout(){},setTimeout:()=>1,navigator:{clipboard:{writeText:async()=>{}}},Blob,
  URL:{createObjectURL:()=> 'blob:fixture',revokeObjectURL(){}},document:{body:{appendChild(){}},createElement(){return{click(){},remove(){}}}},
  window:{__ModuleLoader__:{load(m){api=m.factory(()=>React)}}},
  fetch:async url=>{const region=url.includes('-intl/')?'intl':'cn';return{ok:true,json:async()=>structuredClone(statuses[region])}}
 })
 vm.runInContext(await readFile(new URL('../lib/client.js',import.meta.url),'utf8'),sandbox)
 const ctx={effect:fn=>fn(),locale:{register:(ns,v)=>{dictionaries[ns]=v;return()=>{}},bind:ns=>key=>dictionaries[ns].zh[key]},configForms:{get:ns=>forms[ns.endsWith('intl')?'intl':'cn'],whileServed:(ns,fn)=>fn()},layout:{selectPanel(){},panelInfo:{getSnapshot:()=>({activePanelId:null})}},slots:{inject:(name,fn)=>fn(),register(options,component){registrations.push(options);if(options.name==='main'){page=component;props=options.inject()}return()=>{}}}}
 api.apply(ctx)
 let tree;await act(async()=>{tree=renderer.create(React.createElement(page,props))});t.after(()=>act(()=>tree.unmount()))
 await act(async()=>{})
 const nav=tree.root.findAll(n=>n.props&&n.props.role==='group'&&n.props['aria-label']==='配置区域')[0]
 assert.deepEqual(nav.findAllByType('button').map(n=>n.children.join('')),['国内版'])
 assert.deepEqual(tree.root.findAllByType('div').filter(n=>n.props['data-region']).map(n=>n.props['data-region']),['cn'])
})
