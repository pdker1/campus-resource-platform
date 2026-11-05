import type {Room} from '@/types/resource'
export function roomTheme(room:Room):string {return room.roomType==='DEPARTMENT'?'rust':room.name.includes('文科')?'sand':room.name.includes('江湾')?'green':'blue'}
export function roomLocation(room:Room):string {return room.roomType==='PUBLIC'?[room.campusName,room.buildingName,room.floorLabel].filter(Boolean).join(' · '):`${room.departmentName} · ${room.locationDescription}`}
