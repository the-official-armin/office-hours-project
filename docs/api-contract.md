# API contract: frontend <-> backend

This is what the React app in `frontend-teacher/` calls when `VITE_USE_MOCKS=false`. It covers every function in
`src/api/teacher.ts` and `src/api/student.ts`. Types are in `src/types/index.ts` (copied below). Every row is
**proposed: the backend team confirms or changes it**, and the frontend then follows what is agreed.

> **Paths: `backend/README.md` is the source of truth** (backend PR #13). The frontend follows it: shared resources
> (bookings, requests, notifications) take a `view` parameter (`?view=teacher`, `?view=student`, `?view=open`), and
> teacher-only things sit under `/teacher`. Where this file and the README disagree, the README wins and this file is
> wrong. The headings below use the README's paths. `src/api/realPaths.test.ts` fails if the frontend drifts from them.

> **The server is the only place the rules count.** The frontend checks the booking rules (`src/lib/rules.ts`) only to
> give people a good experience: to hide a button, grey out a day, or show a message before a request is sent. A
> browser can be edited, skipped, or raced by another student. **The server must enforce every rule listed here
> itself, on every request, and answer a violation with the error shape below.** Never trust a date, a capacity, a role or an id
> sent by the client.

The backend is `backend/app/` (FastAPI + SQLAlchemy, SQLite by default, Postgres through `DATABASE_URL`). The old
database mismatch table at the end of this file was written against the earlier stub (`backend/models.py`) and is kept
only as history; see [Backend gaps](#backend-gaps-nice-to-have) for what the frontend still wants from the current one.

## 1. Conventions

| Topic | Rule |
| --- | --- |
| Base URL | `VITE_API_URL` (default `http://localhost:8000`) |
| Format | JSON in, JSON out. `Content-Type: application/json` |
| Auth | `Authorization: Bearer <JWT>` on every request except login. The role is taken from the token, never from the body |
| Ids | JSON **strings** (`"12"`). The database may use integers; serialize them as strings |
| Dates | `YYYY-MM-DD`, **school local time** (one configured time zone) |
| Times | `HH:MM`, 24 hours, school local time |
| Weekday | integer `1` = Monday ... `5` = Friday (`Dow`). Office hours run Monday to Friday only |
| Empty answer | `204 No Content` (the client already handles it) |
| `now` | the server's clock, converted to school time. Never the client's |

### Error shape

Every failed request answers `{ "code": "<RuleCode>", "message": "<text a person can read>" }`. The client shows
`message` as it is and keeps `code` for logic. A FastAPI default `{"detail": ...}` body is **not** understood: add an
exception handler that produces this shape (including for request-validation errors).

| `code` | HTTP | Meaning |
| --- | --- | --- |
| `not_found` | 404 | The thing does not exist, is not yours, or was already answered/cancelled |
| `missing` | 422 | A required date or time was empty |
| `invalid` | 422 | A value is not allowed (bad name, email, timings, seats per office hour out of range...) |
| `reason` | 422 | Reason shorter than 10 or longer than 300 characters (after trimming) |
| `past` | 409 | The date, time or office hour has already passed or started |
| `day_off` | 409 | The teacher is out that day |
| `no_office_hour` | 409 | The teacher has no office hour at that day and time |
| `full` | 409 | Every spot in that office hour is taken (`taken >= max`). Also the answer to a race: two students book the last spot and the second one loses |
| `already_booked` | 409 | The student already has a confirmed booking in that office hour |
| `already_invited` | 409 | That student already has a waiting invitation from this teacher to that office hour (proposed, see [Invitations](#invitations-proposed)) |
| `conflict` | 409 | The student has another booking that overlaps in time, with any teacher |
| `duplicate_day_off` | 409 | That date is already a day off |
| `seat_floor` | 409 | Seats per office hour cannot drop below the number of students booked in the fullest upcoming office hour |
| `invalid_credentials` | 401 | Sign in failed: unknown role, user ID or password. One answer for all three, so it never says which was wrong |
| `unauthorized` | 401 | No bearer token, or it is invalid or expired, or its user no longer exists |

Also: `403` when the role is wrong (a student calling `/teacher/...`). The frontend has no special code for it yet; any other
body is shown as `message`. A `422` with FastAPI's own `detail` is what a malformed request body gets.

## 2. Limits and constants

| Constant | Value | Where it is used |
| --- | --- | --- |
| Timings per teacher | 1 to 4 (`MAX_TIMINGS`) | saving office hours |
| Seats per office hour | 1 to 30, default 4 (`MIN_SEATS`, `MAX_SEATS`, `DEFAULT_SEATS`) | saving office hours |
| Booking reason | 10 to 300 characters after trimming (`REASON_MIN`, `REASON_MAX`) | booking a spot |
| Request reason | at least 10 characters after trimming | sending a request |
| Invitation message | 10 to 300 characters after trimming (`INVITE_MESSAGE_MIN`, `INVITE_MESSAGE_MAX`) | a teacher inviting a student |
| Reminder time | `"30 minutes"`, `"1 hour"`, `"1 day"` = 30, 60, 1440 minutes before (`LEAD_MINUTES`) | reminders |

## 3. Types (from `src/types/index.ts`)

```ts
type Role = 'student' | 'teacher'
type Dow = 1 | 2 | 3 | 4 | 5

interface Timing {
  id: string; name: string; start: string; end: string; days: Dow[]
  gone?: boolean            // removed by the teacher; kept with days: [] so old bookings still resolve
}
interface DayOff { date: string; reason: string }
interface Teacher {
  id: string; name: string; subject: string; group: string
  max: number               // seats per office hour, 1-30
  timings: Timing[]; daysOff: DayOff[]
}
interface Booking {
  id: string; teacherId: string; date: string; timingId: string
  studentId: string; studentName: string; reason: string; status: 'confirmed' | 'cancelled'
  createdAt?: string        // ISO 8601. Optional: the backend does not send it yet. Students are listed in booking order: createdAt, else id
}
interface BookingRequest {
  id: string; teacherId: string; studentId: string; studentName: string
  date: string; time: string; reason: string
  status: 'pending' | 'accepted' | 'declined'; note: string
}
/** "Invite a student" (proposed, not in the backend yet). A teacher asks one student to come to one office hour. It holds no spot. */
interface Invitation {
  id: string; teacherId: string; studentId: string; studentName: string
  date: string; timingId: string
  message: string           // why the teacher wants to see the student; becomes the booking's reason when accepted
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn'
  bookingId?: string        // the booking made when the student accepted
  createdAt?: string        // ISO 8601
}
interface InviteInput { studentId: string; date: string; timingId: string; message: string }
interface StudentSummary { id: string; name: string; grade: string }
type ReminderLead = '30 minutes' | '1 hour' | '1 day'
interface TeacherPrefs { email: string; remind: boolean; booking: boolean; cancel: boolean; request: boolean; morning: boolean; lead: ReminderLead }
interface StudentPrefs { id: string; name: string; grade: string; email: string; remind: boolean; booked: boolean; answer: boolean; out: boolean; lead: ReminderLead }
interface TeacherSettings extends TeacherPrefs { name: string; subject: string }
type StudentSettings = StudentPrefs
interface Note { id: string; text: string; at: number /* epoch ms */; read: boolean; key?: string }
interface TimingDraft { id: string; name: string; start: string; end: string; days: Dow[] }
interface HoursInput { timings: TimingDraft[]; max: number }
/** The signed-in person, as GET /auth/me answers it. */
interface AuthUser { id: string; name: string; role: Role }
/** What the student calendar fetches for a date range: this student's own bookings and requests, all teachers. */
interface CalendarData { bookings: Booking[]; requests: BookingRequest[] }
```

## 4. Authentication (`src/auth/`)

Matches `backend/README.md` and `backend/app/routers/auth.py` (backend PR #15). People sign in with a **role**, a **user ID**
(the same id the rest of the API uses: `maya`, `rivera`) and a **password**.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| POST | `/auth/login` | `{ "role": "student" \| "teacher", "userId": string, "password": string }` | `200` `{ "accessToken": string, "tokenType": "bearer", "expiresIn": number (seconds), "user": { "id", "role", "name" } }` | `401 invalid_credentials` (wrong password, unknown ID, or the ID is from the other role: one answer for all three); `422` for a malformed body |
| GET | `/auth/me` | header `Authorization: Bearer <accessToken>` | `200` `{ "id", "role", "name" }` | `401 unauthorized` |

**What the frontend does with it**

- `/login` asks "I'm a student / I'm a teacher". `/student/login` and `/teacher/login` share one form (User ID, Password, "Keep me signed in").
  The page picks the `role` it sends. There is no sign-up page: the school creates accounts.
- After `POST /auth/login` the token is kept in `sessionStorage` (gone when the tab closes), or in `localStorage` when "Keep me signed in"
  is ticked. On start the app calls `GET /auth/me` with the saved token and shows a spinner meanwhile, so the login page never flashes.
  A token past its `expiresIn` is never sent.
- Every other request carries `Authorization: Bearer <token>` (`src/api/client.ts`).
- **A `401` on any request means the session ended.** The frontend forgets the token and goes to that role's sign-in with
  `?next=<the page>&reason=expired` and the note "Your session ended. Sign in again." After signing in it returns to `next`, but only
  when it is an app path (`/...`, not `//`, not a full URL) that belongs to the signed-in role. Otherwise it opens that role's home.
- A signed-in person who opens a page of the other role goes to their own home with the note "That page is for teachers" (or students).
- **Log out is client-side** (the backend has no logout endpoint): the token is forgotten and the person sees "Signed out".
- A `403` is not treated as "session ended": the token is fine, the role is wrong.

**What every other endpoint must do** (the next backend step; today the backend still answers as the demo user when no token is sent):
`401 unauthorized` when the bearer token is missing, invalid or expired; `403` when the token's role is not allowed (a student on
`/teacher/...`); and the identity (`teacher.id`, `student.id`) always comes from the token's `sub`, never from the request.

**Mock mode** (`VITE_USE_MOCKS=true`) behaves the same way: accounts `maya`, `daniel` (students) and `rivera`, `okafor` (teachers), password
`demo-password` (the backend's demo seed password), a 400 ms delay, `401 invalid_credentials` for anything wrong, and tokens that last 60
minutes. The sign-in page shows a "Demo accounts" box (click to fill) only in mock mode. Each account has its own notifications and
settings, so two students can be signed in at once in two tabs.

## 5. Teacher endpoints (`src/api/teacher.ts`)

All require role `teacher`. "Me" is the teacher profile of the token's user. A teacher can only read and change their own data.

### `getTeacher`: `GET /teacher/profile`
- Response `200`: `Teacher` (own record, `timings` **including** removed ones with `gone: true`, `daysOff` sorted by date).
```json
{ "id": "3", "name": "Ms. Rivera", "subject": "Mathematics", "group": "Math", "max": 4,
  "timings": [
    { "id": "t1", "name": "Lunch", "start": "12:10", "end": "12:40", "days": [2, 4] },
    { "id": "t9", "name": "Old", "start": "07:30", "end": "08:00", "days": [], "gone": true } ],
  "daysOff": [ { "date": "2026-10-27", "reason": "Field trip" } ] }
```

### `getSettings`: `GET /teacher/settings`
- Response `200`: `TeacherSettings`.
```json
{ "name": "Ms. Rivera", "subject": "Mathematics", "email": "", "remind": true, "booking": true,
  "cancel": true, "request": true, "morning": false, "lead": "1 hour" }
```

### `saveSettings`: `PUT /teacher/settings`
- Request: `TeacherSettings` (all fields). Response `200`: the saved `TeacherSettings`.
- Errors: `invalid` if the trimmed name is empty, the email is not empty and not a valid address, or `lead` is not one of the three values.
- Side effect: `name` and `subject` change the teacher everywhere students see them.
- The frontend also calls this each time a switch or the reminder time changes, with the full object.

### `getBookings`: `GET /bookings?view=teacher`
- Response `200`: `Booking[]`, every status, this teacher only. Include `studentName` and `reason`.
- The server may limit to bookings from 90 days ago onward.

### `getRequests`: `GET /requests?view=teacher`
- Response `200`: `BookingRequest[]`, every status, this teacher only.

### `saveHours`: `PUT /teacher/schedule`
- Request: `HoursInput`
```json
{ "max": 4, "timings": [
  { "id": "t1", "name": "Lunch", "start": "12:10", "end": "12:40", "days": [2, 4] },
  { "id": "tm8f2k0", "name": "Before school", "start": "07:45", "end": "08:15", "days": [1, 3] } ] }
```
- Response `200`: `{ "orphaned": number }`: how many **upcoming confirmed** bookings no longer match an office hour
  (their timing was removed, or no longer runs that weekday) and are not on a day off.
- **Never delete bookings.** A timing missing from the list is soft-deleted: `gone: true`, `days: []`, kept in the
  database so old bookings still resolve. Timings in the list that the server does not know are created.
- Server must enforce, in this order (`checkHours`, `validateHours`):
  1. at most 4 timings, at least 1 -> `invalid`
  2. every name non-empty after trimming; names unique ignoring case -> `invalid`
  3. start and end set, `end` after `start` -> `invalid`
  4. every timing has at least one day (1 to 5) -> `invalid`
  5. no two timings overlap in time on a shared weekday (touching ends are fine) -> `invalid`
  6. `max` is a whole number from 1 to 30 -> `invalid`
  7. `max` is not below the **largest number of confirmed bookings in any one upcoming office hour** -> `seat_floor`
     (message: "3 is the lowest right now. One upcoming office hour already has 3 students booked.")
- Side effects: tell each student with an upcoming booking that was moved, no longer held or removed (see section 7).
- **Open point:** new timings arrive with client-made ids (`tm...`). Either the server accepts a client-supplied id for a
  new timing, or the response also returns the saved timings so the frontend can swap its ids. See the mismatches table.

### `addDayOff`: `POST /teacher/days-off`
- Request: `{ "date": "2026-10-27", "reason": "Field trip" }`.
- Response `200`: `{ "dayOff": { "date", "reason" }, "affected": number }`. `reason` is trimmed; an empty one is stored as `"Day off"`.
- Server must enforce (`checkDayOff`): date present -> `missing`; not before today -> `past`; not already a day off -> `duplicate_day_off`.
- A date with bookings is **allowed**. Bookings are kept. `affected` = confirmed bookings that day whose office hour has not started.
- Side effect: tell each affected student (section 7).

### `removeDayOff`: `DELETE /teacher/days-off/{date}`
- Response `204`. Error: `not_found` if that date is not a day off of this teacher.
- Side effect: tell each student with an upcoming booking that day that the booking is on again.

### `answerRequest`: `POST /requests/{id}/answer`
- Request: `{ "answer": "accepted" }` or `{ "answer": "declined" }`. Response `200`: the updated `BookingRequest` with `status` `accepted` or `declined` and `note` `"<teacher name> accepted this time."` or `"... declined this time."`.
- Error: `not_found` if the request is not this teacher's or is no longer `pending`.
- Accepting must also enforce (`checkAccept`): the requested time has not passed -> `past`; the teacher is not out that day -> `day_off`. Declining has no extra rules.
- Accepting **does not create a booking**. It only records the answer.
- Side effect: tell the student (section 7).

### Invitations (proposed)

A teacher asks one student to come to one of their office hours. **None of this is in the backend yet**; it works in mock mode and
the paths below follow the backend's naming. An invitation holds no spot. The student accepts (which books the spot) or declines.
The student side is in section 6.

### `getStudents`: `GET /teacher/students` (proposed)
- Response `200`: `StudentSummary[]` (`id`, `name`, `grade`), every student at the school, sorted by name. Teacher only. Nothing else
  about a student (no email) is sent. Used to fill the "Invite a student" form; a search (`?q=`) can be added when the list gets long.

### `getInvitations`: `GET /invitations?view=teacher` (proposed)
- Response `200`: `Invitation[]`: this teacher's, every status (history included).

### `inviteStudent`: `POST /invitations` (proposed)
- Request: `{ "studentId": "7", "date": "2026-10-22", "timingId": "t1", "message": "Let us go over your test corrections." }`
- Response `201` (or `200`): the new `Invitation` (`status: "pending"`; `teacherId` comes from the token).
- Server must enforce, **in this order** (`checkInvite`):
  1. the teacher exists -> `not_found`; `studentId` present -> `missing`; `date` and `timingId` present -> `missing`
  2. `message` is 10 to 300 characters after trimming -> `reason`
  3. the teacher has that timing and it runs that weekday -> `no_office_hour`
  4. the teacher is not out that day -> `day_off`
  5. the office hour has not started yet -> `past`
  6. this student has no confirmed booking in that office hour -> `already_booked`
  7. the office hour still has room (confirmed bookings `< max`) -> `full`
  8. this student has no `pending` invitation from this teacher to the same date and timing -> `already_invited`
  9. the student exists -> `not_found`
- It does **not** look at the student's other bookings: a teacher must never learn another teacher's bookings. A time clash is
  checked when the student accepts.
- It holds no spot, so it does not count towards `max`.
- Side effect: tell the student (section 7).

### `withdrawInvitation`: `DELETE /invitations/{id}` (proposed)
- Response `204`. Sets `status` to `withdrawn` (the record is kept, so both sides see their history).
- Error: `not_found` if it is not this teacher's or is no longer `pending`.
- Side effect: tell the student.

### `getNotes`: `GET /notifications?view=teacher`
- Response `200`: `Note[]`, newest first, this user's only.

### `markNotesRead`: `POST /notifications/read-all?view=teacher`
- Response `204`. Marks all of this user's notifications read.

## 6. Student endpoints (`src/api/student.ts`)

All require role `student`. "Me" is the token's user.

### `getTeachers`: `GET /teachers`
- Response `200`: `Teacher[]` for every teacher, same shape as `GET /teacher/profile` (including `gone` timings and `daysOff`).

### `getSpotBookings`: `GET /bookings?view=open`
- Response `200`: `Booking[]`: **every confirmed booking of every teacher**, used only to count taken spots.
  For bookings that are not the caller's, `studentName` and `reason` must be `""`. A student may learn that a spot is
  taken, never by whom or why. `studentId` of other students may be replaced by a stable anonymous token (the frontend
  only compares it with the caller's own id). The caller's own bookings are complete.
- The server may limit to dates from today to 4 months ahead.

### `getBookings`: `GET /bookings?view=student`
- Response `200`: `Booking[]`: this student's bookings, every status (history included).

### `getRequests`: `GET /requests?view=student`
- Response `200`: `BookingRequest[]`: this student's requests, every status.

### `getCalendar`: no endpoint, built from two lists
- The backend has **no date-range query**. The My calendar page shows a week, month or quarter, so the frontend calls
  `GET /bookings?view=student` and `GET /requests?view=student` together and keeps the items whose `date` is inside the
  visible range, both ends inclusive (`calendarInRange` in `src/lib/studentCalendar.ts`, tested in `src/api/realPaths.test.ts`).
- It asks again whenever the visible range changes, and keeps showing the old range until the new data arrives.
- A date-range query would let the server do this cut; it is listed under [Backend gaps](#backend-gaps-nice-to-have).
- Disruptions (day off, moved office hour) are not sent: the frontend works them out from `GET /teachers`.

### `bookSpot`: `POST /bookings`
- Students book **a spot in an office hour, not a numbered seat**. The server assigns nothing visible.
- Request: `{ "teacherId": "3", "date": "2026-10-22", "timingId": "t1", "reason": "Help with the quiz." }`
- Response `201` (or `200`): the new `Booking` (`status: "confirmed"`, `studentName` from the account).
- Server must enforce, **in this order** (`checkBookingReason`, `checkBooking`):
  1. `reason` is 10 to 300 characters after trimming -> `reason`
  2. the teacher has that timing and it runs that weekday -> `no_office_hour`
  3. the teacher is not out that day -> `day_off`
  4. the office hour has not started yet (start time after `now`), which also rejects past dates -> `past`
  5. the office hour still has room: confirmed bookings in it `< max` -> `full` ("That office hour is full. Pick another one.")
  6. this student has no other confirmed booking in that office hour -> `already_booked`
  7. this student has no other confirmed booking that **overlaps in time** that day, with any teacher (touching ends are fine) -> `conflict`
- **Capacity must be checked inside a database transaction**, not by a read followed by a write. Otherwise two students
  can both see "1 spot left" and both book it. Either lock the rows that decide it, for example
  `SELECT ... FROM appointments WHERE teacher_id = ? AND appointment_date = ? AND timing_id = ? AND status = 'CONFIRMED' FOR UPDATE`
  (or lock the `teacher_timings` row), then count and insert in the same transaction; or insert and then count, rolling back
  and answering `full` if the count went over `max`.
- Rule 5 must also be a database constraint: `UNIQUE (student_id, appointment_date, timing_id) WHERE status = 'CONFIRMED'`
  (partial unique index). A violation answers `already_booked`.
- The frontend handles `409 full` on purpose: it reloads that day, shows "That office hour just filled up." on
  the card, and keeps what the student typed.
- Side effect: tell the teacher (section 7).

### `cancelBooking`: `DELETE /bookings/{id}`
- Response `204`. Sets the booking to `cancelled`; the spot is free again.
- Errors: `not_found` if it is not this student's or is already cancelled; `past` if the office hour has already started.
- Side effect: tell the teacher.

### `sendRequest`: `POST /requests`
- Request: `{ "teacherId": "3", "date": "2026-10-23", "time": "15:45", "reason": "Need more time for proofs." }`
- Response `201` (or `200`): the new `BookingRequest` (`status: "pending"`, `note: ""`).
- Server must enforce (`checkRequest`), in order: teacher exists -> `not_found`; date present -> `missing`; time present -> `missing`;
  date and time are after `now` -> `past`; the teacher is not out that day -> `day_off`; reason at least 10 characters after trimming -> `reason`.
- Side effect: tell the teacher.

### `cancelRequest`: `DELETE /requests/{id}`
- Response `204`. The request is removed. Error: `not_found` if it is not this student's or is no longer `pending`.
- Side effect: tell the teacher.

### `getInvitations`: `GET /invitations?view=student` (proposed)
- Response `200`: `Invitation[]`: the invitations teachers sent to this student, every status. See [Invitations](#invitations-proposed) in section 5.
- The frontend shows a `pending` invitation whose office hour has already started as "Expired" (it works that out itself, so the server
  needs no `expired` status).

### `answerInvitation`: `POST /invitations/{id}/answer` (proposed)
- Request: `{ "answer": "accepted" }` or `{ "answer": "declined" }`. Response `200`: the updated `Invitation` (`status`, and `bookingId` when accepted).
- Error: `not_found` if it is not this student's or is no longer `pending`.
- **Accepting books the spot** with exactly the rules and the transaction of `bookSpot` (steps 2 to 7: `no_office_hour`, `day_off`,
  `past`, `full`, `already_booked`, `conflict`), using the invitation's `message` as the booking's `reason`. When a rule refuses it,
  nothing changes and the invitation stays `pending`, so the student can still decline. The frontend turns "Accept" off and shows the
  reason when its own copy of the rules already refuses it (`checkAcceptInvitation`).
- Declining has no extra rules and books nothing.
- Side effect: tell the teacher (section 7).

### `getSettings`: `GET /student/settings`  /  `saveSettings`: `PUT /student/settings`
- Type `StudentSettings` (`id` is read-only: ignore it on save).
```json
{ "id": "7", "name": "Maya K.", "grade": "Grade 10", "email": "", "remind": true, "booked": true,
  "answer": true, "out": true, "lead": "1 hour" }
```
- Errors on save: `invalid` if the trimmed name is empty, the email is not empty and not a valid address, or `lead` is not one of the three values.

### `getNotes`: `GET /notifications?view=student`  /  `markNotesRead`: `POST /notifications/read-all?view=student`
- Same as the teacher versions, for this student.

## 7. What the server must create when things happen

The frontend only lists these. The server creates them and (later) sends the matching email. A person who switched that kind
off in Settings gets **nothing** for it (no notification, no email). `Note.key` is a de-duplication key for generated
reminders: never create two notifications with the same key for one person.

| Event | Goes to | Text (suggested) | Switched off by |
| --- | --- | --- | --- |
| Student books a spot | teacher | "{student} booked {timing} on {Thu, Oct 22}." | teacher `booking` |
| Student cancels a booking | teacher | "{student} cancelled their booking in {timing} on {date}. A spot is open again." | teacher `cancel` |
| Student sends a request | teacher | "{student} sent a request for {date} at {time}." | teacher `request` |
| Student cancels a request | teacher | "{student} cancelled the request for {date}." | teacher `request` |
| Teacher accepts / declines | the student | "{teacher} accepted|declined your request for {date} at {time}." | student `answer` |
| Teacher invites a student (proposed) | the student | "{teacher} invited you to {timing} on {date}. Accept to book your spot." | none: an invitation needs an answer, so it is always sent |
| Student accepts an invitation (proposed) | teacher | "{student} accepted your invitation and booked {timing} on {date}." | teacher `booking` |
| Student declines an invitation (proposed) | teacher | "{student} declined your invitation to {timing} on {date}." | none |
| Teacher withdraws an invitation (proposed) | the student | "{teacher} withdrew the invitation for {date}." | none |
| Teacher adds a day off | each student with an upcoming booking that day | "{teacher} is out on {Thursday, October 22}. Cancel your booking and pick another time." | student `out` |
| Teacher removes a day off | same students | "{teacher} is back on {Thursday, October 22}. Your booking is on again." | student `out` |
| Teacher saves office hours: time or name changed | students booked in that timing | "{teacher} moved {timing} to {12:20 - 12:50 PM}. Your booking on {date} still stands." | student `out` |
| ... that weekday no longer runs | students booked on those days | "{teacher} no longer holds {timing} on {date}. Cancel your booking and pick another time." | student `out` |
| ... timing removed | students booked in it | "{teacher} stopped holding {timing}. Your booking on {date} needs a new time." | student `out` |
| Reminder before an office hour | teacher (if it has bookings) | "{timing} starts at {time} with {n} students booked." | teacher `remind` |
| Reminder before a booked office hour | the student (if not disrupted) | "Reminder: {teacher}'s {timing} starts at {time}. You are booked." | student `remind` |
| Morning summary on days with office hours | teacher | "Today: {n} office hours still to come, {m} students booked." | teacher `morning` |

Reminders are sent `lead` minutes before the start. Only upcoming, confirmed, undisrupted bookings get a reminder.
The student switch `booked` ("my booking is confirmed") has no notification yet; send a confirmation email when it is on.

## 8. Rules the server must enforce

Each rule lives in `src/lib/rules.ts` (with tests). The server must apply the same logic.

| Rule | `rules.ts` | Endpoints | Error |
| --- | --- | --- | --- |
| No past date, and no office hour that has already started | `hasStarted`, `checkBooking`, `checkRequest`, `checkAccept`, `checkDayOff` | `bookSpot`, `sendRequest`, `answerRequest`, `addDayOff`, `cancelBooking` | `past` |
| No booking or request on a teacher's day off | `isOff` | `bookSpot`, `sendRequest`, `answerRequest(accept)` | `day_off` |
| An office hour takes at most `max` students (checked in a transaction) | `checkBooking` | `bookSpot` | `full` |
| One booking per student per office hour | `checkBooking` | `bookSpot` | `already_booked` |
| No overlapping bookings for a student, with any teacher | `conflictingBooking` | `bookSpot` | `conflict` |
| Reason 10 to 300 characters | `checkBookingReason`, `checkRequest` | `bookSpot`, `sendRequest` | `reason` |
| A teacher can invite a student only into an office hour that exists, is on a working day, has not started, has room and does not already hold that student; one waiting invitation per student and office hour (proposed) | `checkInvite` | `inviteStudent` | `missing`, `reason`, `no_office_hour`, `day_off`, `past`, `already_booked`, `full`, `already_invited` |
| Accepting an invitation books a spot with the booking rules; the invitation stays open when a rule refuses it (proposed) | `checkAcceptInvitation` (uses `checkBooking`) | `answerInvitation(accept)` | `no_office_hour`, `day_off`, `past`, `full`, `already_booked`, `conflict`, `not_found` |
| Timing validation (count, names, times, days, overlap) | `validateHours`, `checkHours` | `saveHours` | `invalid` |
| Seats per office hour 1 to 30, never below the most students booked in one upcoming office hour | `minSeats`, `fullestOfficeHour`, `checkHours` | `saveHours` | `invalid`, `seat_floor` |
| A day off never deletes bookings; it only counts them | `affectedOn` | `addDayOff` | none |
| A schedule change never deletes bookings; removed timings are soft-deleted | `applyTimings`, `orphanedBookings`, `hoursNotices` | `saveHours` | none |
| A booking is "disrupted" when its day is a day off, or its timing is gone or no longer runs that weekday | `disruption` | read side (the frontend computes it) | none |

## Mismatches with `backend/models.py`

> **Historical.** Written against the earlier stub backend, before PR #13 replaced it with `backend/app/`. Read it only for the
> reasoning. The current gaps are in the next section.

Read from `backend/models.py` and the one Alembic migration `e52f68b2252b` (tables: `users`, `clubs`, `user_clubs`,
`teacher_profiles`, `teacher_weekly_templates`, `teacher_schedule_overrides`, `appointments`). The backend has no API
code yet. `backend/` was not changed. Each row says what the frontend needs and what to do.

| Frontend field | Backend column | Proposed fix |
| --- | --- | --- |
| `Teacher.id` (string) | `teacher_profiles.id` (Integer). Appointments point at `teacher_profiles.id`, not `users.id` | Use `teacher_profiles.id`, serialized as a string. Same for every id in this contract |
| `Teacher.name`, `TeacherSettings.name`, `StudentPrefs.name` | `users.full_name` | OK. `PUT /.../settings` updates `users.full_name` |
| `Teacher.subject`, `TeacherSettings.subject` | none | Add `teacher_profiles.subject` (String, not null, default `''`) |
| `Teacher.group` (Math, Science...) | none | Add `teacher_profiles.subject_group` (String), or derive it from `subject` on the server |
| `StudentPrefs.grade` | none (no student profile table) | Add `student_profiles(user_id unique, grade)` or `users.grade` |
| `Teacher.max` (seats, 1-30, default 4) | `teacher_profiles.default_max_students` (Integer, default **10**, no limits) | Keep the column (API field `max`), change the default to 4, add `CHECK (default_max_students BETWEEN 1 AND 30)` |
| `Timing` (`id`, `name`, `start`, `end`, `days[]`) | `teacher_weekly_templates`: one row **per weekday** (`day_of_week`, `start_time`, `end_time`, `week_type`). No name, no grouping of days into one timing | Add `teacher_timings(id, teacher_id, name, start_time, end_time, removed_at)` and `teacher_timing_days(timing_id, day_of_week)`; replace `teacher_weekly_templates` or migrate it into them |
| `Timing.gone` (soft delete) | none | `teacher_timings.removed_at` (null = active). Never hard-delete a timing that appointments reference. API: `gone = removed_at is not null`, `days = []` |
| `Timing.days: Dow[]` (1 = Mon ... 5 = Fri) | `day_of_week` Integer (convention not defined) | Define 1 to 5 = Monday to Friday (Python `isoweekday()`) and add `CHECK (day_of_week BETWEEN 1 AND 5)` |
| none (frontend has no A/B weeks) | `teacher_weekly_templates.week_type` enum `ALL`/`BLUE_ONLY`/`ORANGE_ONLY` | **Decision needed.** The frontend shows every week the same. Either drop the column, or the frontend adds a blue/orange week setting. Until decided, the API returns only `all` |
| `DayOff.date` | `teacher_schedule_overrides.override_date` (Date) | OK. A day off is an override with `is_cancelled = true`. Add `UNIQUE (teacher_id, override_date)` |
| `DayOff.reason` | none | Add `teacher_schedule_overrides.reason` (String, not null, default `'Day off'`) |
| none (moved office hours are not modeled) | `teacher_schedule_overrides.is_cancelled` (default true), `new_start_time` | Frontend only knows days off. The API returns only rows with `is_cancelled = true` as `daysOff`. A row with a `new_start_time` is not supported yet: reject it or ignore it |
| `Booking.id` (string) | `appointments.id` (Integer) | Serialize as a string |
| `Booking.teacherId` | `appointments.teacher_id` (-> `teacher_profiles.id`) | OK (name differs only in casing) |
| `Booking.studentId` | `appointments.student_id` (-> `users.id`) | OK |
| `Booking.studentName` | `users.full_name` of `student_id` | Join. Blank it for other students on `GET /bookings?view=open` |
| `Booking.date` | `appointments.appointment_date` | Rename in the API |
| `Booking.timingId` | none (only `start_time` / `end_time`) | Add `appointments.timing_id` (FK -> `teacher_timings.id`, not null). Needed to count students per office hour and to flag "moved" bookings. Keep `start_time`/`end_time` as a snapshot; changing a timing must not rewrite them |
| none (the frontend no longer has a seat number) | `appointments.seat_number` (if the column exists or is added) | **Not needed.** Drop it, or keep it nullable and server-assigned; the API never sends or accepts it. Capacity is a count: `COUNT(*) WHERE status = 'CONFIRMED'` per teacher, date and timing against `Teacher.max`. Enforce it in a transaction (see `bookSpot`) and add `UNIQUE (student_id, appointment_date, timing_id) WHERE status = 'CONFIRMED'` (partial unique index) |
| `Booking.createdAt` | `appointments.created_at` (if present) | Add `appointments.created_at` (timestamptz, default now). The frontend lists students in booking order |
| `Booking.reason` | `appointments.summary_of_reasons` (Text) | Rename in the API; validate 10 to 300 characters in the server |
| `Booking.status` (`'confirmed' \| 'cancelled'`) | `appointments.status` enum stored as names `CONFIRMED`/`CANCELLED` | OK. Serialize the enum **value** (lowercase), not the name |
| `BookingRequest` (all fields) | **no table** | Add `booking_requests(id, teacher_id, student_id, requested_date, requested_time, reason, status enum pending/accepted/declined, note, created_at)` |
| `Note` (notifications) | **no table** | Add `notifications(id, user_id, text, created_at, read_at, dedupe_key)` with `UNIQUE (user_id, dedupe_key)`. API `at` = `created_at` as epoch ms, `read` = `read_at is not null` |
| `TeacherPrefs` / `StudentPrefs` (email, switches, `lead`) | **no table**. `users.email` is the login email, not the reminder email | Add `notification_preferences(user_id unique, reminder_email, remind, booking, cancel, request, morning, booked, answer, out, lead_minutes)`. Store `lead` as 30, 60 or 1440 |
| Role `student` or `teacher` | `users.role` enum `STUDENT`/`TEACHER`/`ADMIN` | OK. Admin has no frontend screens yet |
| none (frontend has no clubs) | `clubs`, `user_clubs` | **Decision needed.** If a club meeting should block a student from booking at that time, it becomes a rule (and a UI message). Otherwise remove the tables |
| Times as `HH:MM`, dates as `YYYY-MM-DD` in school time | `Time`, `Date` (naive); `created_at` = `DateTime` with `datetime.utcnow` (naive UTC) | Configure one school time zone for all "now" checks. Store `created_at` as timezone-aware UTC |
| `Timing.id` for a new timing is made by the browser (`tm...`) | server-made integer id | Decide: the server accepts a client-supplied id for new timings (then ids are strings, ideally UUIDs), or `PUT /teacher/office-hours` also returns the saved `Timing[]` so the frontend can replace its ids. Otherwise a second save would create duplicates |
| none | `docker-compose.yml` and `alembic.ini` contain the development database user and password | Move them to environment variables / `.env` (gitignored) before anything is deployed. Not copied here on purpose |

## Backend gaps (nice to have)

The frontend works without these today. Each one would remove a workaround.

| Wanted from the backend | Why | What the frontend does until then |
| --- | --- | --- |
| ~~`createdAt` (ISO 8601) on every `Booking`~~ **Done** on `origin/main` (`0391a7f`, `null` allowed) | The teacher lists students in the order they booked | `createdAt` stays optional in `Booking`. When it is missing or `null`, bookings are ordered by `id` (numbers compare as numbers), which is the order the backend creates them in |
| **Invitations** ("a teacher asks a student to come to an office hour"): the five endpoints in sections 5 and 6 (`GET /teacher/students`, `GET /invitations?view=`, `POST /invitations`, `DELETE /invitations/{id}`, `POST /invitations/{id}/answer`), an `invitations` table (`id`, `teacher_id`, `student_id`, `appointment_date`, `timing_id`, `message`, `status`, `booking_id` nullable, `created_at`) and the four notifications in section 7 | The teacher wants to call a student in, for example after a missed test. It works in mock mode only today | In real mode the two invitation lists answer "no invitations" while the backend says `404` (`emptyIfMissing`), so every page still loads. "Invite a student" shows "Request failed (404)." and the student list in that form stays empty |
| A date-range query on the student lists, for example `GET /bookings?view=student&from=&to=` and `GET /requests?view=student&from=&to=` | The My calendar page needs only a week, month or quarter | It fetches the whole `view=student` lists and cuts them to the range in the browser (`calendarInRange`). Fine for one school year, wasteful beyond that |

### Authentication gaps

What the frontend would like added to the auth in `backend/app/routers/auth.py`. None of it blocks sign-in today.

| Wanted from the backend | Why | What the frontend does until then |
| --- | --- | --- |
| **Endpoints check the token** (`current_teacher` / `current_student` read `Authorization: Bearer`, `401` without or with a bad one, `403` for the wrong role), then drop `ME_TEACHER_ID` / `ME_STUDENT_ID` | Today every endpoint answers as `rivera` / `maya` whoever signed in, so signing in only changes the name on screen | It already sends the token on every request and ends the session on a `401` |
| A **refresh token** (rotated, stored hashed, 7 to 30 days, revoked on logout) in an `httpOnly` cookie, plus `POST /auth/refresh` -> `{ accessToken, expiresIn }` | The access token lasts 60 minutes (`JWT_EXPIRE_MINUTES`). Without a refresh, people are signed out hourly, and the frontend must keep the access token in `sessionStorage` / `localStorage`, where a script injected into the page could read it | The token is kept in `sessionStorage` (or `localStorage` with "Keep me signed in"). After a `401` the person signs in again |
| `POST /auth/logout` -> `204` (revokes the refresh token) | A real log out | Log out forgets the token in the browser only; the token stays valid until it expires |
| **Rate limit** on `POST /auth/login`, per account and per IP, answering `429` | Stops password guessing | It shows "Too many tries. Wait a few minutes and try again." for a `429`, but nothing sends one yet |
| A distinct answer for the right ID on the wrong side, for example `403 WRONG_ROLE` ("This is a student account. Use student sign in.") | Friendlier than a blind "incorrect" | It shows the same "User ID or password is incorrect." for every login failure. Never saying which part was wrong is also the safe default |
| **CORS limited to the frontend's origin** (not `*`). With a refresh cookie it also needs `allow_credentials=True` with that exact origin | `allow_origins=["*"]` with credentials is rejected by browsers, and `*` lets any site call the API from a signed-in browser | The frontend sends no cookies today, so `*` works for now |
| **`JWT_SECRET` set to a long random value** in every deployed environment (the code has a development default) | A known secret lets anyone mint tokens for any user | Not applicable (backend setting) |
| Real passwords, not `demo-password`; **no public sign-up** (accounts created by the school) | The demo seed gives every account the same password | There is no sign-up page |
| `GET /auth/me` could also return the fields the sidebar shows (`subject` for a teacher, `grade` for a student) | The profile is read again from `/teacher/settings` and `/student/settings` after sign-in | It shows what the settings endpoints return |

### User fields: frontend vs the backend's tables

| Frontend field | Backend column | Note |
| --- | --- | --- |
| `AuthUser.id` ("maya", "rivera") | `students.id` / `teachers.id` (String primary key) | Used as the sign-in **user ID**. There is no separate login name |
| `AuthUser.name` | `students.name` / `teachers.name` | Returned by `/auth/login` and `/auth/me` |
| `AuthUser.role` | none. The role is which table the ID was found in (`role` in the login body picks the table) | So the same ID could exist as a student and a teacher; IDs must stay unique across both tables |
| Password | `students.password_hash` / `teachers.password_hash` (scrypt, `0002_add_authentication`) | Never sent back. Not editable in the app yet ("Change password" shows a note) |
| `StudentSettings.email` / `TeacherSettings.email` | `students.email` / `teachers.email` (default `""`) | Only the address for reminder emails. It is **not** a login name, which is why sign-in uses the user ID and not an email |
| `grade` (`StudentPrefs`), `subject` (`TeacherSettings`) | `students.grade`, `teachers.subject` | Shown in the sidebar from the settings endpoints, not from `/auth/me` |

## Not in this contract
- Student booking is the Student screens in this same app; there is no separate student app.
- Alma integration is a stretch goal and is not part of this contract.
- Admin screens do not exist yet.
