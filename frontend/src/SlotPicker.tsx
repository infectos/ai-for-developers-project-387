import { useState } from 'react'
import { Button, Group, Paper, Stack, Text, Title } from '@mantine/core'
import type { Day, Slot } from './api/generated'
import { slotLabel } from './meetingTime'

// SDK хранит календарную дату как полночь в часовом поясе устройства.
const dayLabel = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' })
const weekday = new Intl.DateTimeFormat('ru', { weekday: 'short' })
const shortDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short' })

type SlotPickerProps = {
  days: Day[]
  pending: boolean
  initialDate?: Date
  onConfirm: (slot: Slot, date: Date) => void
}

export function SlotPicker({ days, initialDate, pending, onConfirm }: SlotPickerProps) {
  const [selectedDay, setSelectedDay] = useState(() =>
    days.find((day) => day.slots.length && day.date.getTime() === initialDate?.getTime()),
  )
  const [selectedSlot, setSelectedSlot] = useState<Slot>()
  const empty = days.every((day) => day.slots.length === 0)
  return (
    <Paper className="slot-picker" w="100%">
      <Stack>
        <Title order={2} size="h3">
          {empty ? 'Даты записи' : 'Выберите дату'}
        </Title>
        <div className="dates">
          {days.map((day) => (
            <button
              type="button"
              key={day.date.getTime()}
              aria-label={dayLabel.format(day.date)}
              aria-pressed={day === selectedDay}
              disabled={pending || !day.slots.length}
              onClick={() => {
                if (day !== selectedDay) setSelectedSlot(undefined)
                setSelectedDay(day)
              }}
            >
              <span>{weekday.format(day.date)}</span>
              {shortDate.format(day.date)}
            </button>
          ))}
        </div>
        {empty && <Text role="status">На ближайшие 14 дней свободного времени нет</Text>}
        {selectedDay && (
          <>
            <Title order={2} size="h3">
              Выберите время на {dayLabel.format(selectedDay.date)}
            </Title>
            <Text role="status" c="#515b73" size="sm">
              Для записи выберите время и подтвердите выбор.
            </Text>
            <div className="slots">
              {selectedDay.slots.map((slot) => (
                <button
                  type="button"
                  key={slot.startsAt.getTime()}
                  aria-pressed={slot === selectedSlot}
                  disabled={pending}
                  onClick={() => setSelectedSlot(slot)}
                >
                  {slotLabel(slot)}
                </button>
              ))}
            </div>
            {selectedSlot && (
              <Group className="confirm-slot" justify="space-between">
                <Text fw={500} role="status">
                  {dayLabel.format(selectedDay.date)} · {slotLabel(selectedSlot)}
                </Text>
                <Button
                  color="#5144d7"
                  size="md"
                  radius="md"
                  loading={pending}
                  onClick={() => onConfirm(selectedSlot, selectedDay.date)}
                >
                  Подтвердить запись
                </Button>
              </Group>
            )}
          </>
        )}
      </Stack>
    </Paper>
  )
}
