// Owner: Subgroup B (Teacher desktop UI). One invitation from a teacher, as the student sees it (Home and My bookings).
// Presentational: the page owns the answer and its pending state. While it is waiting the student can Accept (which books the
// spot) or Decline. When the booking rules would refuse the booking right now, Accept is off and the reason is shown.
import { formatRange } from '../../lib/dates'
import { INVITATION_LABEL, type InvitationView } from '../../lib/rules'
import type { Invitation, Teacher, Timing } from '../../types'
import Button from '../common/Button'
import { Row } from '../common/Card'
import Chip from '../common/Chip'
import { DateBlock } from '../common/SpotDots'

interface Props {
  invitation: Invitation
  teacher: Teacher | undefined
  timing: Timing | undefined
  view: InvitationView
  /** Why accepting would be refused right now ('' when it would work). Only used while the invitation is waiting. */
  blocked: string
  busy: 'accepted' | 'declined' | null
  disabled: boolean
  /** First row in a list: no line above it. */
  first?: boolean
  onAnswer: (answer: 'accepted' | 'declined') => void
}

export default function InvitationRow({ invitation: i, teacher, timing, view, blocked, busy, disabled, first = false, onAnswer }: Props) {
  const name = teacher?.name ?? 'Your teacher'
  const waiting = view === 'waiting'
  return (
    <Row first={first} top>
      <DateBlock date={i.date} kind={waiting ? 'tint' : 'past'} />
      <div className="min-w-0 flex-[1_1_220px]">
        <div className="text-[15px] font-bold">
          {name}
          {teacher && <> &middot; {teacher.subject}</>}
        </div>
        <div className="mt-0.5 text-[13px] text-muted">
          {timing?.name} &middot; {timing ? formatRange(timing.start, timing.end) : ''}
        </div>
        <p className="mt-1 text-[13px] leading-normal text-ink2">{i.message}</p>
        {waiting && blocked && (
          <p role="status" className="mt-2 rounded-lg bg-amber px-3 py-2 text-[13px] font-semibold text-amber-ink">
            {blocked}
          </p>
        )}
      </div>
      {waiting ? (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            disabled={disabled || !!blocked}
            loading={busy === 'accepted'}
            aria-label={`Accept the invitation from ${name}`}
            onClick={() => onAnswer('accepted')}
          >
            Accept
          </Button>
          <Button disabled={disabled} loading={busy === 'declined'} aria-label={`Decline the invitation from ${name}`} onClick={() => onAnswer('declined')}>
            Decline
          </Button>
        </div>
      ) : (
        <Chip kind={view === 'accepted' ? 'tint' : 'past'}>{INVITATION_LABEL[view]}</Chip>
      )}
    </Row>
  )
}
