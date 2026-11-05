export interface Violation {
  id:string;reservationId:string;studentId:string;occurredAt:string;revokedAt:string|null;revokedByAccountId:string|null;revocationReason:string|null;createdAt:string;updatedAt:string;roomName:string;seatCode:string;usageDate:string
}
export interface AdminViolation extends Violation {loginName:string;studentName:string}
export interface Suspension {id:string;studentId:string;triggerViolationId:string;triggeredAt:string;suspendedUntil:string;isValid:boolean;invalidatedAt:string|null;createdAt:string;updatedAt:string;basisViolationIds:string[]}
