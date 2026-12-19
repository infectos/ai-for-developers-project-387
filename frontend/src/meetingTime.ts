import type { Slot } from './api/generated'

export const duration = new Intl.NumberFormat('ru', {
  style: 'unit',
  unit: 'minute',
  unitDisplay: 'long',
})

const meetingDate = new Intl.DateTimeFormat('ru', {
  timeZone: 'Europe/Moscow',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

const time = new Intl.DateTimeFormat('ru', {
  timeZone: 'Europe/Moscow',
  hour: '2-digit',
  minute: '2-digit',
})

export function slotLabel({ startsAt, endsAt }: Slot) {
  return `${time.format(startsAt)}–${time.format(endsAt)} МСК`
}

export function meetingLabel(slot: Slot) {
  return `${meetingDate.format(slot.startsAt)} · ${slotLabel(slot)}`
}
