// Teachers inviting students, at the API level: both roles act on one shared store (the signed-in person is read from the mock
// token, as in accounts.test.ts). An invitation holds no spot; the student's answer books it with the normal booking rules.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeMockToken } from '../../auth/mockToken'
import { clearToken, setToken } from '../../auth/tokenStore'
import { addDays, dowOf, toISODate } from '../../lib/dates'
import { checkBooking, listSlots } from '../../lib/rules'
import type { InviteInput, Role } from '../../types'

vi.mock('./actions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./actions')>()),
  delay: async () => undefined,
}))

import { mockStudentApi as student } from './mockStudent'
import { mockTeacherApi as teacher } from './mockTeacher'
import { getState, mutate, resetState } from './store'

const signInAs = (role: Role, id: string) => setToken(makeMockToken(role, id, Date.now() + 3_600_000), 3600, false)

beforeEach(() => {
  clearToken()
  resetState()
})
afterEach(() => clearToken())

const world = () => ({ teachers: getState().teachers, bookings: getState().bookings })
const tomorrow = () => toISODate(addDays(new Date(), 1))
const unread = (notes: { read: boolean }[]) => notes.filter((n) => !n.read).length
const MESSAGE = 'Let us go over your test corrections.'

/** A future office hour of Ms. Rivera that Maya could book right now (room, no clash), found with the rules the API enforces. */
function openSlot(skip: (date: string, timingId: string) => boolean = () => false) {
  const t = getState().teachers.find((x) => x.id === 'rivera')!
  for (const o of listSlots(world(), t, tomorrow(), 60, new Date())) {
    const attempt = { teacherId: 'rivera', date: o.date, timingId: o.row.timing.id, studentId: 'maya' }
    if (!skip(o.date, o.row.timing.id) && checkBooking(world(), attempt, new Date()).ok) return attempt
  }
  throw new Error('no open office hour found')
}

const invite = (over: Partial<InviteInput> = {}): InviteInput => {
  const a = openSlot()
  return { studentId: 'maya', date: a.date, timingId: a.timingId, message: MESSAGE, ...over }
}

const held = (date: string, timingId: string) =>
  getState().bookings.filter((b) => b.teacherId === 'rivera' && b.date === date && b.timingId === timingId && b.status === 'confirmed').length

function othersTake(date: string, timingId: string, count: number) {
  mutate((d) => {
    for (let i = 0; i < count; i++) {
      d.seq += 1
      d.bookings.push({
        id: `x${d.seq}`,
        teacherId: 'rivera',
        date,
        timingId,
        studentId: `other${d.seq}`,
        studentName: 'Someone',
        reason: 'Needs help',
        status: 'confirmed',
        createdAt: new Date().toISOString(),
      })
    }
  })
}

describe('who a teacher can invite', () => {
  it('lists every student the school has, by name, with their grade when known', async () => {
    signInAs('teacher', 'rivera')
    const list = await teacher.getStudents()
    const names = list.map((s) => s.name)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)))
    expect(list).toContainEqual({ id: 'maya', name: 'Maya K.', grade: 'Grade 10' })
    expect(list).toContainEqual({ id: 'priya', name: 'Priya S.', grade: '' }) // known from a booking only
    expect(new Set(list.map((s) => s.id)).size).toBe(list.length)
  })
})

describe('a teacher invites a student', () => {
  it('sends the invitation, tells the student, and holds no spot', async () => {
    const input = invite()
    const before = held(input.date, input.timingId)
    signInAs('student', 'maya')
    const noteCount = unread(await student.getNotes())
    const bookingCount = (await student.getBookings()).length

    signInAs('teacher', 'rivera')
    const sent = await teacher.inviteStudent({ ...input, message: `  ${MESSAGE}  ` })
    expect(sent).toMatchObject({ teacherId: 'rivera', studentId: 'maya', studentName: 'Maya K.', status: 'pending', message: MESSAGE })
    expect(Date.parse(String(sent.createdAt))).not.toBeNaN()
    expect(sent).not.toHaveProperty('bookingId')
    expect((await teacher.getInvitations()).some((i) => i.id === sent.id)).toBe(true)
    expect(held(input.date, input.timingId)).toBe(before)

    signInAs('student', 'maya')
    expect((await student.getInvitations()).some((i) => i.id === sent.id)).toBe(true)
    const notes = await student.getNotes()
    expect(unread(notes)).toBe(noteCount + 1)
    expect(notes[0].text).toMatch(/Ms\. Rivera invited you to .+ on .+\. Accept to book your spot\./)
    expect(await student.getBookings()).toHaveLength(bookingCount)
  })

  it('shows each person only their own invitations', async () => {
    signInAs('teacher', 'rivera')
    const sent = await teacher.inviteStudent(invite())
    expect((await teacher.getInvitations()).every((i) => i.teacherId === 'rivera')).toBe(true)

    signInAs('teacher', 'okafor')
    expect((await teacher.getInvitations()).some((i) => i.id === sent.id)).toBe(false)
    expect((await teacher.getInvitations()).every((i) => i.teacherId === 'okafor')).toBe(true)

    signInAs('student', 'daniel')
    const mine = await student.getInvitations()
    expect(mine.some((i) => i.id === sent.id)).toBe(false)
    expect(mine.every((i) => i.studentId === 'daniel')).toBe(true)
  })

  it('enforces the rules through the API', async () => {
    signInAs('teacher', 'rivera')
    const base = invite()
    const send = (over: Partial<InviteInput>) => teacher.inviteStudent({ ...base, ...over })

    await expect(send({ studentId: '' })).rejects.toMatchObject({ code: 'missing' })
    await expect(send({ studentId: 'nobody' })).rejects.toMatchObject({ code: 'not_found' })
    await expect(send({ message: 'short' })).rejects.toMatchObject({ code: 'reason' })
    await expect(send({ date: toISODate(addDays(new Date(), -3)) })).rejects.toMatchObject({ code: expect.stringMatching(/past|no_office_hour/) })
    await expect(send({ date: getState().teachers.find((t) => t.id === 'rivera')!.daysOff[0].date })).rejects.toMatchObject({ code: 'day_off' })

    const mine = getState().bookings.find((b) => b.studentId === 'maya' && b.teacherId === 'rivera' && b.status === 'confirmed' && b.date >= tomorrow())!
    await expect(send({ date: mine.date, timingId: mine.timingId })).rejects.toMatchObject({ code: 'already_booked' })

    othersTake(base.date, base.timingId, 4 - held(base.date, base.timingId))
    await expect(send({})).rejects.toMatchObject({ code: 'full' })

    // Nothing was saved by any of the refused attempts.
    expect(getState().invitations.filter((i) => i.teacherId === 'rivera' && i.studentId === 'maya' && i.date === base.date)).toHaveLength(0)
  })

  it('refuses a second waiting invitation to the same office hour, and allows it after a decline', async () => {
    signInAs('teacher', 'rivera')
    const input = invite()
    const first = await teacher.inviteStudent(input)
    await expect(teacher.inviteStudent(input)).rejects.toMatchObject({ code: 'already_invited' })

    signInAs('student', 'maya')
    await student.answerInvitation(first.id, 'declined')

    signInAs('teacher', 'rivera')
    await expect(teacher.inviteStudent(input)).resolves.toMatchObject({ status: 'pending' })
  })
})

describe('the student answers', () => {
  it('accepting books the spot, with the message as the reason, and tells the teacher', async () => {
    signInAs('teacher', 'rivera')
    const input = invite()
    const sent = await teacher.inviteStudent(input)
    const before = held(input.date, input.timingId)
    const teacherUnread = unread(await teacher.getNotes())

    signInAs('student', 'maya')
    const answered = await student.answerInvitation(sent.id, 'accepted')
    expect(answered.status).toBe('accepted')
    const booking = (await student.getBookings()).find((b) => b.id === answered.bookingId)!
    expect(booking).toMatchObject({
      teacherId: 'rivera',
      date: input.date,
      timingId: input.timingId,
      studentId: 'maya',
      studentName: 'Maya K.',
      reason: MESSAGE,
      status: 'confirmed',
    })
    expect(held(input.date, input.timingId)).toBe(before + 1)

    signInAs('teacher', 'rivera')
    const notes = await teacher.getNotes()
    expect(unread(notes)).toBe(teacherUnread + 1)
    expect(notes[0].text).toMatch(/Maya K\. accepted your invitation and booked .+ on /)
    expect((await teacher.getBookings()).some((b) => b.id === booking.id)).toBe(true)
    expect((await teacher.getInvitations()).find((i) => i.id === sent.id)).toMatchObject({ status: 'accepted', bookingId: booking.id })
  })

  it('cannot be answered twice', async () => {
    signInAs('teacher', 'rivera')
    const sent = await teacher.inviteStudent(invite())
    signInAs('student', 'maya')
    await student.answerInvitation(sent.id, 'accepted')
    await expect(student.answerInvitation(sent.id, 'accepted')).rejects.toMatchObject({ code: 'not_found' })
    await expect(student.answerInvitation(sent.id, 'declined')).rejects.toMatchObject({ code: 'not_found' })
  })

  it('declining books nothing and tells the teacher', async () => {
    signInAs('teacher', 'rivera')
    const input = invite()
    const sent = await teacher.inviteStudent(input)
    const before = held(input.date, input.timingId)

    signInAs('student', 'maya')
    expect((await student.answerInvitation(sent.id, 'declined')).status).toBe('declined')
    expect(held(input.date, input.timingId)).toBe(before)

    signInAs('teacher', 'rivera')
    expect((await teacher.getNotes())[0].text).toMatch(/Maya K\. declined your invitation to .+ on /)
    expect((await teacher.getInvitations()).find((i) => i.id === sent.id)?.status).toBe('declined')
  })

  it('cannot answer an invitation sent to someone else', async () => {
    signInAs('teacher', 'rivera')
    const sent = await teacher.inviteStudent(invite())
    signInAs('student', 'daniel')
    await expect(student.answerInvitation(sent.id, 'accepted')).rejects.toMatchObject({ code: 'not_found' })
    expect(getState().invitations.find((i) => i.id === sent.id)?.status).toBe('pending')
  })

  it('is refused when the office hour filled up in the meantime, and the student can still decline', async () => {
    signInAs('teacher', 'rivera')
    const input = invite()
    const sent = await teacher.inviteStudent(input)
    othersTake(input.date, input.timingId, 4 - held(input.date, input.timingId))

    signInAs('student', 'maya')
    const bookings = (await student.getBookings()).length
    await expect(student.answerInvitation(sent.id, 'accepted')).rejects.toMatchObject({ code: 'full' })
    expect(await student.getBookings()).toHaveLength(bookings)
    expect(getState().invitations.find((i) => i.id === sent.id)?.status).toBe('pending')
    await expect(student.answerInvitation(sent.id, 'declined')).resolves.toMatchObject({ status: 'declined' })
  })

  it('is refused when it overlaps another booking of the student with a different teacher', async () => {
    signInAs('teacher', 'rivera')
    const rivera = getState().teachers.find((t) => t.id === 'rivera')!
    // Ms. Rivera and Mr. Okafor both hold Lunch (12:10 - 12:40) on Tuesdays.
    const tuesday = listSlots(world(), rivera, tomorrow(), 60, new Date()).find(
      (o) =>
        o.row.timing.id === 'lunch' &&
        dowOf(o.date) === 2 &&
        checkBooking(world(), { teacherId: 'rivera', date: o.date, timingId: 'lunch', studentId: 'maya' }, new Date()).ok,
    )!
    const sent = await teacher.inviteStudent({ studentId: 'maya', date: tuesday.date, timingId: 'lunch', message: MESSAGE })
    mutate((d) => {
      d.seq += 1
      d.bookings.push({ id: `x${d.seq}`, teacherId: 'okafor', date: tuesday.date, timingId: 'lunch', studentId: 'maya', studentName: 'Maya K.', reason: 'Lab help', status: 'confirmed' })
    })

    signInAs('student', 'maya')
    await expect(student.answerInvitation(sent.id, 'accepted')).rejects.toMatchObject({ code: 'conflict' })
    expect(getState().invitations.find((i) => i.id === sent.id)?.status).toBe('pending')
  })

  it('does not tell the teacher about an accepted invitation when they turned booking emails off, but always about a decline', async () => {
    signInAs('teacher', 'rivera')
    const settings = await teacher.getSettings()
    await teacher.saveSettings({ ...settings, booking: false })
    const first = await teacher.inviteStudent(invite())
    const second = await teacher.inviteStudent(invite({ studentId: 'daniel' }))
    const before = (await teacher.getNotes()).length

    signInAs('student', 'maya')
    await student.answerInvitation(first.id, 'accepted')
    signInAs('teacher', 'rivera')
    expect(await teacher.getNotes()).toHaveLength(before)

    signInAs('student', 'daniel')
    await student.answerInvitation(second.id, 'declined')
    signInAs('teacher', 'rivera')
    expect(await teacher.getNotes()).toHaveLength(before + 1)
  })
})

describe('the teacher withdraws', () => {
  it('closes the invitation and tells the student, who can no longer answer it', async () => {
    signInAs('teacher', 'rivera')
    const sent = await teacher.inviteStudent(invite())
    await teacher.withdrawInvitation(sent.id)
    expect((await teacher.getInvitations()).find((i) => i.id === sent.id)?.status).toBe('withdrawn')
    await expect(teacher.withdrawInvitation(sent.id)).rejects.toMatchObject({ code: 'not_found' })

    signInAs('student', 'maya')
    expect((await student.getNotes())[0].text).toMatch(/Ms\. Rivera withdrew the invitation for /)
    await expect(student.answerInvitation(sent.id, 'accepted')).rejects.toMatchObject({ code: 'not_found' })
  })

  it('cannot withdraw another teacher\'s invitation, or one that was answered', async () => {
    signInAs('teacher', 'rivera')
    const sent = await teacher.inviteStudent(invite())
    signInAs('teacher', 'okafor')
    await expect(teacher.withdrawInvitation(sent.id)).rejects.toMatchObject({ code: 'not_found' })

    signInAs('student', 'maya')
    await student.answerInvitation(sent.id, 'declined')
    signInAs('teacher', 'rivera')
    await expect(teacher.withdrawInvitation(sent.id)).rejects.toMatchObject({ code: 'not_found' })
  })
})

describe('example invitations', () => {
  it('are in the seed: one waiting for Maya, one for Daniel, one Priya declined', () => {
    const list = getState().invitations
    expect(list.filter((i) => i.studentId === 'maya' && i.status === 'pending')).toHaveLength(1)
    expect(list.filter((i) => i.studentId === 'daniel' && i.status === 'pending')).toHaveLength(1)
    expect(list.filter((i) => i.studentId === 'priya' && i.status === 'declined')).toHaveLength(1)
  })

  it('can be accepted as they are seeded (the example data is consistent with the rules)', async () => {
    signInAs('student', 'maya')
    const waiting = (await student.getInvitations()).find((i) => i.status === 'pending')!
    await expect(student.answerInvitation(waiting.id, 'accepted')).resolves.toMatchObject({ status: 'accepted' })
    signInAs('student', 'daniel')
    const forDaniel = (await student.getInvitations()).find((i) => i.status === 'pending')!
    await expect(student.answerInvitation(forDaniel.id, 'accepted')).resolves.toMatchObject({ status: 'accepted' })
  })
})
