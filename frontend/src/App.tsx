import { useState } from 'react'
import { Anchor, Button, Container, Group, Paper, Stack, Text, Title } from '@mantine/core'
import { bookingsApi, meetingTypesApi, readApiError } from './api/client'
import type { ApiError, Availability, Booking, MeetingType, Slot } from './api/generated'
import { bookingPath } from './bookingPath'
import { duration, meetingLabel } from './meetingTime'
import { SlotPicker } from './SlotPicker'
import { OwnerPage } from './OwnerPage'
import { useApiRead } from './useApiRead'
import calendar from './calendar.svg'
import './App.css'

function Duration({ minutes }: { minutes: number }) {
  return (
    <Group gap={6} className="duration">
      <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
      {duration.format(minutes)}
    </Group>
  )
}

function MeetingCards({ meetingTypes }: { meetingTypes: MeetingType[] }) {
  if (!meetingTypes.length) return <Text ta="center">Типов встреч пока нет</Text>

  return (
    <Stack gap="lg">
      {meetingTypes.map(({ id, name, description, minutes }) => (
        <Paper
          key={id}
          component="article"
          aria-labelledby={`meeting-${id}`}
          className="meeting-card"
        >
          <Stack gap="sm">
            <Title id={`meeting-${id}`} order={2}>
              {name}
            </Title>
            <Duration minutes={minutes} />
            <Text c="#515b73">{description}</Text>
          </Stack>
          <Button
            component="a"
            href={bookingPath(id)}
            aria-label={`Записаться — ${name}`}
            size="md"
            radius="md"
            color="#5144d7"
            rightSection={
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 12h16m-7-7 7 7-7 7" />
              </svg>
            }
          >
            Записаться
          </Button>
        </Paper>
      ))}
    </Stack>
  )
}

const timeErrors: Partial<Record<ApiError['code'], string>> = {
  OUTSIDE_WINDOW: 'Это время уже недоступно',
  START_NOT_FUTURE: 'Это время уже недоступно',
  OUTSIDE_WORKING_HOURS: 'Это время вне расписания',
  OFF_GRID: 'Выберите время из календаря',
  SLOT_TAKEN: 'Это время уже занято',
}

type BookingNotice = { message: string; date?: Date }

function BookingConfirmation({ booking }: { booking: Booking }) {
  const [details, setDetails] = useState<MeetingType | 'loading' | 'error'>('loading')
  const minutes = (booking.endsAt.getTime() - booking.startsAt.getTime()) / 60_000
  useApiRead(
    details === 'loading',
    () => meetingTypesApi.listMeetingTypes(),
    (types) => setDetails(types.find((type) => type.id === booking.meetingTypeId) ?? 'error'),
    () => setDetails('error'),
  )

  return (
    <>
      <Title order={1} className="page-title">
        Запись подтверждена
      </Title>
      <Paper className="meeting-card" role="status">
        <Stack align="center" gap="xs">
          {details === 'loading' ? (
            <Text>Загружаем тип встречи…</Text>
          ) : details === 'error' ? (
            <>
              <Text c="red" role="alert">
                Не удалось загрузить тип встречи
              </Text>
              <Button color="#5144d7" onClick={() => setDetails('loading')}>
                Повторить
              </Button>
            </>
          ) : (
            <>
              <Title order={2} ta="center">
                {details.name}
              </Title>
              <Text ta="center" c="#515b73">
                {details.description}
              </Text>
            </>
          )}
          <Text>{meetingLabel(booking)}</Text>
          <Duration minutes={minutes} />
        </Stack>
      </Paper>
    </>
  )
}

type BookingPageProps = {
  availability?: Availability
  notice?: BookingNotice
  onNotFound: () => void
  onRefresh: (reason: BookingNotice) => void
}

function BookingPage({ availability, notice, onRefresh, onNotFound }: BookingPageProps) {
  const meetingType = availability?.meetingType
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<string>()
  const [booking, setBooking] = useState<Booking>()

  async function confirm({ startsAt }: Slot, date: Date) {
    if (!meetingType || pending) return
    setPending(true)
    try {
      const saved = await bookingsApi.createBooking({
        createBooking: { meetingTypeId: meetingType.id, startsAt },
      })
      setBooking(saved)
    } catch (error) {
      const problem = await readApiError(error)
      const message = problem && timeErrors[problem.code]
      if (message) {
        onRefresh({ message, date })
      } else if (problem?.code === 'MEETING_TYPE_NOT_FOUND') {
        onNotFound()
      } else if (problem?.code === 'UNSUPPORTED_MEDIA_TYPE') {
        setFailure('Не удалось отправить форму.')
      } else if (problem?.code === 'INVALID_REQUEST') {
        const field =
          problem.field === 'startsAt'
            ? 'Время начала. '
            : problem.field === 'meetingTypeId'
              ? 'Тип встречи. '
              : ''
        setFailure(field + problem.message)
      } else {
        setFailure('Результат записи неизвестен.')
      }
    } finally {
      setPending(false)
    }
  }

  return (
    <Stack align="center" gap="md" mt="xl">
      {booking ? (
        <BookingConfirmation booking={booking} />
      ) : !availability || !meetingType ? (
        <Title order={1} className="page-title">
          Тип встречи не найден
        </Title>
      ) : (
        <>
          <Title order={1} className="page-title">
            {meetingType.name}
          </Title>
          <Duration minutes={meetingType.minutes} />
          <Text ta="center" c="#515b73" style={{ overflowWrap: 'anywhere' }}>
            {meetingType.description}
          </Text>
          {failure ? (
            <>
              <Text c="red" role="alert">
                {failure}
              </Text>
              <Button color="#5144d7" onClick={() => onRefresh({ message: failure })}>
                Обновить календарь
              </Button>
            </>
          ) : (
            <>
              {notice && (
                <Stack gap="xs" align="center" role="alert">
                  <Text c="red">{notice.message}</Text>
                  {notice.date && availability.days.some((day) => day.slots.length) && (
                    <Text>Выберите другое</Text>
                  )}
                </Stack>
              )}
              <SlotPicker
                days={availability.days}
                initialDate={notice?.date}
                pending={pending}
                onConfirm={confirm}
              />
            </>
          )}
        </>
      )}
      <Button component="a" href="/" variant="light" color="indigo" size="md" radius="md">
        К выбору типа встречи
      </Button>
    </Stack>
  )
}

type GuestContent = MeetingType[] | Availability | 'loading' | 'error' | 'not-found'

function GuestPage({ pathname }: { pathname: string }) {
  const id = /^\/book\/([^/]+)$/.exec(pathname)?.[1]
  const [notice, setBookingNotice] = useState<BookingNotice>()
  const [content, setContent] = useState<GuestContent>(
    pathname === '/' || id ? 'loading' : 'not-found',
  )

  useApiRead(
    content === 'loading',
    async () => (id ? meetingTypesApi.getAvailability({ id }) : meetingTypesApi.listMeetingTypes()),
    setContent,
    (problem) => {
      if (
        id &&
        (problem?.code === 'MEETING_TYPE_NOT_FOUND' || problem?.code === 'INVALID_REQUEST')
      ) {
        setContent('not-found')
      } else {
        setContent('error')
      }
    },
  )

  if (content === 'error' || content === 'loading') {
    return (
      <Stack align="center">
        {notice && (
          <Text c="red" role="alert">
            {notice.message}
          </Text>
        )}
        {content === 'loading' ? (
          <Text role="status">{id ? 'Загружаем календарь…' : 'Загружаем типы встреч…'}</Text>
        ) : (
          <>
            <Text role="alert">
              {id ? 'Не удалось загрузить календарь' : 'Не удалось загрузить типы встреч'}
            </Text>
            <Button onClick={() => setContent('loading')} color="#5144d7">
              {notice ? 'Обновить календарь' : 'Повторить'}
            </Button>
          </>
        )}
      </Stack>
    )
  }
  if (Array.isArray(content)) return <MeetingCards meetingTypes={content} />
  return (
    <BookingPage
      availability={content === 'not-found' ? undefined : content}
      notice={notice}
      onNotFound={() => setContent('not-found')}
      onRefresh={(reason) => {
        setBookingNotice(reason)
        setContent('loading')
      }}
    />
  )
}

export default function App() {
  const { pathname } = window.location
  return (
    <Container size={800} component="main" className="calendar">
      <Group gap="xs" justify="center" fw={700} fz="lg">
        <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
          <rect width="30" height="30" rx="9" fill="#5144d7" stroke="none" />
          <path
            stroke="white"
            d="M7 12h16M11 6v4m8-4v4M9 8h12q2 0 2 2v11q0 2-2 2H9q-2 0-2-2V10q0-2 2-2Zm3 9 2 2 4-4"
          />
        </svg>
        Календарь звонков
      </Group>
      {pathname === '/owner' ? (
        <OwnerPage />
      ) : (
        <>
          {pathname === '/' && (
            <>
              <img className="illustration" src={calendar} alt="" width="270" height="166" />
              <Title order={1} className="page-title">
                Выберите тип встречи
              </Title>
            </>
          )}
          <GuestPage pathname={pathname} />
          {pathname === '/' && (
            <Group justify="center" mt="xl">
              <Anchor href="/owner" c="#5144d7" fw={500}>
                Владельцу
              </Anchor>
            </Group>
          )}
        </>
      )}
    </Container>
  )
}
