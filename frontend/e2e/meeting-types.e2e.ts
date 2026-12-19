import { expect, type Page } from '@playwright/test'
import { test } from './fixtures.ts'

test.use({ timezoneId: 'Asia/Tokyo' })

async function expectConsultation(page: Page) {
  await expect(page).toHaveURL('/book/consultation')
  await expect(page.getByRole('heading', { name: 'Консультация' })).toBeVisible()
  await expect(page.getByText('30 минут')).toBeVisible()
  const dates = page.getByRole('button', { name: /декабря/ })
  await expect(dates).toHaveCount(14)
  await expect(dates.first()).toHaveAccessibleName('16 декабря')
  await expect(dates.last()).toHaveAccessibleName('29 декабря')
  await expect(page.getByRole('button', { name: '19 декабря' })).toBeDisabled()
  await expect(page.getByRole('button', { name: '20 декабря' })).toBeDisabled()
}

test('Владелец создаёт тип встречи, гость выбирает свободный слот и подтверждает запись', async ({
  browser,
  baseURL,
  page,
}) => {
  await page.goto('/')
  await expect(page.getByText('Типов встреч пока нет')).toBeVisible()
  const owner = await browser.newPage({ baseURL })
  await owner.goto('/')
  await owner.getByRole('link', { name: 'Владельцу' }).click()
  await expect(owner).toHaveURL('/owner')
  await expect(owner.getByText('Предстоящих встреч нет')).toBeVisible()

  const id = owner.getByLabel(/Идентификатор/)
  const name = owner.getByLabel(/Название/)
  const description = owner.getByLabel(/Описание/)
  const minutes = owner.getByLabel(/Длительность/)
  const create = owner.getByRole('button', { name: 'Создать тип встречи' })
  const details = 'Обсудим ваш вопрос и наметим следующие шаги.'
  await id.fill('consultation')
  await name.fill('Консультация')
  await description.fill(details)
  await minutes.fill('30')
  await create.click()
  await expect(owner.getByRole('link', { name: '/book/consultation' })).toHaveAttribute(
    'href',
    '/book/consultation',
  )

  await name.fill('Знакомство')
  await create.click()
  await expect(owner.getByText('Идентификатор занят. Укажите другой.')).toBeVisible()
  await expect(id).toHaveValue('consultation')
  await expect(name).toHaveValue('Знакомство')
  await expect(description).toHaveValue(details)
  await expect(minutes).toHaveValue('30')

  await page.reload()
  const card = page.getByRole('article')
  await expect(card).toHaveCount(1)
  await expect(card.getByRole('heading', { name: 'Консультация' })).toBeVisible()
  await expect(card.getByText(details)).toBeVisible()
  await expect(card.getByText('30 минут')).toBeVisible()
  await card.getByRole('link', { name: /Записаться/ }).click()
  await expectConsultation(page)

  await page.goto('/book/unknown')
  await expect(page.getByText('Тип встречи не найден')).toBeVisible()
  await page.getByRole('link', { name: 'К выбору типа встречи' }).click()
  await expect(page).toHaveURL('/')
  await expect(card).toHaveAccessibleName('Консультация')

  await page.goto('/book/consultation')
  await expectConsultation(page)
  await page.reload()
  await expectConsultation(page)
  await page.getByRole('button', { name: '18 декабря' }).click()
  const slot = page.getByRole('button', { name: '10:00–10:30 МСК' })
  await slot.click()
  await expect(slot).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Подтвердить запись' }).click()
  await expect(page.getByRole('heading', { name: 'Запись подтверждена' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Консультация' })).toBeVisible()
  await expect(page.getByText('30 минут')).toBeVisible()
  await expect(page.getByText(/18 декабря 2026.*10:00–10:30 МСК/)).toBeVisible()

  await expect(owner.getByText('Предстоящих встреч нет')).toBeVisible()
  const refresh = owner.getByRole('button', { name: 'Обновить', exact: true })
  await expect(refresh).toBeVisible()
  await refresh.click()
  const meeting = owner.getByRole('listitem')
  await expect(meeting).toHaveCount(1)
  await expect(meeting.getByText('Консультация')).toBeVisible()
  await expect(meeting.getByText('30 минут')).toBeVisible()
  await expect(meeting.getByText(/18 декабря 2026.*10:00–10:30 МСК/)).toBeVisible()
  await owner.close()
})

test('после записи другого гостя пересекающиеся слоты исчезают, а примыкающие остаются', async ({
  browser,
  baseURL,
  page,
  request,
}) => {
  for (const type of [
    { id: 'review', name: 'Разбор', minutes: 60 },
    { id: 'consultation', name: 'Консультация', minutes: 30 },
  ]) {
    const response = await request.post('/api/meeting-types', {
      data: { ...type, description: 'Обсудим ваш проект.' },
    })
    expect(response.status()).toBe(201)
  }

  const other = await browser.newPage({ baseURL })
  const owner = await browser.newPage({ baseURL })
  await owner.goto('/owner')
  await expect(owner.getByText('Предстоящих встреч нет')).toBeVisible()
  await owner.reload()
  await expect(owner.getByText('Предстоящих встреч нет')).toBeVisible()
  await page.goto('/book/review')
  await other.goto('/book/consultation')
  await page.getByRole('button', { name: '18 декабря' }).click()
  await page.getByRole('button', { name: '10:00–11:00 МСК' }).click()
  await other.getByRole('button', { name: '18 декабря' }).click()
  await other.getByRole('button', { name: '10:30–11:00 МСК' }).click()

  await page.getByRole('button', { name: 'Подтвердить запись' }).click()
  await expect(page.getByText('Запись подтверждена')).toBeVisible()
  await other.getByRole('button', { name: 'Подтвердить запись' }).click()
  await expect(other.getByText('Выберите другое')).toBeVisible()
  await expect(other.getByText('Это время уже занято')).toBeVisible()
  await expect(other.getByRole('button', { name: 'Подтвердить запись' })).toHaveCount(0)
  await expect(other.getByRole('button', { name: /МСК/, pressed: true })).toHaveCount(0)
  await expect(other.getByRole('button', { name: /^(09:45|10:)/ })).toHaveCount(0)
  await expect(other.getByRole('button', { name: '09:30–10:00 МСК' })).toBeEnabled()
  await expect(other.getByRole('button', { name: '11:00–11:30 МСК' })).toBeEnabled()
  await other.close()

  await expect(owner.getByText('Предстоящих встреч нет')).toBeVisible()
  await owner.getByRole('button', { name: 'Обновить', exact: true }).click()
  const meeting = owner.getByRole('listitem')
  await expect(meeting).toHaveCount(1)
  await expect(meeting.getByText('Разбор')).toBeVisible()
  await expect(meeting.getByText('60 минут')).toBeVisible()
  await expect(meeting.getByText(/18 декабря 2026.*10:00–11:00 МСК/)).toBeVisible()
  await owner.close()
})
