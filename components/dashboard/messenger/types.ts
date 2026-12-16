import type { CallMediaType, CampusCallStatus } from '@/components/dashboard/campus-call-provider'
import type { ClassUsthad, PrincipalProfile, Student } from '@/components/dashboard/data'

export type MessengerRole = 'student' | 'usthad' | 'principal'

export interface ChatReplyRef {
  messageId: string
  senderName: string
  previewText: string
}

export interface ChatCallMeta {
  callId: string
  callType: CallMediaType
  callStatus: CampusCallStatus
  durationSec?: number
  callerId: string
  calleeId: string
}

export interface ChatLocationMeta {
  label: string
  address?: string
  latitude: number
  longitude: number
}

export interface ChatContactMeta {
  actorId: string
  name: string
  role: MessengerRole
  subtitle?: string
  avatarUrl?: string
}

export interface ChatPollOption {
  id: string
  text: string
}

export interface ChatPollMeta {
  question: string
  options: ChatPollOption[]
  allowMultiple: boolean
  votes: Record<string, string[]>
}

export interface ChatCustomList {
  id: string
  name: string
  roomIds: string[]
}

export interface ChatMessage {
  id: string
  roomId: string
  senderId: string
  senderName: string
  senderRole: MessengerRole
  senderBadge?: string
  text: string
  mediaType: 'none' | 'voice' | 'image' | 'pdf' | 'call' | 'location' | 'contact' | 'poll'
  callMeta?: ChatCallMeta
  locationMeta?: ChatLocationMeta
  contactMeta?: ChatContactMeta
  pollMeta?: ChatPollMeta
  mediaUrl?: string
  mediaCloudExpired?: boolean
  mediaName?: string
  mediaSizeLabel?: string
  mediaDurationSec?: number
  imageQuality?: 'standard' | 'hd'
  imageDimensions?: string
  replyTo?: ChatReplyRef
  reactions: Record<string, string[]>
  deliveredTo?: string[]
  deliveredAtMap?: Record<string, number>
  readBy: string[]
  readAtMap?: Record<string, number>
  starredBy?: string[]
  isForwarded?: boolean
  isEdited?: boolean
  editedAtMs?: number
  isDeleted?: boolean
  deletedBy?: string
  deletedById?: string
  deletedFor?: string[]
  createdAt: string
  createdAtMs: number
}

export interface ChatRoomMeta {
  roomId: string
  onlyAdminsCanPost: boolean
  pinnedMessageId: string | null
  groupAvatarUrl?: string
  adminActorIds?: string[]
  updatedAtMs: number
}

export interface ChatPresenceEntry {
  actorId: string
  actorName: string
  actorRole: MessengerRole
  lastSeenMs: number
  isOnline?: boolean
  hideOnline?: boolean
}

export interface ChatUserSettings {
  showOnlineStatus: boolean
  sendReadReceipts: boolean
  enterToSend: boolean
  soundEffects: boolean
  chatFontSize: 'small' | 'medium' | 'large'
  chatWallpaper: 'default' | 'pitch_dark' | 'soft_mint' | 'warm_slate'
  defaultImageQuality: 'standard' | 'hd'
}

export interface ChatLockConfig {
  enabled: boolean
  passcodeHash: string
  autoLockOnLeave: boolean
  updatedAtMs?: number
}

export interface ChatTypingEntry {
  actorId: string
  actorName: string
  mode: 'typing' | 'recording' | 'idle'
  updatedAtMs: number
}

export interface ChatRoomDescriptor {
  roomId: string
  type: 'batch_group' | 'staff_group' | 'direct_usthad' | 'direct_student'
  title: string
  searchName?: string
  subtitle: string
  badgeLabel: string
  batchName?: string
  peerId?: string
  peerRole?: MessengerRole
  avatarText: string
  avatarUrl?: string
  isStaffOnly?: boolean
}

export interface CampusMessengerProps {
  role: MessengerRole
  student?: Student
  usthad?: ClassUsthad
  principal?: PrincipalProfile
  activeClassName?: string
  mobileFullScreen?: boolean
  isMessengerVisible?: boolean
  mobileTabActive?: boolean
}

export interface LightboxImageState {
  messageId?: string
  url: string
  name: string
  senderName?: string
  createdAtMs?: number
  caption?: string
  isMine?: boolean
  quality?: 'standard' | 'hd'
  dimensions?: string
}

export interface ProfilePhotoViewerState {
  url: string
  name: string
  subtitle?: string
}
