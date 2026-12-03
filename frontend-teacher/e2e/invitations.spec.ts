// A teacher invites a student to an office hour; the student accepts (which books the spot) or declines. Two real people in one
// browser: each tab keeps its own sign-in (sessionStorage) while the example data is shared (localStorage).
import { expect, test, type Browser, type Page } from '@playwright/test'
import { signIn } from './helpers'

const MESSAGE = 'Let us go over your test corrections.'

async function twoPeople(browser: Browser, teacher = 'rivera', student = 'maya', size = { width: 1280, height: 800 }) {
  const context = await browser.newContext({ viewport: size })
  const t = await context.newPage()
  const s = await context.newPage()
  await signIn(t, 'teacher', teacher)
  await signIn(s, 'student', student)
  return { context, t, s }
}

/** Opens "Invite a student" from the Dashboard, picks a student and the last office hour offered, and writes the message. */
async function fillInvite(t: Page, studentLabel: string, message = MESSAGE) {
  await t.getByRole('button', { name: 'Invite a student' }).click()
  const dialog = t.getByRole('dialog', { name: 'Invite a student' })
  await expect(dialog).toBeVisible()
  await dialog.locator('select').first().selectOption({ label: studentLabel })
  const slot = dialog.locator('select').nth(1)
  const options = await slot.locator('option').count()
  await slot.selectOption({ index: options - 1 })
  await dialog.getByRole('textbox').fill(message)
  return dialog
}

test('a teacher invites a student, the student accepts, and the spot is booked on both sides', async ({ browser }) => {
  const { context, t, s } = await twoPeople(browser)

  const dialog = await fillInvite(t, 'Maya K. · Grade 10')
  await dialog.getByRole('button', { name: 'Send invitation' }).click()
  await expect(t.getByText('Invitation sent to Maya K.')).toBeVisible()
  await expect(dialog).toBeHidden()

  // The teacher sees it waiting, and can take it back.
  await t.getByRole('navigation', { name: 'Teacher navigation' }).getByRole('link', { name: /Invitations/ }).click()
  const sent = t.getByText(MESSAGE).locator('xpath=ancestor::div[contains(@class,"grid")][1]')
  await expect(sent.getByText('Maya K.')).toBeVisible()
  await expect(sent.getByText('Waiting')).toBeVisible()
  await expect(sent.getByRole('button', { name: 'Withdraw the invitation to Maya K.' })).toBeVisible()

  // Maya has two invitations now (Mr. Okafor's from the example data, and this one). Home shows them.
  await s.reload()
  await expect(s.getByRole('heading', { name: 'Invitations from your teachers' })).toBeVisible()
  const card = s.getByRole('region', { name: 'Invitations from your teachers' })
  await expect(card.getByText(MESSAGE)).toBeVisible()
  await card.getByRole('button', { name: 'Accept the invitation from Ms. Rivera' }).click()
  await expect(s.getByText('Booked with Ms. Rivera. They were told.')).toBeVisible()
  await expect(s.getByRole('button', { name: 'Accept the invitation from Ms. Rivera' })).toHaveCount(0)
  await expect(s.getByRole('button', { name: 'Accept the invitation from Mr. Okafor' })).toBeVisible() // the other one is still waiting

  // It is a real booking, with the teacher's message as the reason.
  await s.getByRole('navigation', { name: 'Student navigation' }).getByRole('link', { name: 'Upcoming' }).click()
  await expect(s.getByText(MESSAGE)).toBeVisible()

  // And the teacher sees it answered.
  await t.reload()
  const answered = t.getByText(MESSAGE).locator('xpath=ancestor::div[contains(@class,"grid")][1]')
  await expect(answered.getByText('Accepted')).toBeVisible()
  await expect(answered.getByRole('button', { name: /Withdraw/ })).toHaveCount(0)
  await context.close()
})

test('a student declines an invitation, and a teacher withdraws one before it is answered', async ({ browser }) => {
  const { context, t, s } = await twoPeople(browser, 'rivera', 'maya')
  const daniel = await context.newPage()
  await signIn(daniel, 'student', 'daniel')

  // Maya declines Mr. Okafor's invitation (from the example data): it is her only one, so the card goes away.
  await s.reload()
  const card = s.getByRole('region', { name: 'An invitation from your teacher' })
  await expect(card.getByText('Please bring your lab report draft so we can go through it together.')).toBeVisible()
  await card.getByRole('button', { name: 'Decline the invitation from Mr. Okafor' }).click()
  await expect(s.getByText('Invitation declined.')).toBeVisible()
  await expect(s.getByRole('region', { name: 'An invitation from your teacher' })).toHaveCount(0)
  await s.getByRole('navigation', { name: 'Student navigation' }).getByRole('link', { name: /^Invitations/ }).click()
  await expect(s.getByText('Declined')).toBeVisible()

  // Ms. Rivera takes back her invitation to Daniel (also from the example data).
  await expect(daniel.getByRole('region', { name: 'An invitation from your teacher' })).toBeVisible()
  await t.goto('/teacher/requests?tab=invitations')
  await t.getByRole('button', { name: 'Withdraw the invitation to Daniel O.' }).click()
  await expect(t.getByText('Invitation withdrawn.')).toBeVisible()
  await expect(t.getByRole('button', { name: 'Withdraw the invitation to Daniel O.' })).toHaveCount(0)

  // Daniel's page shows nothing waiting after it reloads, and says it was withdrawn.
  await daniel.reload()
  await expect(daniel.getByRole('region', { name: 'An invitation from your teacher' })).toHaveCount(0)
  await daniel.getByRole('button', { name: /^Notifications, \d+ unread/ }).click()
  await expect(daniel.getByText(/Ms\. Rivera withdrew the invitation for /)).toBeVisible()
  await context.close()
})

test('the invite form says what is missing, one thing at a time, and does not offer a student an office hour they hold', async ({ page }) => {
  await signIn(page, 'teacher')
  await page.getByRole('button', { name: 'Invite a student' }).click()
  const dialog = page.getByRole('dialog', { name: 'Invite a student' })
  await dialog.getByRole('button', { name: 'Send invitation' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Choose a student.')

  await dialog.locator('select').first().selectOption({ label: 'Maya K. · Grade 10' })
  await dialog.getByRole('button', { name: 'Send invitation' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Choose an office hour.')

  // Maya already holds a spot in Ms. Rivera's first office hour, so that option is there but cannot be picked.
  const held = dialog.locator('select').nth(1).locator('option:disabled')
  await expect(held.first()).toContainText('already booked')
  const options = await dialog.locator('select').nth(1).locator('option').count()
  await dialog.locator('select').nth(1).selectOption({ index: options - 1 })
  await dialog.getByRole('button', { name: 'Send invitation' }).click()
  await expect(dialog.getByRole('alert')).toContainText('why you want to see them')

  await dialog.getByRole('textbox').fill('Short')
  await dialog.getByRole('button', { name: 'Send invitation' }).click()
  await expect(dialog.getByRole('alert')).toContainText('at least 10 characters')

  // Esc closes it and focus goes back to the button that opened it.
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('button', { name: 'Invite a student' })).toBeFocused()
})

test('the invite form works from the keyboard alone', async ({ page }) => {
  await signIn(page, 'teacher')
  await page.getByRole('button', { name: 'Invite a student' }).focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Invite a student' })
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused()
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab')
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('on a phone: the Bookings tab counts the waiting invitation, and Accept and Decline are easy to hit', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await signIn(page, 'student', 'maya')

  // The Bookings tab adds up what needs Maya's attention: the booking Ms. Alvarez's day off disrupted, plus the invitation.
  await expect(page.getByRole('navigation', { name: 'Student navigation' }).getByRole('link', { name: /Bookings/ })).toContainText('2 waiting')
  const card = page.getByRole('region', { name: 'An invitation from your teacher' })
  for (const name of ['Accept the invitation from Mr. Okafor', 'Decline the invitation from Mr. Okafor']) {
    const box = await card.getByRole('button', { name }).boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  // A teacher's form is a bottom sheet that fits the screen.
  const teacher = await context.newPage()
  await signIn(teacher, 'teacher')
  await teacher.getByRole('button', { name: 'Invite a student' }).click()
  const dialog = teacher.getByRole('dialog', { name: 'Invite a student' })
  const box = await dialog.boundingBox()
  expect(box!.width).toBeLessThanOrEqual(390)
  await expect(dialog.getByRole('button', { name: 'Send invitation' })).toBeInViewport()
  await context.close()
})
