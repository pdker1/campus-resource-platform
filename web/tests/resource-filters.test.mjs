import { test } from 'node:test'
import assert from 'node:assert/strict'
import { locationOptions, adminRoomQuery, clearLocationDescendants, studentLocationOptions, normalizeStudentLocation, sortedLocationFloors, buildingOptionLabel, floorOptionLabel } from '../src/utils/resource-filters.ts'

const dict = {
  campuses: [{id:'c1',name:'邯郸'}, {id:'c2',name:'江湾'}],
  buildings: [{id:'b1',campusId:'c1',name:'图书馆'}, {id:'b2',campusId:'c1',name:'计算机楼'}, {id:'b3',campusId:'c2',name:'图书馆'}, {id:'b4',campusId:'c2',name:'其他院系楼'}],
  floors: [{id:'f2',buildingId:'b1',floorLabel:'2F'}, {id:'f1',buildingId:'b1',floorLabel:'1F'}, {id:'f3',buildingId:'b2',floorLabel:'3F'}, {id:'f4',buildingId:'b3',floorLabel:'4F'}, {id:'f5',buildingId:'b4',floorLabel:'5F'}],
  departments: [],
}
const rooms = [
  {id:'r1',roomType:'PUBLIC',campusId:'c1',buildingId:'b1',buildingFloorId:'f1'},
  {id:'r2',roomType:'PUBLIC',campusId:'c1',buildingId:'b1',buildingFloorId:'f2'},
  {id:'r3',roomType:'DEPARTMENT',campusId:'c1',buildingId:'b2',buildingFloorId:'f3'},
  {id:'r4',roomType:'PUBLIC',campusId:'c2',buildingId:'b3',buildingFloorId:'f4'},
]
const empty = () => ({campusId:'',buildingId:'',floorId:'',roomId:''})

test('管理员只选校区时保留整个校区的楼宇及楼层候选',()=>{
  const choices=locationOptions(dict,{...empty(),campusId:'c1'})
  assert.deepEqual(choices.buildings.map(b=>b.id),['b1','b2'])
  assert.deepEqual(choices.floors.map(f=>f.id),['f1','f2','f3'])
  assert.deepEqual(locationOptions(dict,{...empty(),campusId:'c1',buildingId:'b2'}).floors.map(f=>f.id),['f3'])
})
test('管理员查询真正提交校区和楼宇，“全部”不作为条件发给后端',()=>{
  const filters={...empty(),keyword:'阅览室',roomType:'PUBLIC',departmentId:'d1',status:'ENABLED',campusId:'c1'}
  const query=adminRoomQuery(filters,2)
  assert.deepEqual(query,{campusId:'c1',buildingId:undefined,buildingFloorId:undefined,pageNo:2,pageSize:20,keyword:'阅览室',roomType:'PUBLIC',departmentId:undefined,resourceStatus:'ENABLED'})
  filters.buildingId='b1'; filters.floorId='f1'; filters.roomType='DEPARTMENT'
  assert.equal(adminRoomQuery(filters,1).buildingId,'b1')
  assert.equal(adminRoomQuery(filters,1).buildingFloorId,'f1')
  assert.equal(adminRoomQuery(filters,1).departmentId,'d1')
  filters.roomType=''
  assert.equal(adminRoomQuery(filters,1).departmentId,undefined)
})
test('更换上级清空全部下级，独立类型、状态、日期不被清除',()=>{
  const filters={campusId:'c1',buildingId:'b1',floorId:'f1',roomId:'r1',date:'2026-11-06',roomType:'DEPARTMENT',status:'ENABLED'}
  clearLocationDescendants(filters,'building')
  assert.equal(filters.campusId,'c1'); assert.equal(filters.buildingId,'b1'); assert.equal(filters.floorId,''); assert.equal(filters.roomId,'')
  filters.floorId='f2'; filters.roomId='r2'; filters.campusId='c2'
  clearLocationDescendants(filters,'campus')
  assert.deepEqual(filters,{campusId:'c2',buildingId:'',floorId:'',roomId:'',date:'2026-11-06',roomType:'DEPARTMENT',status:'ENABLED'})
})
test('学生位置来自授权空间，不混入其他院系独占位置',()=>{
  const choices=studentLocationOptions(dict,rooms,empty())
  assert.deepEqual(choices.buildings.map(b=>b.id),['b1','b2','b3'])
  assert.deepEqual(choices.floors.map(f=>f.id),['f1','f2','f3','f4'])
  assert.deepEqual(studentLocationOptions(dict,rooms,{...empty(),campusId:'c1',buildingId:'b2'}).rooms.map(r=>r.id),['r3'])
})
test('跨校区旧楼宇及旧空间被清理，合法下级保持',()=>{
  const filters={campusId:'c2',buildingId:'b1',floorId:'f1',roomId:'r1'}
  normalizeStudentLocation(dict,rooms,filters)
  assert.deepEqual(filters,{campusId:'c2',buildingId:'',floorId:'',roomId:''})
  const valid={campusId:'c1',buildingId:'b1',floorId:'f1',roomId:'r1'}
  normalizeStudentLocation(dict,rooms,valid)
  assert.equal(valid.roomId,'r1')
})
test('位置没有可见空间时保持原位置和空结果，不回退其他楼层',()=>{
  const filters={campusId:'c1',buildingId:'b2',floorId:'f3',roomId:'r3'}
  const remaining=rooms.filter(r=>r.id!=='r3')
  normalizeStudentLocation(dict,remaining,filters)
  assert.deepEqual(filters,{campusId:'c1',buildingId:'b2',floorId:'f3',roomId:''})
  assert.deepEqual(studentLocationOptions(dict,remaining,filters).rooms,[])
})
test('楼层按数字排列，跨楼宇按楼宇分组',()=>{
  const floors=[...dict.floors,{id:'f10',buildingId:'b1',floorLabel:'10F'}]
  assert.deepEqual(sortedLocationFloors(floors,dict.buildings).map(f=>f.floorLabel),['1F','2F','10F','3F','4F','5F'])
})
test('“全部”范围的楼宇楼层名称有位置上下文，选定父级后简化',()=>{
  assert.equal(buildingOptionLabel(dict,dict.buildings[2],''),'江湾 · 图书馆')
  assert.equal(buildingOptionLabel(dict,dict.buildings[2],'c2'),'图书馆')
  assert.equal(floorOptionLabel(dict,dict.floors[1],empty()),'邯郸 · 图书馆 · 1F')
  assert.equal(floorOptionLabel(dict,dict.floors[1],{...empty(),campusId:'c1',buildingId:'b1'}),'1F')
})
