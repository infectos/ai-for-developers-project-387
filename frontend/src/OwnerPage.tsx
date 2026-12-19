import { useState, type SubmitEvent } from 'react'
import {
  Anchor,
  Button,
  Group,
  Paper,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core'
import { bookingsApi, meetingTypesApi, readApiError } from './api/client'
import type { MeetingType, UpcomingMeeting } from './api/generated'
import { bookingPath } from './bookingPath'
import { duration, meetingLabel } from './meetingTime'
import { useApiRead } from './useApiRead'

type FormErrors = Partial<Record<keyof MeetingType, string>>

const idTaken = 'Идентификатор занят. Укажите другой.'

type Result =
  | { status: 'found'; link: string }
  | { status: 'unknown'; meetingType: MeetingType; message: string }
  | { status: 'error'; message: string }

function validate({ id, name, description, minutes }: MeetingType) {
  const errors: FormErrors = {}
  if (id.length > 64 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) {
    errors.id =
      'Введите от 1 до 64 строчных латинских букв и цифр. Между группами допустим один дефис.'
  }
  if (!name || [...name].length > 100) {
    errors.name = 'Введите название от 1 до 100 символов.'
  }
  if (!description || [...description].length > 1000) {
    errors.description = 'Введите описание от 1 до 1000 символов.'
  }
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 540) {
    errors.minutes = 'Укажите целое число от 1 до 540.'
  }
  return errors
}

function UpcomingMeetings() {
  const [meetings, setMeetings] = useState<UpcomingMeeting[]>()
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')

  useApiRead(
    status === 'loading',
    () => bookingsApi.listUpcomingMeetings(),
    (result) => {
      setMeetings(result)
      setStatus('ready')
    },
    () => setStatus('error'),
  )

  return (
    <Stack gap="sm">
      <Group justify="space-between">
        <Title order={2}>Предстоящие встречи</Title>
        <Button
          color="indigo"
          variant="light"
          radius="md"
          loading={status === 'loading'}
          onClick={() => setStatus('loading')}
        >
          {status === 'error' && !meetings ? 'Повторить' : 'Обновить'}
        </Button>
      </Group>
      {status === 'error' && (
        <Text role="alert" c="red">
          {meetings ? 'Не удалось обновить список' : 'Не удалось загрузить предстоящие встречи'}
        </Text>
      )}
      {!meetings && status === 'loading' && (
        <Text role="status">Загружаем предстоящие встречи…</Text>
      )}
      {meetings?.length === 0 && <Text role="status">Предстоящих встреч нет</Text>}
      {meetings && meetings.length > 0 && (
        <ol className="upcoming">
          {meetings.map((meeting) => (
            <Paper key={meeting.id} component="li" p="md" radius="lg" withBorder>
              <Group justify="space-between" gap="xs" mb="xs">
                <Text fw={700}>{meeting.name}</Text>
                <span className="duration">{duration.format(meeting.minutes)}</span>
              </Group>
              <Text c="#515b73">{meetingLabel(meeting)}</Text>
            </Paper>
          ))}
        </ol>
      )}
    </Stack>
  )
}

export function OwnerPage() {
  const [errors, setErrors] = useState<FormErrors>({})
  const [result, setResult] = useState<Result>()
  const [pending, setPending] = useState(false)

  async function refresh(meetingType: MeetingType) {
    setPending(true)
    try {
      const types = await meetingTypesApi.listMeetingTypes()
      const saved = types.find((type) => type.id === meetingType.id)
      if (!saved) {
        setResult({
          status: 'error',
          message: 'В списке нет типа встречи с таким идентификатором.',
        })
      } else if (
        saved.name !== meetingType.name ||
        saved.description !== meetingType.description ||
        saved.minutes !== meetingType.minutes
      ) {
        setErrors({ id: idTaken })
        setResult(undefined)
      } else {
        setResult({ status: 'found', link: bookingPath(saved.id) })
      }
    } catch {
      setResult({
        status: 'unknown',
        meetingType,
        message: 'Не удалось обновить типы встреч. Результат создания неизвестен.',
      })
    } finally {
      setPending(false)
    }
  }

  async function createMeetingType(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || result?.status === 'unknown') return
    setResult(undefined)
    const data = new FormData(event.currentTarget)
    const meetingType = {
      id: String(data.get('id')),
      name: String(data.get('name')).trim(),
      description: String(data.get('description')).trim(),
      minutes: Number(data.get('minutes')),
    }

    const invalid = validate(meetingType)
    setErrors(invalid)
    if (Object.keys(invalid).length) return

    setPending(true)
    try {
      const saved = await meetingTypesApi.createMeetingType({ meetingType })
      setResult({ status: 'found', link: bookingPath(saved.id) })
    } catch (error) {
      const problem = await readApiError(error)
      if (problem?.code === 'MEETING_TYPE_ID_TAKEN') {
        setErrors({ id: idTaken })
      } else if (problem?.code === 'UNSUPPORTED_MEDIA_TYPE') {
        setResult({ status: 'error', message: 'Не удалось отправить форму.' })
      } else if (problem?.code === 'INVALID_REQUEST') {
        if (problem.field && data.has(problem.field)) {
          setErrors({ [problem.field]: problem.message })
        } else {
          setResult({ status: 'error', message: problem.message })
        }
      } else {
        setResult({ status: 'unknown', meetingType, message: 'Результат создания неизвестен.' })
      }
    } finally {
      setPending(false)
    }
  }

  return (
    <Stack maw={540} mx="auto" mt="xl" gap="lg">
      <Title order={1} className="page-title">
        Новый тип встречи
      </Title>
      <Paper
        className="owner-form"
        component="form"
        noValidate
        onSubmit={createMeetingType}
        onChange={() => setResult(undefined)}
      >
        <Stack>
          <TextInput
            name="id"
            disabled={pending}
            error={errors.id}
            label="Идентификатор"
            required
            description="Часть ссылки для гостя. Например, consultation"
          />
          <TextInput name="name" disabled={pending} error={errors.name} label="Название" required />
          <Textarea
            name="description"
            disabled={pending}
            error={errors.description}
            label="Описание"
            rows={3}
            required
          />
          <TextInput
            name="minutes"
            disabled={pending}
            error={errors.minutes}
            type="number"
            label="Длительность в минутах"
            required
          />
          {result?.status === 'unknown' ? (
            <Button
              type="button"
              loading={pending}
              color="#5144d7"
              onClick={() => refresh(result.meetingType)}
            >
              Обновить типы встреч
            </Button>
          ) : (
            <Button type="submit" loading={pending} size="md" radius="md" color="#5144d7">
              Создать тип встречи
            </Button>
          )}
          {result?.status === 'found' && (
            <Text role="status">
              Ссылка для гостя <Anchor href={result.link}>{result.link}</Anchor>
            </Text>
          )}
          {result && result.status !== 'found' && (
            <Text role="alert" c="red">
              {result.message}
            </Text>
          )}
        </Stack>
      </Paper>
      <UpcomingMeetings />
      <Anchor href="/" ta="center" c="#5144d7">
        К выбору типа встречи
      </Anchor>
    </Stack>
  )
}
