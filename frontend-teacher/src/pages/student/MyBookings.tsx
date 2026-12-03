// Owner: Subgroup B (Teacher desktop UI). Purpose: the student's bookings (upcoming and past), their requests for a
// different time, and the invitations teachers sent them. Cancelling asks first. Bookings the teacher disrupted are flagged,
// never removed.
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Button, { Pill } from '../../components/common/Button'
import Card, { Empty, Row } from '../../components/common/Card'
import { ConfirmBar } from '../../components/common/Banner'
import Chip from '../../components/common/Chip'
import { ErrorText } from '../../components/common/fields'
import PageHeader from '../../components/common/PageHeader'
import { DateBlock } from '../../components/common/SpotDots'
import InvitationRow from '../../components/student/InvitationRow'
import { myWorld, spotWorld, useStudentData } from '../../hooks/StudentData'
import { useAction } from '../../hooks/useAction'
import { formatDateShort, formatRange, formatTime } from '../../lib/dates'
import {
  checkAcceptInvitation,
  DISRUPT_TEXT,
  disruption,
  errorOf,
  findTeacher,
  invitationTiming,
  invitationView,
  pastBookings,
  sortInvitations,
  timingOf,
  upcomingBookings,
  waitingInvitations,
} from '../../lib/rules'
import type { Booking } from '../../types'

type Tab = 'up' | 'past' | 'req' | 'inv'

export default function MyBookings() {
  const { data, now, cancelBooking, cancelRequest, answerInvitation } = useStudentData()
  const { run, error, pending, isPending } = useAction()
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab')
  const tab: Tab = raw === 'past' || raw === 'req' || raw === 'inv' ? raw : 'up'

  const [cancelId, setCancelId] = useState('')
  const [message, setMessage] = useState('')
  const yesRef = useRef<HTMLButtonElement>(null)
  const messageRef = useRef<HTMLDivElement>(null)
  // The Cancel buttons, so focus can go back to the right one after "Keep it" (the button is re-created).
  const cancelButtons = useRef(new Map<string, HTMLButtonElement | null>())
  const returnTo = useRef<string | null>(null)

  useEffect(() => {
    if (cancelId) {
      yesRef.current?.focus()
    } else if (returnTo.current) {
      cancelButtons.current.get(returnTo.current)?.focus()
      returnTo.current = null
    }
  }, [cancelId])

  useEffect(() => {
    if (message) messageRef.current?.focus()
  }, [message])

  const world = myWorld(data)
  const up = upcomingBookings(world, () => true, now)
  const past = pastBookings(world, () => true, now)
  const mine = [...data.requests].sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
  const open = mine.filter((r) => r.status === 'pending').length
  const spots = spotWorld(data)
  const invitations = sortInvitations(world, data.invitations, now)
  const invitesOpen = waitingInvitations(world, data.invitations, () => true, now).length

  const go = (next: Tab) => {
    setCancelId('')
    setMessage('')
    setParams({ tab: next })
  }

  const line = (b: Booking) => {
    const t = findTeacher(world, b.teacherId)
    const x = timingOf(world, b)
    return (
      <div className="min-w-0 flex-[1_1_180px]">
        <div className="text-[15px] font-bold">
          {t?.name} &middot; {t?.subject}
        </div>
        <div className="mt-0.5 text-[13px] text-muted">
          {x?.name} &middot; {x ? formatRange(x.start, x.end) : ''}
        </div>
        <div className="mt-1 text-[13px] text-ink2">{b.reason}</div>
      </div>
    )
  }

  const cancelBookingNow = async (b: Booking) => {
    const t = findTeacher(world, b.teacherId)
    const done = await run(b.id, async () => {
      await cancelBooking(b.id)
      return true
    })
    if (done) {
      setCancelId('')
      setMessage(`Booking cancelled. ${t?.name ?? 'Your teacher'} was told and a spot is open again.`)
    }
  }

  return (
    <>
      <PageHeader title="My bookings" subtitle="Your bookings, the requests you sent for other times, and invitations from your teachers." />

      <Card aria-label="Bookings" className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2 pb-2" role="group" aria-label="Show">
          <Pill pressed={tab === 'up'} onClick={() => go('up')}>
            Upcoming ({up.length})
          </Pill>
          <Pill pressed={tab === 'past'} onClick={() => go('past')}>
            Past ({past.length})
          </Pill>
          <Pill pressed={tab === 'req'} onClick={() => go('req')}>
            Requests ({open} open)
          </Pill>
          <Pill pressed={tab === 'inv'} onClick={() => go('inv')}>
            Invitations ({invitesOpen} open)
          </Pill>
        </div>
        <ErrorText>{error}</ErrorText>
        <div
          ref={messageRef}
          tabIndex={-1}
          role="status"
          className={message && tab === 'up' ? 'mb-2 rounded-xl bg-tint px-4 py-3 text-sm font-semibold text-tint-ink outline-none' : ''}
        >
          {tab === 'up' ? message : ''}
        </div>

        {tab === 'up' &&
          (up.length === 0 ? (
            <Empty>
              No upcoming bookings.{' '}
              <Link to="/student/teachers" className="font-bold text-link">
                Find a teacher
              </Link>{' '}
              to book your next office hour.
            </Empty>
          ) : (
            up.map((b) => {
              const dis = disruption(world, b)
              const asking = cancelId === b.id
              const t = findTeacher(world, b.teacherId)
              return (
                <Row key={b.id} top>
                  <DateBlock date={b.date} />
                  {line(b)}
                  <div className="flex flex-col items-start gap-1.5">
                    {dis ? <Chip kind="amber">{DISRUPT_TEXT[dis]}</Chip> : <Chip>Booked</Chip>}
                  </div>
                  {!asking && (
                    <Button
                      ref={(el) => {
                        cancelButtons.current.set(b.id, el)
                      }}
                      variant="danger"
                      aria-label={`Cancel booking with ${t?.name} on ${formatDateShort(b.date)}`}
                      onClick={() => {
                        setMessage('')
                        setCancelId(b.id)
                      }}
                    >
                      Cancel
                    </Button>
                  )}
                  {asking && (
                    <div className="basis-full">
                      <ConfirmBar message={`Cancel this booking? ${t?.name} will be told, and your spot opens up for other students.`}>
                        <Button ref={yesRef} variant="dangerfill" loading={isPending(b.id)} onClick={() => void cancelBookingNow(b)}>
                          Yes, cancel
                        </Button>
                        <Button
                          disabled={isPending(b.id)}
                          onClick={() => {
                            returnTo.current = b.id
                            setCancelId('')
                          }}
                        >
                          Keep it
                        </Button>
                      </ConfirmBar>
                    </div>
                  )}
                </Row>
              )
            })
          ))}

        {tab === 'past' &&
          (past.length === 0 ? (
            <Empty>Nothing here yet.</Empty>
          ) : (
            past.map((b) => (
              <Row key={b.id} top>
                <DateBlock date={b.date} kind="past" />
                {line(b)}
                {b.status === 'cancelled' ? <Chip kind="past">Cancelled</Chip> : <Chip>Attended</Chip>}
              </Row>
            ))
          ))}

        {tab === 'req' &&
          (mine.length === 0 ? (
            <Empty>You haven&rsquo;t sent any requests. To ask for a time outside office hours, open a teacher and choose &ldquo;Need a different time?&rdquo;.</Empty>
          ) : (
            mine.map((r) => (
              <Row key={r.id} top>
                <div className="min-w-0 flex-[1_1_300px]">
                  <div className="flex justify-between gap-3">
                    <b className="text-[15px]">{findTeacher(world, r.teacherId)?.name}</b>
                    <span className="text-[13px] text-muted">
                      {formatDateShort(r.date)} &middot; {formatTime(r.time)}
                    </span>
                  </div>
                  <div className="mt-1 text-[13px] text-ink2">{r.reason}</div>
                  {r.note && <div className="mt-1 text-[13px] text-muted">{r.note}</div>}
                </div>
                {r.status === 'pending' ? <Chip kind="amber">Pending</Chip> : r.status === 'accepted' ? <Chip>Accepted</Chip> : <Chip kind="past">Declined</Chip>}
                {r.status === 'pending' && (
                  <Button
                    disabled={pending}
                    loading={isPending(r.id)}
                    onClick={() => run(r.id, () => cancelRequest(r.id), 'Request cancelled.')}
                  >
                    Cancel request
                  </Button>
                )}
              </Row>
            ))
          ))}

        {tab === 'inv' &&
          (invitations.length === 0 ? (
            <Empty>No invitations. When a teacher invites you to an office hour, it shows up here and on your home page.</Empty>
          ) : (
            invitations.map((i, n) => {
              const t = findTeacher(world, i.teacherId)
              const view = invitationView(world, i, now)
              return (
                <InvitationRow
                  key={i.id}
                  first={n === 0}
                  invitation={i}
                  teacher={t}
                  timing={invitationTiming(world, i)}
                  view={view}
                  blocked={view === 'waiting' ? errorOf(checkAcceptInvitation(spots, i, data.settings.id, now)) : ''}
                  busy={isPending(`accepted:${i.id}`) ? 'accepted' : isPending(`declined:${i.id}`) ? 'declined' : null}
                  disabled={pending}
                  onAnswer={(answer) =>
                    run(
                      `${answer}:${i.id}`,
                      () => answerInvitation(i.id, answer),
                      answer === 'accepted' ? `Booked with ${t?.name ?? 'your teacher'}. They were told.` : 'Invitation declined.',
                    )
                  }
                />
              )
            })
          ))}
      </Card>
    </>
  )
}
