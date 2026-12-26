import { request } from './client'
import { actOnApplication, classroomApplication, classroomApplications, createClassroomApplication, eligibleClassrooms } from './classroom'
import { availability, calendar as reservationCalendar, cancelReservation as cancelSeatReservation, createReservation, reservation, reservations, seatMap } from './reservation'
import { createRepair, processRepair, repairAssignees, repairOrder, repairOrders } from './workflow'
import type { AssistantGateway, AssistantInterpretation } from '@/types/assistant'

export function interpretAssistant(text: string, context?: string) {
  return request<AssistantInterpretation>({
    url: '/workflow/assistant/interpretations',
    method: 'POST',
    timeout: 45_000,
    data: context ? { text, context } : { text },
  })
}

export function createAssistantGateway(): AssistantGateway {
  return {
    interpret: interpretAssistant,
    roomAvailability: (usageDate, startAt, endAt, hasPower) => availability(hasPower === undefined ? { usageDate, startAt, endAt } : { usageDate, startAt, endAt, hasPower }),
    seatMap: (roomId, usageDate, startAt, endAt, hasPower) => seatMap(roomId, hasPower === undefined ? { usageDate, startAt, endAt } : { usageDate, startAt, endAt, hasPower }),
    calendar: () => reservationCalendar(),
    history: () => reservations({ pageNo: 1, pageSize: 20, scope: 'HISTORY' }),
    upcoming: (pageNo = 1, pageSize = 20) => reservations({ pageNo, pageSize, scope: 'UPCOMING' }),
    reservation: (id) => reservation(id),
    cancelReservation: (id) => cancelSeatReservation(id),
    eligibleClassrooms: () => eligibleClassrooms(),
    applications: (scope) => classroomApplications(scope, 1),
    application: (id) => classroomApplication(id),
    repairs: (scope) => repairOrders(scope, 1),
    repair: (id) => repairOrder(id),
    assignees: (roomId) => repairAssignees(roomId, 1, ''),
    submitSeat: (input, key) => createReservation(key, input),
    submitClassroom: (input, key) => createClassroomApplication(input, key),
    submitRepair: (input, key) => createRepair(input, key),
    submitClassroomAction: (id, action, comment) => actOnApplication(id, action, comment),
    submitRepairAction: (id, action, data) => processRepair(id, action, data),
  }
}
