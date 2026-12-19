// @vitest-environment jsdom
import { MantineProvider } from '@mantine/core'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { bookingsApi, meetingTypesApi } from './api/client'
import type { MeetingType } from './api/generated'

const consultation: MeetingType = {
  id: 'consultation',
  name: 'Консультация',
  description: 'Обсудим ваш вопрос и наметим следующие шаги.',
  minutes: 30,
}

const emptyDays = Array.from({ length: 14 }, (_, index) => ({
  date: `2026-12-${16 + index}`,
  slots: [],
}))

const request = vi.fn<typeof fetch>()

afterEach(() => {
  cleanup()
  request.mockReset()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function openPage(path: string, network: typeof fetch = request) {
  vi.stubGlobal('fetch', network)
  window.history.replaceState(null, '', path)
  render(
    <MantineProvider env="test">
      <App />
    </MantineProvider>,
    { reactStrictMode: true },
  )
}

it('предлагает гостю выбрать консультацию на главной', async () => {
  request.mockResolvedValueOnce(Response.json([consultation]))
  openPage('/')

  screen.getByRole('heading', { level: 1, name: 'Выберите тип встречи' })
  await screen.findByRole('heading', { name: 'Консультация' })
  screen.getByText('30 минут')
  screen.getByText('Обсудим ваш вопрос и наметим следующие шаги.')
  const link = screen.getByRole('link', { name: /Записаться/ })
  expect(link.getAttribute('href')).toBe('/book/consultation')
})

it('ведёт на страницу записи для выбранного типа встречи', async () => {
  const types = [
    { id: 'intro', name: 'Знакомство', description: 'Обсудим цели.', minutes: 15 },
    { id: 'review', name: 'Разбор', description: 'Разберём проект.', minutes: 45 },
  ]
  request.mockResolvedValueOnce(Response.json(types))
  request.mockResolvedValueOnce(Response.json({ meetingType: types[1], days: emptyDays }))
  openPage('/')

  const card = await screen.findByRole('article', { name: 'Разбор' })
  const link = within(card).getByRole<HTMLAnchorElement>('link', { name: /Записаться/ })
  expect(link.pathname).toBe('/book/review')

  cleanup()
  openPage(link.pathname)
  await screen.findByRole('heading', { name: 'Разбор' })
  screen.getByText('45 минут')
  expect(screen.queryByText('Знакомство')).toBeNull()
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    '/api/meeting-types',
    '/api/meeting-types/review/availability',
  ])
})

it('сохраняет тип встречи при прямом открытии ссылки и позволяет вернуться к выбору', async () => {
  const availability = vi.spyOn(meetingTypesApi, 'getAvailability')
  request.mockResolvedValueOnce(Response.json({ meetingType: consultation, days: emptyDays }))
  openPage('/book/consultation')

  screen.getByText('Загружаем календарь…')
  await screen.findByRole('heading', { name: 'Консультация' })
  screen.getByText('30 минут')
  screen.getByText(consultation.description)
  expect(availability).toHaveBeenCalledWith({ id: 'consultation' })
  expect(request).toHaveBeenCalledTimes(1)
  expect(request).toHaveBeenCalledWith(
    '/api/meeting-types/consultation/availability',
    expect.objectContaining({ method: 'GET' }),
  )
  expect(screen.getByRole('link', { name: 'К выбору типа встречи' }).getAttribute('href')).toBe('/')
})

function openCalendar() {
  const days = [
    {
      date: '2026-12-16',
      slots: [{ startsAt: '2026-12-16T07:15:00Z', endsAt: '2026-12-16T07:45:00Z' }],
    },
    emptyDays[1],
    {
      date: '2026-12-18',
      slots: [{ startsAt: '2026-12-18T07:00:00Z', endsAt: '2026-12-18T07:30:00Z' }],
    },
    ...emptyDays.slice(3),
  ]
  request.mockResolvedValueOnce(Response.json({ meetingType: consultation, days }))
  openPage('/book/consultation')
}

it('позволяет выбрать свободный слот по Москве без создания записи и сменить дату', async () => {
  openCalendar()

  const friday = await screen.findByRole('button', { name: '18 декабря' })
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '19 декабря' }).disabled).toBe(true)
  fireEvent.click(friday)
  screen.getByRole('button', { name: '18 декабря', pressed: true })
  fireEvent.click(screen.getByRole('button', { name: '10:00–10:30 МСК' }))
  screen.getByRole('button', { name: '10:00–10:30 МСК', pressed: true })

  fireEvent.click(screen.getByRole('button', { name: '16 декабря' }))
  screen.getByRole('button', { name: '10:15–10:45 МСК', pressed: false })
  expect(screen.queryByRole('button', { name: '10:00–10:30 МСК' })).toBeNull()
  fireEvent.click(friday)
  screen.getByRole('button', { name: '10:00–10:30 МСК', pressed: false })
  expect(request.mock.calls.map(([, options]) => options?.method)).toEqual(['GET'])
})

async function confirmSlot() {
  fireEvent.click(await screen.findByRole('button', { name: '18 декабря' }))
  fireEvent.click(screen.getByRole('button', { name: '10:00–10:30 МСК' }))
  const confirm = screen.getByRole<HTMLButtonElement>('button', { name: 'Подтвердить запись' })
  fireEvent.click(confirm)
  return confirm
}

function confirmedBooking(endsAt: string) {
  return Response.json(
    {
      id: 'booking-1',
      meetingTypeId: 'consultation',
      startsAt: '2026-12-18T07:00:00Z',
      endsAt,
    },
    { status: 201 },
  )
}

it('подтверждает запись только по типу и началу слота и показывает сведения о звонке по Москве', async () => {
  openCalendar()
  const create = vi.spyOn(bookingsApi, 'createBooking')
  request.mockResolvedValueOnce(confirmedBooking('2026-12-18T07:30:00Z'))
  request.mockResolvedValueOnce(Response.json([consultation]))

  const confirm = await confirmSlot()
  expect(confirm.disabled).toBe(true)
  await screen.findByText('Запись подтверждена')
  expect(create).toHaveBeenCalledWith({
    createBooking: { meetingTypeId: 'consultation', startsAt: new Date('2026-12-18T07:00:00Z') },
  })
  expect(request).toHaveBeenCalledWith(
    '/api/bookings',
    expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
    }),
  )
  expect(JSON.parse(String(request.mock.calls[1][1]?.body))).toEqual({
    meetingTypeId: 'consultation',
    startsAt: '2026-12-18T07:00:00.000Z',
  })
  await screen.findByText('Консультация')
  screen.getByText(/18 декабря 2026/)
  screen.getByText(/10:00–10:30 МСК/)
  screen.getByText('30 минут')
  expect(screen.queryByText(/booking-1|consultation/)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Подтвердить запись' })).toBeNull()
})

it.each([
  [60, '2026-12-18T08:00:00Z', /10:00–11:00 МСК/],
  [30, '2026-12-18T07:30:00Z', /10:00–10:30 МСК/],
] as const)(
  'после перезапуска сервера показывает в подтверждении новый тип встречи на %i минут',
  async (minutes, end, interval) => {
    openCalendar()
    const current = { ...consultation, name: 'Разбор', description: 'Разберём проект.', minutes }
    request.mockResolvedValueOnce(confirmedBooking(end))
    request.mockResolvedValueOnce(Response.json([{ ...consultation, id: 'other' }, current]))

    await confirmSlot()

    await screen.findByText('Запись подтверждена')
    await screen.findByRole('heading', { name: 'Разбор' })
    screen.getByText(current.description)
    screen.getByText(`${minutes} минут`)
    screen.getByText(interval)
    expect(screen.queryByText(consultation.name)).toBeNull()
    expect(screen.queryByText(consultation.description)).toBeNull()
    expect(request).toHaveBeenLastCalledWith(
      '/api/meeting-types',
      expect.objectContaining({ method: 'GET' }),
    )
  },
)

it('при сбое чтения типа встречи сохраняет подтверждение и повторяет только GET', async () => {
  openCalendar()
  request.mockResolvedValueOnce(confirmedBooking('2026-12-18T08:00:00Z'))
  request.mockRejectedValueOnce(new TypeError('Network error'))
  request.mockResolvedValueOnce(Response.json([{ ...consultation, name: 'Разбор', minutes: 60 }]))

  await confirmSlot()

  await screen.findByText('Не удалось загрузить тип встречи')
  screen.getByText('Запись подтверждена')
  screen.getByText(/10:00–11:00 МСК/)
  screen.getByText('60 минут')
  expect(screen.queryByText(consultation.name)).toBeNull()
  expect(screen.queryByText(consultation.description)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Подтвердить запись' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))

  await screen.findByRole('heading', { name: 'Разбор' })
  screen.getByText('Запись подтверждена')
  expect(request.mock.calls.map(([url, options]) => [url, options?.method])).toEqual([
    ['/api/meeting-types/consultation/availability', 'GET'],
    ['/api/bookings', 'POST'],
    ['/api/meeting-types', 'GET'],
    ['/api/meeting-types', 'GET'],
  ])
})

function updatedCalendar() {
  const days = [
    ...emptyDays.slice(0, 2),
    {
      date: '2026-12-18',
      slots: [{ startsAt: '2026-12-18T08:00:00Z', endsAt: '2026-12-18T08:30:00Z' }],
    },
    ...emptyDays.slice(3),
  ]
  return Response.json({ meetingType: consultation, days })
}

it.each([
  [409, 'SLOT_TAKEN', 'Это время уже занято'],
  [422, 'START_NOT_FUTURE', 'Это время уже недоступно'],
  [422, 'OUTSIDE_WORKING_HOURS', 'Это время вне расписания'],
  [422, 'OFF_GRID', 'Выберите время из календаря'],
] as const)(
  'после отказа %i %s обновляет свободные слоты и сохраняет доступную дату',
  async (status, code, reason) => {
    openCalendar()
    request.mockResolvedValueOnce(
      Response.json({ code, message: 'Неверное время', field: 'startsAt' }, { status }),
    )
    request.mockResolvedValueOnce(updatedCalendar())

    await confirmSlot()

    await screen.findByRole('button', { name: '11:00–11:30 МСК', pressed: false })
    screen.getByText(reason)
    screen.getByText('Выберите другое')
    screen.getByRole('button', { name: '18 декабря', pressed: true })
    expect(screen.queryByRole('button', { name: '10:00–10:30 МСК' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Подтвердить запись' })).toBeNull()
    expect(request.mock.calls.map(([, options]) => options?.method)).toEqual(['GET', 'POST', 'GET'])
  },
)

it('после выхода за окно записи предлагает гостю самому выбрать новую дату', async () => {
  openCalendar()
  request.mockResolvedValueOnce(
    Response.json({ code: 'OUTSIDE_WINDOW', message: 'Дата вне окна' }, { status: 422 }),
  )
  const days = [
    ...emptyDays.slice(3, 5),
    {
      date: '2026-12-21',
      slots: [{ startsAt: '2026-12-21T06:00:00Z', endsAt: '2026-12-21T06:30:00Z' }],
    },
    ...emptyDays.slice(6),
    { date: '2026-12-30', slots: [] },
    { date: '2026-12-31', slots: [] },
    { date: '2027-01-01', slots: [] },
  ]
  request.mockResolvedValueOnce(Response.json({ meetingType: consultation, days }))

  await confirmSlot()

  await screen.findByText('Выберите другое')
  screen.getByText('Это время уже недоступно')
  expect(screen.queryByRole('button', { pressed: true })).toBeNull()
  expect(screen.queryByRole('button', { name: '18 декабря' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '21 декабря' }))
  screen.getByRole('button', { name: '09:00–09:30 МСК', pressed: false })
})

function slotTaken() {
  return Response.json({ code: 'SLOT_TAKEN', message: 'Слот уже занят' }, { status: 409 })
}

it.each([true, false])(
  'сбрасывает дату без свободных слотов после отказа, пустое окно — %s',
  async (empty) => {
    openCalendar()
    request.mockResolvedValueOnce(slotTaken())
    const days = empty
      ? emptyDays
      : [
          {
            date: '2026-12-16',
            slots: [{ startsAt: '2026-12-16T08:00:00Z', endsAt: '2026-12-16T08:30:00Z' }],
          },
          ...emptyDays.slice(1),
        ]
    request.mockResolvedValueOnce(Response.json({ meetingType: consultation, days }))

    await confirmSlot()

    await screen.findByRole('button', { name: '18 декабря', pressed: false })
    screen.getByText('Это время уже занято')
    expect(screen.queryByRole('button', { pressed: true })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '18 декабря' }).disabled).toBe(
      true,
    )
    if (empty) {
      screen.getByText('На ближайшие 14 дней свободного времени нет')
      expect(screen.queryByText('Выберите другое')).toBeNull()
      expect(screen.getByRole('link', { name: 'К выбору типа встречи' }).getAttribute('href')).toBe(
        '/',
      )
    } else {
      screen.getByText('Выберите другое')
      fireEvent.click(screen.getByRole('button', { name: '16 декабря' }))
      screen.getByRole('button', { name: '11:00–11:30 МСК', pressed: false })
    }
  },
)

it('при сбое обновления скрывает старые слоты и повторяет только чтение', async () => {
  openCalendar()
  request.mockResolvedValueOnce(slotTaken())
  request.mockRejectedValueOnce(new TypeError('Network error'))
  request.mockResolvedValueOnce(updatedCalendar())

  await confirmSlot()

  await screen.findByText('Не удалось загрузить календарь')
  screen.getByText('Это время уже занято')
  expect(screen.queryByRole('button', { name: '10:00–10:30 МСК' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Подтвердить запись' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Обновить календарь' }))

  await screen.findByRole('button', { name: '11:00–11:30 МСК', pressed: false })
  screen.getByText('Это время уже занято')
  screen.getByText('Выберите другое')
  expect(request.mock.calls.map(([, options]) => options?.method)).toEqual([
    'GET',
    'POST',
    'GET',
    'GET',
  ])
})

it.each(['потере ответа', 'ошибке 500'])(
  'при %s на подтверждение предлагает только обновить календарь и не считает занятость подтверждением',
  async (failure) => {
    openCalendar()
    if (failure === 'потере ответа') {
      request.mockRejectedValueOnce(new TypeError('Network error'))
    } else {
      request.mockResolvedValueOnce(
        Response.json({ code: 'INTERNAL_ERROR', message: 'Ошибка сервера' }, { status: 500 }),
      )
    }
    request.mockResolvedValueOnce(updatedCalendar())

    await confirmSlot()

    await screen.findByText('Результат записи неизвестен.')
    expect(screen.queryByRole('button', { name: 'Подтвердить запись' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Обновить календарь' }))

    fireEvent.click(await screen.findByRole('button', { name: '18 декабря' }))
    screen.getByRole('button', { name: '11:00–11:30 МСК', pressed: false })
    expect(screen.queryByRole('button', { name: '10:00–10:30 МСК' })).toBeNull()
    screen.getByText('Результат записи неизвестен.')
    expect(screen.queryByText('Запись подтверждена')).toBeNull()
    expect(request.mock.calls.map(([, options]) => options?.method)).toEqual(['GET', 'POST', 'GET'])
  },
)

it.each([
  [404, 'MEETING_TYPE_NOT_FOUND', 'Тип встречи не найден'],
  [415, 'UNSUPPORTED_MEDIA_TYPE', 'Не удалось отправить форму.'],
  [400, 'INVALID_REQUEST', 'Время начала. Проверьте значение.'],
] as const)(
  'при ошибке подтверждения %i %s сообщает причину и позволяет вернуться к выбору',
  async (status, code, message) => {
    openCalendar()
    const field = status === 400 ? 'startsAt' : undefined
    request.mockResolvedValueOnce(
      Response.json({ code, field, message: 'Проверьте значение.' }, { status }),
    )

    await confirmSlot()

    await screen.findByText(message)
    expect(screen.queryByText('Результат записи неизвестен.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Подтвердить запись' })).toBeNull()
    expect(screen.getByRole('link', { name: 'К выбору типа встречи' }).getAttribute('href')).toBe(
      '/',
    )
  },
)

it('показывает все даты и ссылку возврата, если окно записи пусто', async () => {
  request.mockResolvedValueOnce(Response.json({ meetingType: consultation, days: emptyDays }))
  openPage('/book/consultation')

  await screen.findByText('На ближайшие 14 дней свободного времени нет')
  const dates = screen.getAllByRole<HTMLButtonElement>('button', { name: /декабря/ })
  expect(dates).toHaveLength(14)
  expect(dates.every((date) => date.disabled)).toBe(true)
  expect(screen.getByRole('link', { name: 'К выбору типа встречи' }).getAttribute('href')).toBe('/')
})

it.each([
  ['unknown', 404, 'MEETING_TYPE_NOT_FOUND'],
  ['BAD', 400, 'INVALID_REQUEST'],
] as const)(
  'предлагает вернуться к выбору при ошибке ссылки /book/%s',
  async (id, status, code) => {
    request.mockResolvedValueOnce(Response.json({ code, message: 'Ошибка ссылки' }, { status }))
    openPage(`/book/${id}`)

    await screen.findByRole('heading', { name: 'Тип встречи не найден' })
    expect(screen.getByRole('link', { name: 'К выбору типа встречи' }).getAttribute('href')).toBe(
      '/',
    )
  },
)

it('показывает загрузку, затем пустой список и ссылку для владельца календаря', async () => {
  const list = vi.spyOn(meetingTypesApi, 'listMeetingTypes')
  request.mockResolvedValueOnce(Response.json([]))
  openPage('/')

  screen.getByText('Загружаем типы встреч…')
  await screen.findByText('Типов встреч пока нет')
  expect(screen.queryByRole('article')).toBeNull()
  expect(screen.getByRole('link', { name: 'Владельцу' }).getAttribute('href')).toBe('/owner')
  expect(list).toHaveBeenCalled()
  expect(request).toHaveBeenCalledWith(
    '/api/meeting-types',
    expect.objectContaining({ method: 'GET' }),
  )
})

it.each([
  {
    path: '/',
    url: '/api/meeting-types',
    message: 'Не удалось загрузить типы встреч',
    result: [consultation],
  },
  {
    path: '/book/consultation',
    url: '/api/meeting-types/consultation/availability',
    message: 'Не удалось загрузить календарь',
    result: { meetingType: consultation, days: emptyDays },
  },
])(
  'после сбоя чтения на $path предлагает повторить запрос',
  async ({ path, url, message, result }) => {
    request.mockResolvedValueOnce(
      Response.json({ code: 'INTERNAL_ERROR', message: 'Ошибка сервера' }, { status: 500 }),
    )
    request.mockResolvedValueOnce(Response.json(result))
    openPage(path)

    await screen.findByText(message)
    expect(screen.queryByText('Типов встреч пока нет')).toBeNull()
    expect(screen.queryByText('Тип встречи не найден')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))

    await screen.findByRole('heading', { name: 'Консультация' })
    expect(request.mock.calls.map(([endpoint, options]) => [endpoint, options?.method])).toEqual([
      [url, 'GET'],
      [url, 'GET'],
    ])
  },
)

it('при открытии страницы владельца загружает предстоящие встречи и сообщает о пустом списке', async () => {
  const list = vi.spyOn(bookingsApi, 'listUpcomingMeetings')
  request.mockResolvedValueOnce(Response.json([]))
  openPage('/owner')

  screen.getByRole('heading', { name: 'Предстоящие встречи' })
  screen.getByText('Загружаем предстоящие встречи…')
  screen.getByRole('button', { name: 'Создать тип встречи' })
  await screen.findByText('Предстоящих встреч нет')
  expect(list).toHaveBeenCalledOnce()
  expect(request).toHaveBeenCalledTimes(1)
  expect(request).toHaveBeenCalledWith(
    '/api/bookings/upcoming',
    expect.objectContaining({ method: 'GET' }),
  )
})

const upcoming = [
  {
    id: 'booking-2',
    meetingTypeId: 'consultation',
    name: 'Консультация',
    minutes: 30,
    startsAt: '2026-12-18T07:00:00Z',
    endsAt: '2026-12-18T07:30:00Z',
  },
  {
    id: 'booking-1',
    meetingTypeId: 'intro',
    name: 'Знакомство',
    minutes: 15,
    startsAt: '2026-12-18T07:30:00Z',
    endsAt: '2026-12-18T07:45:00Z',
  },
]

it('показывает владельцу предстоящие встречи разных типов по Москве, ближайшую первой', async () => {
  request.mockResolvedValueOnce(Response.json(upcoming))
  openPage('/owner')

  const rows = await screen.findAllByRole('listitem')
  expect(rows).toHaveLength(2)
  within(rows[0]).getByText('Консультация')
  within(rows[0]).getByText(/18 декабря 2026.*10:00–10:30 МСК/)
  within(rows[0]).getByText('30 минут')
  within(rows[1]).getByText('Знакомство')
  within(rows[1]).getByText(/18 декабря 2026.*10:30–10:45 МСК/)
  within(rows[1]).getByText('15 минут')
  expect(screen.getByRole('list').textContent).not.toMatch(/booking-|consultation|intro/)
})

it('после ошибки первой загрузки предстоящих встреч предлагает повторить чтение', async () => {
  request.mockResolvedValueOnce(
    Response.json({ code: 'INTERNAL_ERROR', message: 'Ошибка сервера' }, { status: 500 }),
  )
  request.mockResolvedValueOnce(Response.json([]))
  openPage('/owner')

  await screen.findByText('Не удалось загрузить предстоящие встречи')
  expect(screen.queryByText('Предстоящих встреч нет')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))
  await screen.findByText('Предстоящих встреч нет')
  expect(screen.queryByRole('alert')).toBeNull()
  expect(request.mock.calls.map(([url, options]) => [url, options?.method])).toEqual([
    ['/api/bookings/upcoming', 'GET'],
    ['/api/bookings/upcoming', 'GET'],
  ])
})

it('при сбое обновления сохраняет предстоящие встречи до следующего успешного чтения', async () => {
  vi.setSystemTime(new Date('2026-12-18T06:59:00Z'))
  request.mockResolvedValueOnce(Response.json(upcoming))
  request.mockRejectedValueOnce(new TypeError('Network error'))
  request.mockResolvedValueOnce(Response.json([upcoming[1]]))
  request.mockResolvedValueOnce(Response.json([]))
  openPage('/owner')

  await screen.findByText('Консультация')
  vi.setSystemTime(new Date('2026-12-18T07:00:00Z'))
  expect(screen.getAllByRole('listitem')).toHaveLength(2)
  expect(request).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: 'Обновить' }))
  await screen.findByText('Не удалось обновить список')
  screen.getByText('Консультация')
  screen.getByText('Знакомство')

  vi.setSystemTime(new Date('2026-12-18T07:01:00Z'))
  fireEvent.click(screen.getByRole('button', { name: 'Обновить' }))
  const row = await screen.findByRole('listitem')
  within(row).getByText('Знакомство')
  expect(screen.queryByRole('alert')).toBeNull()

  vi.setSystemTime(new Date('2026-12-18T07:30:00Z'))
  fireEvent.click(screen.getByRole('button', { name: 'Обновить' }))
  await screen.findByText('Предстоящих встреч нет')
  expect(screen.queryByRole('listitem')).toBeNull()
  expect(request.mock.calls.map(([, options]) => options?.method)).toEqual([
    'GET',
    'GET',
    'GET',
    'GET',
  ])
})

function submitMeetingType(values = consultation) {
  openPage('/owner', async (url, options) =>
    url === '/api/bookings/upcoming' ? Response.json([]) : request(url, options),
  )
  const fields = {
    id: screen.getByLabelText<HTMLInputElement>(/Идентификатор/),
    name: screen.getByLabelText<HTMLInputElement>(/Название/),
    description: screen.getByLabelText<HTMLTextAreaElement>(/Описание/),
    minutes: screen.getByLabelText<HTMLInputElement>(/Длительность/),
  }
  for (const [field, value] of Object.entries(values)) {
    fireEvent.change(fields[field as keyof MeetingType], { target: { value: String(value) } })
  }
  fireEvent.click(screen.getByRole('button', { name: 'Создать тип встречи' }))
  return fields
}

it('создаёт тип встречи без пробелов по краям названия и описания и показывает владельцу ссылку', async () => {
  const create = vi.spyOn(meetingTypesApi, 'createMeetingType')
  const type = { ...consultation, minutes: 20 }
  request.mockResolvedValueOnce(Response.json(type, { status: 201 }))

  submitMeetingType({
    ...type,
    name: ' Консультация ',
    description: '  ' + type.description + '  ',
  })

  const link = await screen.findByRole('link', { name: '/book/consultation' })
  expect(link.getAttribute('href')).toBe('/book/consultation')
  expect(create).toHaveBeenCalledWith({ meetingType: type })
  expect(request).toHaveBeenCalledWith(
    '/api/meeting-types',
    expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
    }),
  )
  expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual(type)
})

it('при занятом идентификаторе предлагает сменить его и сохраняет всю форму', async () => {
  request.mockResolvedValueOnce(
    Response.json(
      {
        code: 'MEETING_TYPE_ID_TAKEN',
        message: 'Этот идентификатор занят. Выберите другой.',
        field: 'id',
      },
      { status: 409 },
    ),
  )

  const fields = submitMeetingType({ ...consultation, name: 'Разбор' })

  await screen.findByText('Идентификатор занят. Укажите другой.')
  expect(fields.id.getAttribute('aria-invalid')).toBe('true')
  expect(fields.id.value).toBe('consultation')
  expect(fields.name.value).toBe('Разбор')
  expect(fields.description.value).toBe(consultation.description)
  expect(fields.minutes.value).toBe('30')
})

it.each([
  { id: 'my--type', name: '   ', description: '   ', minutes: 1.5 },
  { id: 'a'.repeat(65), name: 'а'.repeat(101), description: 'б'.repeat(1001), minutes: 541 },
  { id: 'ABC', name: '', description: '', minutes: 0 },
])('указывает владельцу ошибки у неверных полей без отправки (длительность $minutes)', (input) => {
  const fields = submitMeetingType(input)

  for (const field of Object.values(fields)) {
    expect(field.getAttribute('aria-invalid')).toBe('true')
  }
  expect(fields.name.value).toBe(input.name)
  expect(request).not.toHaveBeenCalled()
})

it.each(['потере ответа', 'ошибке 500'])(
  'при %s сообщает о неизвестном результате и обновляет типы встреч только через GET',
  async (failure) => {
    if (failure === 'потере ответа') {
      request.mockRejectedValueOnce(new TypeError('Network error'))
    } else {
      request.mockResolvedValueOnce(
        Response.json({ code: 'INTERNAL_ERROR', message: 'Ошибка сервера' }, { status: 500 }),
      )
    }
    request.mockResolvedValueOnce(Response.json([consultation]))

    const fields = submitMeetingType()

    await screen.findByText('Результат создания неизвестен.')
    expect(fields.name.value).toBe('Консультация')
    fireEvent.click(screen.getByRole('button', { name: 'Обновить типы встреч' }))

    await screen.findByRole('link', { name: '/book/consultation' })
    expect(request.mock.calls.map(([, options]) => options?.method)).toEqual(['POST', 'GET'])
  },
)

it('показывает ошибку сервера у указанного поля, сохраняя ввод', async () => {
  request.mockResolvedValueOnce(
    Response.json(
      {
        code: 'INVALID_REQUEST',
        message: 'Некорректное название',
        field: 'name',
      },
      { status: 400 },
    ),
  )

  const fields = submitMeetingType()

  await screen.findByText('Некорректное название')
  expect(fields.name.getAttribute('aria-invalid')).toBe('true')
  expect(fields.name.value).toBe('Консультация')
})

it('сообщает об ошибке отправки при неподдерживаемом типе содержимого', async () => {
  request.mockResolvedValueOnce(
    Response.json(
      {
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Неподдерживаемый тип содержимого',
      },
      { status: 415 },
    ),
  )

  const fields = submitMeetingType()

  await screen.findByText('Не удалось отправить форму.')
  expect(fields.name.value).toBe('Консультация')
})

it('при обновлении после сбоя отличает другой тип встречи с тем же идентификатором', async () => {
  request.mockRejectedValueOnce(new TypeError('Network error'))
  request.mockResolvedValueOnce(Response.json([consultation]))

  const fields = submitMeetingType({ ...consultation, minutes: 45 })
  fireEvent.click(await screen.findByRole('button', { name: 'Обновить типы встреч' }))

  await screen.findByText('Идентификатор занят. Укажите другой.')
  expect(fields.minutes.value).toBe('45')
  expect(screen.queryByRole('link', { name: '/book/consultation' })).toBeNull()
})
