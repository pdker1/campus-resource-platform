import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate as settle } from 'node:timers/promises'
import * as vue from 'vue'
import { parse, compileScript } from 'vue/compiler-sfc'
import ts from 'typescript'
import { ApiError } from '../src/api/errors.ts'
import * as times from '../src/utils/time-options.ts'
import * as locations from '../src/utils/resource-filters.ts'
import * as reservationUtils from '../src/utils/reservation.ts'

// Exercise the Vue page's actual setup, route watcher and registered polling callback.
// Only network calls, navigation and UI feedback are replaced.
const filename='StudySpacesView.vue'
const source=readFileSync(new URL('../src/views/student/'+filename,import.meta.url),'utf8')
const script=compileScript(parse(source,{filename}).descriptor,{id:'study-spaces-test'}).content
const compiled=ts.transpileModule(script,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
const evaluate=new Function('require','exports',compiled)

async function openPage(t,roomId) {
  const rooms=Array.from({length:12},(_,i)=>({id:String(i+1),name:'R'+i,resourceStatus:'ENABLED',maintenanceBlocked:false}))
  const seat={id:'41',studyRoomId:'1',availability:'FREE'}
  const session=vue.reactive({token:'first',identity:{departmentId:'1',qualificationStatus:'ENABLED'},isAuthenticated:true})
  const route=vue.reactive({params:roomId?{id:roomId}:{},query:{}})
  const calls=[],notices=[]
  let poll
  const network={
    calendar:async()=>({availableDates:['2031-05-06','2031-05-07'],maxSingleHours:2}),
    studentRooms:async()=>rooms,studentRoom:async()=>rooms[0],
    dictionaries:async()=>({campuses:[],buildings:[],floors:[],departments:[]}),
    availability:async()=>rooms.map(room=>({room,freeSeatCount:1})),
    seatMap:async()=>({room:rooms[0],seats:[seat]}),
    reservations:async()=>({items:[],total:0}),
    roomTimeOptions:async query=>hours('batch',query),
    timeOptions:async(id,query)=>hours(id,query)
  }
  function hours(room,query) {
    calls.push({room,...query})
    return {startHours:[10,11],endHours:query.startHour===undefined?[]:[query.startHour+1],maxSingleHours:2}
  }
  const modules={
    vue,'vue-router':{useRoute:()=>route},'@/stores/session':{useSessionStore:()=>session},
    '@/api/reservation':network,'@/api/resource':network,'@/api/errors':{ApiError},
    '@/utils/resource-filters':locations,'@/utils/time-options':times,'@/utils/reservation':reservationUtils,
    '@/utils/auth-feedback':{feedback:e=>e.message,isUncertain:e=>e.status===503},
    '@/utils/reservation-feedback':{showReservationNotice:(...notice)=>notices.push(notice)},
    '@/composables/useVisiblePolling':{useVisiblePolling:fn=>{poll=fn}}
  }
  const exports={}
  evaluate(name=>modules[name]??{},exports)
  const scope=vue.effectScope()
  t.after(()=>scope.stop())
  const page=scope.run(()=>exports.default.setup({}, {expose(){}}))
  await settle()
  assert.equal(page.error.value,'')
  return {page,network,session,route,seat,notices,calls,poll}
}

test('twelve-room home queries once or twice per refresh, retains matching data on outage and discards it on a new date or access denial',async t=>{
  const {page,network,calls,poll}=await openPage(t)
  assert.equal(page.results.value.length,12)
  assert.deepEqual(calls.map(c=>[c.room,c.startHour]),[['batch',undefined],['batch',10]])
  calls.length=0
  await poll()
  assert.deepEqual(calls.map(c=>[c.room,c.startHour]),[['batch',10]])
  const original=network.calendar
  network.calendar=async()=>{throw new ApiError('offline',{status:503})}
  await poll()
  assert.equal(page.results.value.length,12)
  assert.deepEqual([page.filters.start,page.filters.end],[10,11])
  assert.match(page.error.value,/上次查询结果/)
  page.filters.date='2031-05-07'
  await page.changed()
  assert.equal(page.results.value.length,0)
  assert.equal(page.filters.start,null)
  network.calendar=original
  await poll()
  assert.equal(page.results.value.length,12)
  network.roomTimeOptions=async()=>{throw new ApiError('forbidden',{status:403})}
  await poll()
  assert.equal(page.results.value.length,0)
  assert.equal(page.catalogue.value.length,0)
  assert.equal(page.error.value,'forbidden')
  page.filters.date='invalid';page.filters.start=NaN;page.filters.end=11
  assert.equal(page.interval(),null)
})

test('a chosen seat survives refresh and an obsolete submission cannot update or lock a new session',async t=>{
  const {page,seat,network,session,poll,calls,notices}=await openPage(t,'1')
  await page.choose(seat)
  await poll()
  assert.equal(page.selected.value.id,seat.id)
  assert.equal(calls.at(-1).seatId,seat.id)
  network.calendar=async()=>{throw new ApiError('offline',{status:503})}
  await poll()
  assert.equal(page.selected.value.id,seat.id)
  assert.match(page.error.value,/上次查询结果/)
  page.confirm()
  network.createReservation=async()=>{throw new ApiError('unknown',{status:503})}
  await page.submit()
  assert.equal(page.uncertain.value,true)
  let reject
  network.createReservation=()=>new Promise((_,fail)=>{reject=fail})
  const previous=page.submit()
  session.token='second'
  assert.equal(page.pending.value,null)
  assert.equal(page.confirming.value,false)
  assert.equal(page.uncertain.value,false)
  assert.equal(page.busy.value,false)
  assert.equal(page.selected.value,null)
  reject(new ApiError('old error',{status:503}))
  await previous
  await settle()
  assert.equal(page.uncertain.value,false)
  assert.equal(page.error.value,'offline')
  assert.deepEqual(notices,[])
})

test('a new account sees unknown availability and upcoming reservation until its own queries succeed',async t=>{
  const {page,network,session,poll}=await openPage(t)
  assert.equal(page.nextStudy.value,null)
  let finishHours,finishOldBooking
  network.roomTimeOptions=()=>new Promise(resolve=>{finishHours=resolve})
  network.reservations=()=>new Promise(resolve=>{finishOldBooking=resolve})
  session.identity.accountId='second'
  await settle()
  assert.equal(page.nextStudy.value,undefined)
  assert.equal(page.timeOptionsReady.value,false)
  finishHours({startHours:[],endHours:[],maxSingleHours:2})
  await settle()
  assert.equal(page.timeOptionsReady.value,true)
  assert.deepEqual(page.endHours.value,[])
  network.roomTimeOptions=async()=>{throw new ApiError('offline',{status:503})}
  session.identity.accountId='third'
  await settle()
  finishOldBooking({items:[{id:'previous-user-booking'}],total:1})
  await settle()
  assert.equal(page.timeOptionsReady.value,false)
  assert.equal(page.nextStudy.value,undefined)
  network.roomTimeOptions=async()=>({startHours:[],endHours:[],maxSingleHours:2})
  network.reservations=async()=>{throw new ApiError('unavailable',{status:503})}
  await poll()
  assert.equal(page.nextStudy.value,undefined)
  network.reservations=async()=>({items:[],total:0})
  await poll()
  assert.equal(page.nextStudy.value,null)
})

test('a late polling error cannot close an uncertain booking or change its retry key',async t=>{
  const {page,network,seat,poll}=await openPage(t,'1')
  await page.choose(seat)
  const calendar=network.calendar
  let rejectRead
  network.calendar=()=>new Promise((_,reject)=>{rejectRead=reject})
  const background=poll()
  page.confirm()
  const original=page.pending.value
  assert.ok(original)
  const keys=[]
  network.createReservation=async key=>{keys.push(key);throw new ApiError('result unknown',{status:503})}
  await page.submit()
  page.cancelConfirmation()
  assert.equal(page.confirming.value,true)
  rejectRead(new ApiError('old polling failure',{status:403}))
  await background
  assert.equal(page.confirming.value,true)
  assert.equal(page.uncertain.value,true)
  assert.equal(page.pending.value,original)
  assert.equal(page.selected.value.id,seat.id)
  assert.match(page.error.value,/核对本次提交/)
  network.calendar=calendar
  network.createReservation=async key=>{keys.push(key);return {status:'RESERVED',...original.input,roomName:'R1',seatCode:'A1'}}
  await page.submit()
  assert.deepEqual(keys,[original.key,original.key])
  assert.equal(page.pending.value,null)
  assert.equal(page.locked.value,false)

  await page.choose(seat)
  network.calendar=()=>new Promise((_,reject)=>{rejectRead=reject})
  const foreground=page.load()
  page.confirm()
  assert.equal(page.pending.value,null)
  assert.equal(page.loading.value,true)
  rejectRead(new ApiError('foreground failed',{status:503}))
  await foreground
  assert.equal(page.loading.value,false)
})
