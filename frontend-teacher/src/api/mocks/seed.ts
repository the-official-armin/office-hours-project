// Owner: Subgroup B (Teacher desktop UI). Example data for the local mock store, built from today's date so the
// screens are never empty. Ported from seed() in design/reference.
import type {
  Booking,
  BookingRequest,
  Dow,
  Invitation,
  Note,
  StudentPrefs,
  Teacher,
  TeacherPrefs,
  Timing,
} from '../../types'
import { addDays, formatDateLong, formatDateShort, formatTime, startOfDay, toISODate } from '../../lib/dates'
import { DEFAULT_SEATS } from '../../lib/rules'

export const STORAGE_VERSION = 3

/** The people mock mode answers for when nobody has signed in (unit tests). In the app it is whoever signed in. */
export const ME_TEACHER = 'rivera'
export const ME_STUDENT = 'maya'

export interface DemoState {
  version: number
  teachers: Teacher[]
  bookings: Booking[]
  requests: BookingRequest[]
  /** Invitations teachers sent to students. */
  invitations: Invitation[]
  /** Each person's notifications, by their id ("maya", "rivera"...). */
  notes: Record<string, Note[]>
  /** Each teacher's / student's email switches and reminder time, by id. A person with no entry has the defaults. */
  teacherPrefs: Record<string, TeacherPrefs>
  studentPrefs: Record<string, StudentPrefs>
  seq: number
}

const HOUR = 3_600_000

export const defaultTeacherPrefs = (): TeacherPrefs => ({ email: '', remind: true, booking: true, cancel: true, request: true, morning: false, lead: '1 hour' })

export const defaultStudentPrefs = (id: string, name: string, grade = ''): StudentPrefs => ({ id, name, grade, email: '', remind: true, booked: true, answer: true, out: true, lead: '1 hour' })

export function seedState(now: Date): DemoState {
  const t0 = startOfDay(now)
  let seq = 100
  const id = (prefix: string) => `${prefix}${++seq}`

  /** The next `n` dates, starting tomorrow, that fall on one of these weekdays. */
  const fwd = (dows: number[], n: number): string[] => {
    const out: string[] = []
    for (let d = addDays(t0, 1); out.length < n; d = addDays(d, 1)) if (dows.includes(d.getDay())) out.push(toISODate(d))
    return out
  }
  /** The previous `n` dates, starting yesterday, that fall on one of these weekdays. */
  const back = (dows: number[], n: number): string[] => {
    const out: string[] = []
    for (let d = addDays(t0, -1); out.length < n; d = addDays(d, -1)) if (dows.includes(d.getDay())) out.push(toISODate(d))
    return out
  }

  const timing = (tid: string, name: string, start: string, end: string, days: Dow[]): Timing => ({
    id: tid,
    name,
    start,
    end,
    days,
  })
  const teacher = (tid: string, name: string, subject: string, group: string, timings: Timing[]): Teacher => ({
    id: tid,
    name,
    subject,
    group,
    max: DEFAULT_SEATS,
    timings,
    daysOff: [],
  })

  const lunch = (days: Dow[]) => timing('lunch', 'Lunch', '12:10', '12:40', days)
  const after = (days: Dow[]) => timing('after', 'After school', '15:30', '16:00', days)
  const teachers: Teacher[] = [
    teacher('rivera', 'Ms. Rivera', 'Mathematics', 'Math', [lunch([2, 4]), after([2, 4])]),
    teacher('okafor', 'Mr. Okafor', 'Chemistry', 'Science', [lunch([2, 5])]),
    teacher('brooks', 'Ms. Brooks', 'Biology', 'Science', [lunch([2, 4])]),
    teacher('lindqvist', 'Dr. Lindqvist', 'English', 'English', [after([2, 5])]),
    teacher('alvarez', 'Ms. Alvarez', 'Spanish', 'Languages', [lunch([3, 4])]),
    teacher('tanaka', 'Mr. Tanaka', 'World History', 'History', [after([1, 3])]),
  ]
  const byId = (tid: string) => teachers.find((t) => t.id === tid)!

  const bookings: Booking[] = []
  const add = (
    teacherId: string,
    date: string,
    timingId: string,
    studentName: string,
    studentId: string,
    reason: string,
    status: Booking['status'] = 'confirmed',
  ) =>
    // Made two days ago, one minute apart, so every office hour lists its students in booking order.
    bookings.push({
      id: id('b'),
      teacherId,
      date,
      timingId,
      studentName,
      studentId,
      reason,
      status,
      createdAt: new Date(now.getTime() - 2 * 24 * HOUR + bookings.length * 60_000).toISOString(),
    })
  const ME = 'Maya K.'

  /* Ms. Rivera (the teacher view) */
  const riv = fwd([2, 4], 12)
  add('rivera', riv[0], 'lunch', ME, 'maya', 'Review homework problems 12–18.')
  add('rivera', riv[0], 'lunch', 'Daniel O.', 'daniel', 'Questions on the graphing project rubric.')
  add('rivera', riv[0], 'lunch', 'Priya S.', 'priya', 'Not sure how to start the word problems.')
  add('rivera', riv[0], 'after', 'Ethan W.', 'ethan', 'Wants feedback on his test corrections.')
  add('rivera', riv[1], 'lunch', 'Hana B.', 'hana', 'Prep for the unit 3 exam.')
  add('rivera', riv[1], 'lunch', 'Leo M.', 'leo', 'Catch up after missing two classes.')
  add('rivera', riv[2], 'lunch', 'Noor A.', 'noor', 'Check my work on factoring.')
  add('rivera', riv[2], 'lunch', 'Jonas R.', 'jonas', 'Study group review for the quiz.')
  add('rivera', riv[2], 'lunch', 'Zoe T.', 'zoe', 'Retake plan for the last test.')
  add('rivera', riv[2], 'lunch', 'Ines F.', 'ines', 'Confused about slope-intercept form.')
  add('rivera', riv[3], 'lunch', 'Tariq A.', 'tariq', 'Help with the extra credit problem.')
  byId('rivera').daysOff = [
    { date: riv[3], reason: 'Parent conference day' },
    { date: riv[5], reason: 'Field trip' },
    { date: riv[9], reason: 'Holiday break' },
  ]
  // This week's office hours that already happened (today counts), so history is never empty.
  const monday = addDays(t0, -((t0.getDay() + 6) % 7))
  for (let i = 0; i < 5; i++) {
    const d = addDays(monday, i)
    if (d <= t0 && (d.getDay() === 2 || d.getDay() === 4)) {
      const k = toISODate(d)
      add('rivera', k, 'lunch', 'Mia C.', 'mia', 'Help with the homework set.')
      add('rivera', k, 'lunch', 'Omar H.', 'omar', 'Quiz retake planning.')
      add('rivera', k, 'lunch', 'Lena V.', 'lena', 'Check my graphs.')
      add('rivera', k, 'after', 'Sam D.', 'sam', 'Review the unit test.')
    }
  }

  /* other teachers */
  const ok = fwd([2, 5], 6)
  add('okafor', ok[0], 'lunch', 'Daniel O.', 'daniel', 'Lab report questions.')
  add('okafor', ok[0], 'lunch', 'Hana B.', 'hana', 'Review moles and molar mass.')
  add('okafor', ok[1], 'lunch', 'Leo M.', 'leo', 'Catch up on the titration lab.')
  add('okafor', ok[1], 'lunch', ME, 'maya', 'Questions about balancing equations.')
  add('okafor', ok[2], 'lunch', 'Noor A.', 'noor', 'Study for the unit test.')
  const br = fwd([2, 4], 6)
  ;['Jonas R.', 'Zoe T.', 'Ines F.', 'Tariq A.'].forEach((name) =>
    add('brooks', br[0], 'lunch', name, name.split(' ')[0].toLowerCase(), 'Cell structure review.'),
  )
  add('brooks', br[1], 'lunch', 'Mia C.', 'mia', 'Help with the genetics worksheet.')
  const li = fwd([2, 5], 6)
  add('lindqvist', li[1], 'after', 'Omar H.', 'omar', 'Feedback on my essay draft.')
  const al = fwd([3, 4], 6)
  add('alvarez', al[0], 'lunch', 'Lena V.', 'lena', 'Practice speaking.')
  add('alvarez', al[2], 'lunch', ME, 'maya', 'Practice for the oral exam.')
  byId('alvarez').daysOff = [{ date: al[2], reason: 'Curriculum day' }]
  const ta = fwd([1, 3], 6)
  add('tanaka', ta[1], 'after', 'Sam D.', 'sam', 'Essay outline help.')

  /* Maya's history */
  add('rivera', back([2], 1)[0], 'lunch', ME, 'maya', 'Help with the chapter 3 quiz.')
  add('okafor', back([5], 1)[0], 'lunch', ME, 'maya', 'Lab safety questions.')
  add('lindqvist', back([2, 5], 4)[3], 'after', ME, 'maya', 'Feedback on my essay outline.', 'cancelled')

  const requests: BookingRequest[] = []
  const rq = (
    teacherId: string,
    studentId: string,
    studentName: string,
    date: string,
    time: string,
    reason: string,
    status: BookingRequest['status'],
    note = '',
  ) => requests.push({ id: id('r'), teacherId, studentId, studentName, date, time, reason, status, note })
  rq('rivera', 'aiden', 'Aiden P.', fwd([3], 1)[0], '15:45', 'Wants to go over the unit test he missed before the make-up date.', 'pending')
  rq('rivera', 'sofia', 'Sofia L.', fwd([5], 1)[0], '12:15', 'Stuck on geometry proofs and needs more time than a lunch slot.', 'pending')
  rq('rivera', 'marcus', 'Marcus T.', fwd([1], 1)[0], '15:30', 'Wants to plan a retake of last quiz.', 'pending')
  rq('okafor', 'maya', ME, fwd([5], 1)[0], '15:45', 'Can I get feedback on my lab report draft? None of the lunch spots fit my schedule.', 'pending')
  rq('alvarez', 'maya', ME, back([3], 1)[0], '16:00', 'Extra practice before the vocabulary test.', 'accepted', 'Ms. Alvarez accepted this time.')
  rq('lindqvist', 'maya', ME, back([1], 1)[0], '15:30', 'Talk through my thesis statement.', 'declined', 'Dr. Lindqvist: “I’m out Mondays. Please use Tuesday or Friday.”')

  const invitations: Invitation[] = []
  const inv = (
    teacherId: string,
    studentId: string,
    studentName: string,
    date: string,
    timingId: string,
    message: string,
    status: Invitation['status'] = 'pending',
  ) =>
    invitations.push({
      id: id('i'),
      teacherId,
      studentId,
      studentName,
      date,
      timingId,
      message,
      status,
      createdAt: new Date(now.getTime() - 5 * HOUR).toISOString(),
    })
  inv('okafor', 'maya', ME, ok[3], 'lunch', 'Please bring your lab report draft so we can go through it together.')
  inv('rivera', 'daniel', 'Daniel O.', riv[4], 'lunch', 'Let us check your graphing project before it is due.')
  inv('rivera', 'priya', 'Priya S.', riv[4], 'after', 'I would like to review your unit test together.', 'declined')

  const nowMs = now.getTime()
  const note = (text: string, hoursAgo: number, read: boolean): Note => ({ id: id('n'), text, at: nowMs - hoursAgo * HOUR, read })
  const notes: Record<string, Note[]> = {
    maya: [
      note(`Ms. Alvarez is out on ${formatDateLong(al[2])}. Cancel your booking and pick another time.`, 2, false),
      note('Ms. Alvarez accepted your request for a different time.', 30, true),
    ],
    daniel: [],
    okafor: [
      note(`Maya K. sent a request for ${formatDateShort(fwd([5], 1)[0])} at ${formatTime('15:45')}.`, 3, false),
    ],
    rivera: [
      note(`Marcus T. sent a request for ${formatDateShort(fwd([1], 1)[0])} at ${formatTime('15:30')}.`, 1, false),
      note(`Hana B. booked Lunch on ${formatDateShort(riv[1])}.`, 5, false),
      note(`Sofia L. sent a request for ${formatDateShort(fwd([5], 1)[0])} at ${formatTime('12:15')}.`, 26, true),
    ],
  }

  return {
    version: STORAGE_VERSION,
    teachers,
    bookings,
    requests,
    invitations,
    notes,
    teacherPrefs: Object.fromEntries(teachers.map((t) => [t.id, defaultTeacherPrefs()])),
    studentPrefs: {
      maya: defaultStudentPrefs('maya', 'Maya K.', 'Grade 10'),
      daniel: defaultStudentPrefs('daniel', 'Daniel O.', 'Grade 10'),
    },
    seq,
  }
}

/** Sanity check used when reading saved data, so a stale or hand-edited blob never crashes the app. */
export function isDemoState(x: unknown): x is DemoState {
  if (!x || typeof x !== 'object') return false
  const s = x as Partial<DemoState>
  return (
    s.version === STORAGE_VERSION &&
    Array.isArray(s.teachers) &&
    Array.isArray(s.bookings) &&
    Array.isArray(s.requests) &&
    !!s.notes &&
    Array.isArray(s.notes.maya) &&
    Array.isArray(s.notes.rivera) &&
    !!s.teacherPrefs &&
    !!s.teacherPrefs.rivera &&
    !!s.studentPrefs &&
    !!s.studentPrefs.maya &&
    typeof s.seq === 'number'
  )
}

