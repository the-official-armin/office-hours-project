// Shared: changes need a PR note and a teammate review.
// Purpose: the domain rules as pure functions (no React, no storage, "now" is always passed in).
// The UI uses them to show and pre-validate. The mock store uses them to enforce. The REAL backend must enforce
// the same rules; see docs/api-contract.md.
//
// Booking rules (a student can NOT book):
//   - a past date, or an office hour that has already started
//   - a teacher's day off
//   - a full office hour, or a second spot in the same office hour
//   - an office hour that overlaps another of their bookings in time, with any teacher
// Existing bookings are flagged when disrupted, never auto-cancelled.
//
// Invitations (a teacher asks a student to come): the office hour must exist, be a working day, not have started, have room
// and not already hold that student; a student can have one waiting invitation per office hour. It holds no spot. Accepting
// books the spot with the booking rules above.
import type {
  Booking,
  BookingRequest,
  Dow,
  HoursInput,
  Invitation,
  ReminderLead,
  RuleCode,
  Teacher,
  Timing,
  TimingDraft,
} from '../types'
import { combine, DOW_LONG, dowOf, formatDateLong, formatDateShort, formatRange, toISODate } from './dates'

export const MAX_TIMINGS = 4
export const MIN_SEATS = 1
export const MAX_SEATS = 30
export const DEFAULT_SEATS = 4
export const REASON_MIN = 10
export const REASON_MAX = 300

/** How long before an office hour each reminder setting sends its reminder. */
export const LEAD_MINUTES: Record<ReminderLead, number> = { '30 minutes': 30, '1 hour': 60, '1 day': 1440 }

export interface World {
  teachers: Teacher[]
  bookings: Booking[]
}

export type Check = { ok: true } | { ok: false; code: RuleCode; message: string }

const OK: Check = { ok: true }
const fail = (code: RuleCode, message: string): Check => ({ ok: false, code, message })

/** The message of a failed check, or '' when it passed. */
export const errorOf = (c: Check): string => (c.ok ? '' : c.message)

// ---------------------------------------------------------------- lookups

export const findTeacher = (w: World, id: string): Teacher | undefined => w.teachers.find((t) => t.id === id)

export const isOff = (t: Teacher, date: string): boolean => t.daysOff.some((d) => d.date === date)

export const hasStarted = (date: string, start: string, now: Date): boolean => combine(date, start) <= now

export const runsOn = (timing: Timing, date: string): boolean => timing.days.includes(dowOf(date) as Dow)

const byStart = (a: Timing, b: Timing) => a.start.localeCompare(b.start)

export function timingOf(w: World, b: Booking): Timing | undefined {
  return findTeacher(w, b.teacherId)?.timings.find((x) => x.id === b.timingId)
}

const isConfirmed = (b: Booking) => b.status === 'confirmed'

export interface SlotRow {
  timing: Timing
  bookings: Booking[]
  taken: number
  left: number
  started: boolean
}

/**
 * Booking order: oldest first. Uses `createdAt` when both bookings have it; the backend does not send it yet, so
 * otherwise it falls back to the id (numeric ids compare as numbers, "9" before "10").
 */
export function byBookingOrder(a: Booking, b: Booking): number {
  if (a.createdAt && b.createdAt && a.createdAt !== b.createdAt) return a.createdAt.localeCompare(b.createdAt)
  return a.id.localeCompare(b.id, undefined, { numeric: true })
}

/** The office hours a teacher holds on a date, with who is booked. */
export function slotRows(w: World, t: Teacher, date: string, now: Date): SlotRow[] {
  return t.timings
    .filter((x) => runsOn(x, date))
    .sort(byStart)
    .map((timing) => {
      const bookings = w.bookings
        .filter((b) => b.teacherId === t.id && b.date === date && b.timingId === timing.id && isConfirmed(b))
        .sort(byBookingOrder)
      return {
        timing,
        bookings,
        taken: bookings.length,
        left: t.max - bookings.length,
        started: hasStarted(date, timing.start, now),
      }
    })
}

export interface Opening {
  date: string
  row: SlotRow
  teacher: Teacher
}

/** Office hours that can still be booked, in order, over the next `days` days starting at `from`. */
export function listSlots(w: World, t: Teacher, from: string, days: number, now: Date): Opening[] {
  const out: Opening[] = []
  const start = combine(from, '00:00')
  for (let i = 0; i < days; i++) {
    const date = toISODate(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))
    if (isOff(t, date)) continue
    for (const row of slotRows(w, t, date, now)) if (!row.started) out.push({ date, row, teacher: t })
  }
  return out
}

export const upcomingBookings = (w: World, pick: (b: Booking) => boolean, now: Date): Booking[] =>
  w.bookings
    .filter((b) => isConfirmed(b) && pick(b))
    .filter((b) => {
      const x = timingOf(w, b)
      return x ? !hasStarted(b.date, x.start, now) : false
    })
    .sort((a, b) => key(w, a).localeCompare(key(w, b)))

export const pastBookings = (w: World, pick: (b: Booking) => boolean, now: Date): Booking[] =>
  w.bookings
    .filter((b) => pick(b))
    .filter((b) => {
      const x = timingOf(w, b)
      return b.status === 'cancelled' || (x ? hasStarted(b.date, x.start, now) : true)
    })
    .sort((a, b) => key(w, b).localeCompare(key(w, a)))

const key = (w: World, b: Booking) => b.date + (timingOf(w, b)?.start ?? '')

export const pendingRequests = (requests: BookingRequest[], teacherId: string): BookingRequest[] =>
  requests
    .filter((r) => r.teacherId === teacherId && r.status === 'pending')
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))

// ---------------------------------------------------------------- disruptions

export type Disruption = 'out' | 'changed'

export const DISRUPT_TEXT: Record<Disruption, string> = {
  out: 'Teacher is out that day',
  changed: 'This office hour was moved',
}

/** Is an existing booking affected by a day off or a schedule change? */
export function disruption(w: World, b: Booking): Disruption | null {
  const t = findTeacher(w, b.teacherId)
  if (!t) return null
  if (isOff(t, b.date)) return 'out'
  const x = t.timings.find((y) => y.id === b.timingId)
  if (!x || !runsOn(x, b.date)) return 'changed'
  return null
}

// ---------------------------------------------------------------- booking a spot

/** Another confirmed booking of this student that overlaps `timing` on `date`, with any teacher. */
export function conflictingBooking(
  w: World,
  studentId: string,
  date: string,
  timing: Timing,
  teacherId: string,
): Booking | undefined {
  return w.bookings.find((b) => {
    if (b.studentId !== studentId || !isConfirmed(b) || b.date !== date) return false
    if (b.teacherId === teacherId && b.timingId === timing.id) return false
    const other = timingOf(w, b)
    return !!other && other.start < timing.end && timing.start < other.end
  })
}

export interface BookingAttempt {
  teacherId: string
  date: string
  timingId: string
  studentId: string
}

/**
 * Order of the checks matters: it decides which message a person sees. It is the backend's order (full before
 * already_booked), so the mock and the real server answer the same. The Book page does not depend on it for a
 * student who already holds a spot: it looks at their own bookings first (see officeHourState).
 */
export function checkBooking(w: World, a: BookingAttempt, now: Date): Check {
  const t = findTeacher(w, a.teacherId)
  const x = t?.timings.find((y) => y.id === a.timingId)
  if (!t || !x || !runsOn(x, a.date)) return fail('no_office_hour', 'That office hour does not exist.')
  if (isOff(t, a.date)) return fail('day_off', `${t.name} is out on ${formatDateLong(a.date)}.`)
  if (hasStarted(a.date, x.start, now)) return fail('past', 'That office hour has already started. Pick a later one.')
  const here = w.bookings.filter((b) => b.teacherId === t.id && b.date === a.date && b.timingId === x.id && isConfirmed(b))
  if (here.length >= t.max) return fail('full', 'That office hour is full. Pick another one.')
  if (here.some((b) => b.studentId === a.studentId)) return fail('already_booked', 'You already have a booking in this office hour.')
  const clash = conflictingBooking(w, a.studentId, a.date, x, t.id)
  if (clash) {
    const other = findTeacher(w, clash.teacherId)
    return fail('conflict', `You are already booked at that time with ${other?.name ?? 'another teacher'}.`)
  }
  return OK
}

/** Booking reason: at least 10 and at most 300 characters. */
export function checkBookingReason(text: string): Check {
  const n = text.trim().length
  if (n < REASON_MIN) {
    return fail('reason', `Tell your teacher a little more about what you need (at least ${REASON_MIN} characters).`)
  }
  if (n > REASON_MAX) return fail('reason', `Keep the reason under ${REASON_MAX} characters.`)
  return OK
}

// ---------------------------------------------------------------- request a different time

export interface RequestAttempt {
  teacherId: string
  date: string
  time: string
  reason: string
}

export function checkRequest(w: World, a: RequestAttempt, now: Date): Check {
  const t = findTeacher(w, a.teacherId)
  if (!t) return fail('not_found', 'That teacher no longer exists.')
  if (!a.date) return fail('missing', 'Choose a date.')
  if (!a.time) return fail('missing', 'Choose a time.')
  if (combine(a.date, a.time) <= now) return fail('past', 'Choose a time that hasn’t passed.')
  if (isOff(t, a.date)) return fail('day_off', `${t.name} is out on ${formatDateLong(a.date)}. Choose another day.`)
  if (a.reason.trim().length < REASON_MIN) {
    return fail('reason', `Tell ${t.name} why you need this time (at least ${REASON_MIN} characters).`)
  }
  return OK
}

/** The teacher may only accept a request whose time has not passed and is not a day off. */
export function checkAccept(w: World, r: BookingRequest, now: Date): Check {
  const t = findTeacher(w, r.teacherId)
  if (!t) return fail('not_found', 'That teacher no longer exists.')
  if (combine(r.date, r.time) <= now) return fail('past', 'That time has already passed.')
  if (isOff(t, r.date)) return fail('day_off', `You are out on ${formatDateLong(r.date)}.`)
  return OK
}

// ---------------------------------------------------------------- invite a student

export const INVITE_MESSAGE_MIN = REASON_MIN
export const INVITE_MESSAGE_MAX = REASON_MAX

export interface InviteAttempt {
  teacherId: string
  studentId: string
  /** Only used to word the messages ("Maya K. is already booked in this office hour."). */
  studentName: string
  date: string
  timingId: string
  message: string
}

/**
 * A teacher invites one student to one of their office hours. The invitation holds no spot, so the office hour only has to
 * have room now. The student's own time clashes are checked when they accept (a teacher never sees another teacher's
 * bookings). Order of the checks: choices, message, then the office hour (exists, day off, started), then who is in it.
 */
export function checkInvite(w: World, invitations: Invitation[], a: InviteAttempt, now: Date): Check {
  const t = findTeacher(w, a.teacherId)
  if (!t) return fail('not_found', 'That teacher no longer exists.')
  if (!a.studentId) return fail('missing', 'Choose a student.')
  if (!a.date || !a.timingId) return fail('missing', 'Choose an office hour.')
  const n = a.message.trim().length
  if (n < INVITE_MESSAGE_MIN) {
    return fail('reason', `Tell the student why you want to see them (at least ${INVITE_MESSAGE_MIN} characters).`)
  }
  if (n > INVITE_MESSAGE_MAX) return fail('reason', `Keep the message under ${INVITE_MESSAGE_MAX} characters.`)
  const x = t.timings.find((y) => y.id === a.timingId)
  if (!x || !runsOn(x, a.date)) return fail('no_office_hour', 'That office hour does not exist.')
  if (isOff(t, a.date)) return fail('day_off', `You are out on ${formatDateLong(a.date)}.`)
  if (hasStarted(a.date, x.start, now)) return fail('past', 'That office hour has already started. Pick a later one.')
  const who = a.studentName || 'That student'
  const here = w.bookings.filter((b) => b.teacherId === t.id && b.date === a.date && b.timingId === x.id && isConfirmed(b))
  if (here.some((b) => b.studentId === a.studentId)) return fail('already_booked', `${who} is already booked in this office hour.`)
  if (here.length >= t.max) return fail('full', 'That office hour is full. Pick another one.')
  const waiting = invitations.some(
    (i) =>
      i.status === 'pending' && i.teacherId === t.id && i.studentId === a.studentId && i.date === a.date && i.timingId === x.id,
  )
  if (waiting) return fail('already_invited', `${who} already has an invitation to this office hour.`)
  return OK
}

/** Accepting books a spot, so it follows the booking rules. Only the invited student can answer, and only once. */
export function checkAcceptInvitation(w: World, i: Invitation, studentId: string, now: Date): Check {
  if (i.studentId !== studentId || i.status !== 'pending') return fail('not_found', 'That invitation was already answered.')
  return checkBooking(w, { teacherId: i.teacherId, date: i.date, timingId: i.timingId, studentId }, now)
}

/** The office hour an invitation is for (undefined when the teacher has removed that timing). */
export const invitationTiming = (w: World, i: Invitation): Timing | undefined =>
  findTeacher(w, i.teacherId)?.timings.find((x) => x.id === i.timingId)

export type InvitationView = 'waiting' | 'accepted' | 'declined' | 'withdrawn' | 'expired'

export const INVITATION_LABEL: Record<InvitationView, string> = {
  waiting: 'Waiting',
  accepted: 'Accepted',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
  expired: 'Expired',
}

/** What to show for an invitation. A pending one whose office hour has started (or was removed) is "expired". */
export function invitationView(w: World, i: Invitation, now: Date): InvitationView {
  if (i.status !== 'pending') return i.status
  const x = invitationTiming(w, i)
  return x && !hasStarted(i.date, x.start, now) ? 'waiting' : 'expired'
}

const invitationKey = (w: World, i: Invitation) => i.date + (invitationTiming(w, i)?.start ?? '')

/** Invitations still waiting for an answer, soonest office hour first. `pick` chooses whose (a teacher's or a student's). */
export const waitingInvitations = (
  w: World,
  invitations: Invitation[],
  pick: (i: Invitation) => boolean,
  now: Date,
): Invitation[] =>
  invitations
    .filter((i) => pick(i) && invitationView(w, i, now) === 'waiting')
    .sort((a, b) => invitationKey(w, a).localeCompare(invitationKey(w, b)))

/** The list on screen: the ones waiting first (soonest first), then the rest, latest office hour first. */
export function sortInvitations(w: World, invitations: Invitation[], now: Date): Invitation[] {
  const open = waitingInvitations(w, invitations, () => true, now)
  const rest = invitations
    .filter((i) => invitationView(w, i, now) !== 'waiting')
    .sort((a, b) => invitationKey(w, b).localeCompare(invitationKey(w, a)))
  return [...open, ...rest]
}

// ---------------------------------------------------------------- seats per office hour

/** The most students booked into any ONE upcoming office hour, and how many office hours have exactly that many. */
export function fullestOfficeHour(w: World, teacherId: string, now: Date): { count: number; hours: number } {
  const counts = new Map<string, number>()
  for (const b of upcomingBookings(w, (x) => x.teacherId === teacherId, now)) {
    const key = `${b.date}|${b.timingId}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  let count = 0
  for (const n of counts.values()) if (n > count) count = n
  const hours = count === 0 ? 0 : [...counts.values()].filter((n) => n === count).length
  return { count, hours }
}

/** Seats per office hour cannot go below the fullest upcoming office hour. */
export function minSeats(w: World, teacherId: string, now: Date): number {
  return Math.max(MIN_SEATS, fullestOfficeHour(w, teacherId, now).count)
}

/** "3 is the lowest right now. One upcoming office hour already has 3 students booked." */
export function floorNote(w: World, teacherId: string, now: Date): string {
  const { count, hours } = fullestOfficeHour(w, teacherId, now)
  const who = `${count} ${count === 1 ? 'student' : 'students'} booked`
  const where = hours === 1 ? 'One upcoming office hour already has' : `${hours} upcoming office hours already have`
  return `${count} is the lowest right now. ${where} ${who}.`
}

/** One click on the stepper. `blocked` means a "-" click was refused because an office hour already has that many students. */
export function stepSeats(current: number, delta: number, floor: number): { max: number; blocked: boolean } {
  if (delta < 0 && current <= floor && floor > MIN_SEATS) return { max: current, blocked: true }
  return { max: Math.max(MIN_SEATS, Math.min(MAX_SEATS, current + delta)), blocked: false }
}

// ---------------------------------------------------------------- saving office hours

/** The first problem with the timings, in the order the editor reports them, or '' when they are valid. */
export function validateHours(list: TimingDraft[]): string {
  if (!list.length) return 'Add at least one timing so students can book you.'
  const seen = new Set<string>()
  for (const n of list) {
    const name = n.name.trim()
    if (!name) return 'Give each timing a name. Click “Name this timing” to type one.'
    if (seen.has(name.toLowerCase())) return `Two timings are called “${name}”. Give each its own name.`
    seen.add(name.toLowerCase())
    if (!n.start || !n.end) return `Set a start and an end time for ${name}.`
    if (n.start >= n.end) return `${name}: the end time must be after the start time.`
    if (!n.days.length) return `${name} has no days. Pick at least one day, or remove it.`
  }
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i]
      const b = list[j]
      const shared = a.days.find((d) => b.days.includes(d))
      if (shared && a.start < b.end && b.start < a.end) {
        return `${a.name.trim()} and ${b.name.trim()} overlap on ${DOW_LONG[shared]}. Change a time or a day.`
      }
    }
  }
  return ''
}

/** Full check of an Office hours save: timings, count, and the seat floor. */
export function checkHours(w: World, teacherId: string, input: HoursInput, now: Date): Check {
  if (input.timings.length > MAX_TIMINGS) return fail('invalid', `You can have up to ${MAX_TIMINGS} timings.`)
  const problem = validateHours(input.timings)
  if (problem) return fail('invalid', problem)
  if (!Number.isInteger(input.max) || input.max < MIN_SEATS || input.max > MAX_SEATS) {
    return fail('invalid', `Seats per office hour must be between ${MIN_SEATS} and ${MAX_SEATS}.`)
  }
  const floor = minSeats(w, teacherId, now)
  if (input.max < floor) return fail('seat_floor', floorNote(w, teacherId, now))
  return OK
}

/** Upcoming bookings that would no longer match any office hour after the save (excluding days off). */
export function orphanedBookings(w: World, teacherId: string, list: TimingDraft[], now: Date): Booking[] {
  const t = findTeacher(w, teacherId)
  if (!t) return []
  return upcomingBookings(w, (b) => b.teacherId === teacherId, now).filter((b) => {
    const x = list.find((y) => y.id === b.timingId)
    return (!x || !x.days.includes(dowOf(b.date) as Dow)) && !isOff(t, b.date)
  })
}

/** Who to tell about a schedule change, and what to say. Only upcoming confirmed bookings. */
export function hoursNotices(
  w: World,
  teacherId: string,
  list: TimingDraft[],
  now: Date,
): { studentId: string; text: string }[] {
  const t = findTeacher(w, teacherId)
  if (!t) return []
  const out: { studentId: string; text: string }[] = []
  for (const x of t.timings.filter((y) => !y.gone)) {
    const n = list.find((y) => y.id === x.id)
    const changed = !!n && (x.start !== n.start || x.end !== n.end || x.name !== n.name.trim())
    const affected = w.bookings.filter(
      (b) => b.teacherId === t.id && b.timingId === x.id && isConfirmed(b) && !hasStarted(b.date, x.start, now),
    )
    for (const b of affected) {
      if (!n) {
        out.push({ studentId: b.studentId, text: `${t.name} stopped holding ${x.name}. Your booking on ${formatDateShort(b.date)} needs a new time.` })
      } else if (!n.days.includes(dowOf(b.date) as Dow)) {
        out.push({
          studentId: b.studentId,
          text: `${t.name} no longer holds ${n.name.trim()} on ${formatDateShort(b.date)}. Cancel your booking and pick another time.`,
        })
      } else if (changed) {
        out.push({
          studentId: b.studentId,
          text: `${t.name} moved ${n.name.trim()} to ${formatRange(n.start, n.end)}. Your booking on ${formatDateShort(b.date)} still stands.`,
        })
      }
    }
  }
  return out
}

/** The teacher's timings after a save. A removed timing is kept with no days, so old bookings still resolve. */
export function applyTimings(current: Timing[], list: TimingDraft[]): Timing[] {
  const next: Timing[] = current.map((x) => {
    const n = list.find((y) => y.id === x.id)
    if (!n) return { ...x, gone: true, days: [] }
    return { id: x.id, name: n.name.trim(), start: n.start, end: n.end, days: [...n.days].sort() as Dow[], gone: false }
  })
  for (const n of list) {
    if (!current.some((x) => x.id === n.id)) {
      next.push({ id: n.id, name: n.name.trim(), start: n.start, end: n.end, days: [...n.days].sort() as Dow[], gone: false })
    }
  }
  return next
}

// ---------------------------------------------------------------- days off

/** Adding a day off: reject a past date or one already off. Existing bookings do NOT block it. */
export function checkDayOff(t: Teacher, date: string, now: Date): Check {
  if (!date) return fail('missing', 'Choose a date.')
  if (date < toISODate(now)) return fail('past', 'That date has passed. Choose today or a later day.')
  if (isOff(t, date)) return fail('duplicate_day_off', `${formatDateLong(date)} is already a day off.`)
  return OK
}

/** Upcoming confirmed bookings on a date that a day off would affect. */
export function affectedOn(w: World, teacherId: string, date: string, now: Date): Booking[] {
  return w.bookings.filter((b) => {
    if (b.teacherId !== teacherId || b.date !== date || !isConfirmed(b)) return false
    const x = timingOf(w, b)
    return x ? !hasStarted(b.date, x.start, now) : false
  })
}

/** The first day from `from` on that is not a day off and has at least one office hour (even one already started). */
export function firstOfficeDay(w: World, t: Teacher, from: string, now: Date): string {
  const start = combine(from, '00:00')
  for (let i = 0; i < 120; i++) {
    const date = toISODate(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))
    if (!isOff(t, date) && slotRows(w, t, date, now).length > 0) return date
  }
  return from
}

/** How a day looks to a student choosing where to book. */
export interface StudentDay {
  past: boolean
  off: boolean
  rows: SlotRow[]
  /** The day can be opened: not past, not a day off, and the teacher holds office hours. */
  selectable: boolean
  /** Open spots left in office hours that have not started. */
  left: number
  /** At least one office hour has not started yet. */
  bookable: boolean
  /** The student already holds a spot this day. */
  mine: boolean
  /** Bookable, but no spots left anywhere. */
  full: boolean
}

export function studentDay(w: World, t: Teacher, date: string, now: Date, studentId: string): StudentDay {
  const past = date < toISODate(now)
  const off = isOff(t, date)
  const rows = slotRows(w, t, date, now)
  const selectable = !past && !off && rows.length > 0
  let left = 0
  let bookable = false
  let mine = false
  for (const r of rows) {
    if (r.bookings.some((b) => b.studentId === studentId)) mine = true
    if (!r.started) {
      bookable = true
      left += Math.max(0, r.left)
    }
  }
  return { past, off, rows, selectable, left, bookable, mine, full: selectable && bookable && left === 0 }
}

/** The first day from `from` on with an office hour that can still be booked, or `from` when there is none. */
export function firstBookableDay(w: World, t: Teacher, from: string, now: Date): string {
  return listSlots(w, t, from, 120, now)[0]?.date ?? from
}

/** What a student can do about one office hour on the Book page. */
export type OfficeHourState =
  | { kind: 'bookable' }
  | { kind: 'full' }
  | { kind: 'booked'; booking: Booking }
  | { kind: 'started' }
  | { kind: 'clash'; with: Booking; teacher: Teacher | undefined }

/** Started wins over everything; then already booked; then a time clash; then full; otherwise bookable. */
export function officeHourState(w: World, t: Teacher, row: SlotRow, date: string, studentId: string): OfficeHourState {
  if (row.started) return { kind: 'started' }
  const mine = row.bookings.find((b) => b.studentId === studentId)
  if (mine) return { kind: 'booked', booking: mine }
  const clash = conflictingBooking(w, studentId, date, row.timing, t.id)
  if (clash) return { kind: 'clash', with: clash, teacher: findTeacher(w, clash.teacherId) }
  if (row.left <= 0) return { kind: 'full' }
  return { kind: 'bookable' }
}
