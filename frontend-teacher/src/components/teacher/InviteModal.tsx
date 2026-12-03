// Owner: Subgroup B (Teacher desktop UI). Purpose: "Invite a student": the teacher picks a student, one of their office hours
// that still has room, and writes why. Nothing is booked yet: the student accepts or declines (see Invitation in types).
import { useEffect, useId, useState, type FormEvent } from 'react'
import { teacherWorld, useTeacherData } from '../../hooks/TeacherData'
import { useAction } from '../../hooks/useAction'
import { formatDateShort, formatRange, plural, toISODate } from '../../lib/dates'
import { checkInvite, INVITE_MESSAGE_MAX, listSlots } from '../../lib/rules'
import type { StudentSummary } from '../../types'
import Button from '../common/Button'
import { ErrorText, Field, SelectInput, TextArea } from '../common/fields'
import Modal from '../common/Modal'

/** Office hours worth offering: the next 8 weeks, with room. */
const WEEKS = 8

export default function InviteModal({ onClose }: { onClose: () => void }) {
  const { data, now, getStudents, inviteStudent } = useTeacherData()
  const { run, error, setError, pending, isPending } = useAction()
  const formId = useId()

  const [students, setStudents] = useState<StudentSummary[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [studentId, setStudentId] = useState('')
  const [slot, setSlot] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let alive = true
    getStudents().then(
      (list) => alive && setStudents(list),
      (err: unknown) => alive && setLoadError(err instanceof Error ? err.message : 'Could not load the students.'),
    )
    return () => {
      alive = false
    }
  }, [getStudents])

  const world = teacherWorld(data)
  const openings = listSlots(world, data.teacher, toISODate(now), WEEKS * 7, now).filter((o) => o.row.left > 0)
  const student = students?.find((s) => s.id === studentId)

  /** Why this office hour can't take the chosen student (so the option is shown, but can't be picked). */
  const blocked = (date: string, timingId: string, bookedIds: string[]): string => {
    if (!studentId) return ''
    if (bookedIds.includes(studentId)) return 'already booked'
    const waiting = data.invitations.some(
      (i) => i.status === 'pending' && i.studentId === studentId && i.date === date && i.timingId === timingId,
    )
    return waiting ? 'already invited' : ''
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (pending) return
    const [date = '', timingId = ''] = slot.split('|')
    const attempt = { teacherId: data.teacher.id, studentId, studentName: student?.name ?? '', date, timingId, message }
    const check = checkInvite(world, data.invitations, attempt, now)
    if (!check.ok) {
      setError(check.message)
      return
    }
    const sent = await run('send', () => inviteStudent({ studentId, date, timingId, message: message.trim() }), `Invitation sent to ${student?.name ?? 'the student'}.`)
    if (sent) onClose()
  }

  return (
    <Modal
      title="Invite a student"
      subtitle="Ask a student to come to one of your office hours. They choose whether to accept."
      onClose={onClose}
      footer={
        <>
          <Button disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId} loading={isPending('send')}>
            Send invitation
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-4 pt-4">
        <Field label="Student">
          <SelectInput value={studentId} onChange={(e) => setStudentId(e.target.value)} disabled={!students}>
            <option value="">{students ? 'Choose a student' : loadError ? 'Could not load students' : 'Loading students...'}</option>
            {students?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.grade ? `${s.name} · ${s.grade}` : s.name}
              </option>
            ))}
          </SelectInput>
        </Field>

        <Field label="Office hour">
          <SelectInput value={slot} onChange={(e) => setSlot(e.target.value)}>
            <option value="">{openings.length ? 'Choose an office hour' : 'No office hour has room in the next 8 weeks'}</option>
            {openings.map((o) => {
              const why = blocked(o.date, o.row.timing.id, o.row.bookings.map((b) => b.studentId))
              return (
                <option key={`${o.date}|${o.row.timing.id}`} value={`${o.date}|${o.row.timing.id}`} disabled={!!why}>
                  {formatDateShort(o.date)} · {o.row.timing.name}, {formatRange(o.row.timing.start, o.row.timing.end)} ·{' '}
                  {why ? why : `${plural(o.row.left, 'spot')} left`}
                </option>
              )
            })}
          </SelectInput>
        </Field>

        <Field label="Message to the student">
          <TextArea
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Say why you want to see them, for example: let's go over your test corrections."
          />
          <span className="text-xs font-normal text-muted">
            They read this before they accept, and it becomes the reason on the booking. {message.trim().length}/{INVITE_MESSAGE_MAX}
          </span>
        </Field>

        <ErrorText>{error || loadError}</ErrorText>
      </form>
    </Modal>
  )
}
