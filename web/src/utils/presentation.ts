import type {Room} from '@/types/resource'
export function roomDisplayName(room: Pick<Room,'name'|'floorLabel'>): string {
  const name = room.name.trim(), floor = room.floorLabel?.trim()
  if (!floor) return name
  const parts = name.split(/\s*[·•｜|]\s*/)
  return parts.includes(floor) ? name : `${name} · ${floor}`
}
export function roomTheme(room:Room):string {return room.roomType==='DEPARTMENT'?'rust':room.name.includes('文科')?'sand':room.name.includes('江湾')?'green':'blue'}
export function roomLocation(room:Room):string {return [room.campusName,room.buildingName,room.floorLabel,room.roomType==='DEPARTMENT'?room.departmentName:null,room.roomType==='DEPARTMENT'?room.locationDescription:null].filter(Boolean).join(' · ')}
