export type ChatRole = 'usthad' | 'academic' | 'language' | 'campus'

export interface ServerCampusNotification {
  id: string
  type: 'notice' | 'attendance' | 'period-attendance' | 'leave' | 'chat'
  title: string
  message: string
  category?: string
  targetClass?: string
  targetClasses?: string[]
  targetStudentId?: string
  targetRecipientId?: string
  targetRecipientIds?: string[]
  targetPrincipalAndManagerOnly?: boolean
  targetStaffOnly?: boolean
  actorId?: string
  actorName?: string
  href?: string
  createdAt: string
  createdAtMs: number
}

export interface ServerCampusState {
  updatedAtMs: number
  customNotices: unknown[] | null
  attendanceOverrides: Record<string, unknown> | null
  periodSubmissions: Record<string, unknown> | null
  deletedPeriodKeys: Record<string, number>
  academyAdminConfig: Record<string, unknown> | null
  notifications: ServerCampusNotification[]
}

export interface PushDispatchers {
  dispatchWebPushForNotification: (notif: ServerCampusNotification) => void
  dispatchWebPushForIncomingCall: (record: {
    id: string
    callType: 'voice' | 'video'
    callerId: string
    callerName: string
    calleeId: string
  }) => void
}
