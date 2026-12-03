// Owner: Subgroup B (Teacher desktop UI). The ONLY way Teacher pages reach data.
// VITE_USE_MOCKS=true (default) answers from the local mock store; false calls the real backend.
// Paths follow backend/README.md (the source of truth). The backend enforces every rule in src/lib/rules.ts.
import type {
  Booking,
  BookingRequest,
  DayOff,
  HoursInput,
  Invitation,
  InviteInput,
  Note,
  StudentSummary,
  Teacher,
  TeacherSettings,
} from '../types'
import { guardMock } from '../auth/guardMock'
import { USE_MOCKS, request } from './client'
import { emptyIfMissing } from './errors'
import { mockTeacherApi } from './mocks/mockTeacher'

export interface TeacherApi {
  /** The signed-in teacher: name, subject, seats, timings (removed ones have gone=true) and days off. */
  getTeacher(): Promise<Teacher>
  getSettings(): Promise<TeacherSettings>
  saveSettings(input: TeacherSettings): Promise<TeacherSettings>
  /** All of this teacher's bookings, every status. */
  getBookings(): Promise<Booking[]>
  /** All of this teacher's requests, every status. */
  getRequests(): Promise<BookingRequest[]>
  /** Save timings and seats. Bookings are kept; affected students are notified. */
  saveHours(input: HoursInput): Promise<{ orphaned: number }>
  /** Allowed even when bookings exist; they are kept and counted in `affected`. */
  addDayOff(input: { date: string; reason: string }): Promise<{ dayOff: DayOff; affected: number }>
  removeDayOff(date: string): Promise<void>
  answerRequest(id: string, answer: 'accepted' | 'declined'): Promise<BookingRequest>
  /** The students this teacher can invite (name and grade). */
  getStudents(): Promise<StudentSummary[]>
  /** Every invitation this teacher sent, whatever its status. */
  getInvitations(): Promise<Invitation[]>
  /** Asks a student to come to one of this teacher's office hours. It holds no spot; the student's answer books it. */
  inviteStudent(input: InviteInput): Promise<Invitation>
  /** Takes back an invitation the student has not answered yet. */
  withdrawInvitation(id: string): Promise<void>
  getNotes(): Promise<Note[]>
  markNotesRead(): Promise<void>
}

const body = (value: unknown): RequestInit => ({ body: JSON.stringify(value) })

// Shared resources take ?view=teacher; teacher-only things (profile, settings, schedule, days off) sit under /teacher.
export const realTeacherApi: TeacherApi = {
  getTeacher: () => request('/teacher/profile'),
  getSettings: () => request('/teacher/settings'),
  saveSettings: (input) => request('/teacher/settings', { method: 'PUT', ...body(input) }),
  getBookings: () => request('/bookings?view=teacher'),
  getRequests: () => request('/requests?view=teacher'),
  saveHours: (input) => request('/teacher/schedule', { method: 'PUT', ...body(input) }),
  addDayOff: (input) => request('/teacher/days-off', { method: 'POST', ...body(input) }),
  removeDayOff: (date) => request(`/teacher/days-off/${date}`, { method: 'DELETE' }),
  answerRequest: (id, answer) => request(`/requests/${id}/answer`, { method: 'POST', ...body({ answer }) }),
  // Invitations are not in the backend yet (proposed in docs/api-contract.md, "Invitations").
  getStudents: () => request('/teacher/students'),
  getInvitations: () => emptyIfMissing(request<Invitation[]>('/invitations?view=teacher')),
  inviteStudent: (input) => request('/invitations', { method: 'POST', ...body(input) }),
  withdrawInvitation: (id) => request(`/invitations/${id}`, { method: 'DELETE' }),
  getNotes: () => request('/notifications?view=teacher'),
  markNotesRead: () => request('/notifications/read-all?view=teacher', { method: 'POST' }),
}

export const teacherApi: TeacherApi = USE_MOCKS ? guardMock(mockTeacherApi) : realTeacherApi

export { USE_MOCKS }
