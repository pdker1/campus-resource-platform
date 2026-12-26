import type { Building, Dictionaries, Floor, Room, RoomQuery, ResourceStatus } from '../types/resource'

export interface LocationFilters { campusId: string; buildingId: string; floorId: string }
export interface StudentLocationFilters extends LocationFilters { roomId: string }
export interface AdminRoomFilters extends LocationFilters {
  keyword: string
  roomType: Room['roomType'] | ''
  departmentId: string
  status: ResourceStatus | ''
}
export type LocationLevel = 'campus' | 'building' | 'floor'

export function sortedLocationFloors(floors: Floor[], buildings: Building[]) {
  const order = new Map(buildings.map((b,index) => [b.id,index]))
  return [...floors].sort((a,b) => (order.get(a.buildingId) ?? 0) - (order.get(b.buildingId) ?? 0)
    || a.floorLabel.localeCompare(b.floorLabel,'zh-CN',{numeric:true}))
}

export function locationOptions(dict: Dictionaries, filters: LocationFilters) {
  const buildings = dict.buildings.filter(b => !filters.campusId || b.campusId === filters.campusId)
  const floors = sortedLocationFloors(dict.floors.filter(f => buildings.some(b => b.id === f.buildingId)
    && (!filters.buildingId || f.buildingId === filters.buildingId)),buildings)
  return { campuses: dict.campuses, buildings, floors }
}

export function clearLocationDescendants(filters: LocationFilters & {roomId?: string}, level: LocationLevel) {
  if (level === 'campus') filters.buildingId = ''
  if (level === 'campus' || level === 'building') filters.floorId = ''
  if (filters.roomId !== undefined) filters.roomId = ''
}

export function locationQuery(filters: LocationFilters) {
  return { campusId: filters.campusId || undefined, buildingId: filters.buildingId || undefined,
    buildingFloorId: filters.floorId || undefined }
}

export function adminRoomQuery(filters: AdminRoomFilters, pageNo: number, pageSize = 20): RoomQuery {
  return { ...locationQuery(filters), pageNo, pageSize, keyword: filters.keyword || undefined,
    roomType: filters.roomType || undefined, departmentId: filters.roomType === 'DEPARTMENT' ? filters.departmentId || undefined : undefined,
    resourceStatus: filters.status || undefined }
}

/** Only authorized rooms add new location options. Keep a selected empty location so a refresh never broadens the query. */
export function studentLocationOptions(dict: Dictionaries, rooms: Room[], filters: StudentLocationFilters) {
  const campuses = dict.campuses.filter(c => rooms.some(r => r.campusId === c.id) || c.id === filters.campusId)
  const campusRooms = rooms.filter(r => !filters.campusId || r.campusId === filters.campusId)
  const buildings = dict.buildings.filter(b => (!filters.campusId || b.campusId === filters.campusId)
    && (campusRooms.some(r => r.buildingId === b.id) || b.id === filters.buildingId))
  const buildingRooms = campusRooms.filter(r => !filters.buildingId || r.buildingId === filters.buildingId)
  const floors = sortedLocationFloors(dict.floors.filter(f => buildingRooms.some(r => r.buildingFloorId === f.id)
    || f.id === filters.floorId && buildings.some(b => b.id === f.buildingId) && (!filters.buildingId || f.buildingId === filters.buildingId)),buildings)
  const candidates = buildingRooms.filter(r => !filters.floorId || r.buildingFloorId === filters.floorId)
  return { campuses, buildings, floors, rooms: candidates }
}

/** Discard inconsistent descendants, but preserve a valid location even when it now contains no visible room. */
export function normalizeStudentLocation(dict: Dictionaries, rooms: Room[], filters: StudentLocationFilters) {
  if (filters.campusId && !dict.campuses.some(c => c.id === filters.campusId)) {
    filters.campusId = ''; clearLocationDescendants(filters,'campus')
  }
  const building = dict.buildings.find(b => b.id === filters.buildingId)
  if (filters.buildingId && (!building || filters.campusId && building.campusId !== filters.campusId)) {
    filters.buildingId = ''; clearLocationDescendants(filters,'building')
  }
  const floor = dict.floors.find(f => f.id === filters.floorId)
  const floorBuilding = dict.buildings.find(b => b.id === floor?.buildingId)
  if (filters.floorId && (!floor || !floorBuilding || filters.buildingId && floor.buildingId !== filters.buildingId
    || filters.campusId && floorBuilding.campusId !== filters.campusId)) {
    filters.floorId = ''; clearLocationDescendants(filters,'floor')
  }
  const options = studentLocationOptions(dict,rooms,filters)
  if (filters.roomId && !options.rooms.some(r => r.id === filters.roomId)) filters.roomId = ''
}

export function buildingOptionLabel(dict: Dictionaries, building: Building, campusId: string) {
  return campusId ? building.name : `${dict.campuses.find(c => c.id === building.campusId)?.name || ''} · ${building.name}`
}

export function floorOptionLabel(dict: Dictionaries, floor: Floor, filters: LocationFilters) {
  if (filters.buildingId) return floor.floorLabel
  const building = dict.buildings.find(b => b.id === floor.buildingId)
  return [!filters.campusId ? dict.campuses.find(c => c.id === building?.campusId)?.name : null,building?.name,floor.floorLabel].filter(Boolean).join(' · ')
}
