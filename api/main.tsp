import "@typespec/http";
import "@typespec/openapi";

using TypeSpec.Http;
using TypeSpec.OpenAPI;

@service(#{ title: "Calendar API" })
namespace Calendar;

/** Текущее состояние сервиса. */
model HealthResponse {
  status: "ok";
}

/** Проверяет доступность сервиса. */
@route("/api/health")
@get
@operationId("getHealth")
@tag("Health")
op getHealth(): HealthResponse;

/** Тип встречи, который владелец календаря предлагает гостю. */
@extension("additionalProperties", false)
model MeetingType {
  @minLength(1)
  @maxLength(64)
  @pattern("^[a-z0-9]+(-[a-z0-9]+)*$")
  id: string;

  /** От 1 до 100 символов после удаления пробельных символов по краям. */
  @minLength(1)
  name: string;

  /** От 1 до 1000 символов после удаления пробельных символов по краям. */
  @minLength(1)
  description: string;

  @minValue(1)
  @maxValue(540)
  minutes: int32;
}

@error
model ApiError {
  code: "INVALID_REQUEST" | "UNSUPPORTED_MEDIA_TYPE" | "MEETING_TYPE_ID_TAKEN" | "MEETING_TYPE_NOT_FOUND" |
    "OUTSIDE_WINDOW" | "START_NOT_FUTURE" | "OUTSIDE_WORKING_HOURS" | "OFF_GRID" | "SLOT_TAKEN" | "INTERNAL_ERROR";
  message: string;
  field?: string;
}

@error
model Failure<Status extends int32> {
  @statusCode status: Status;
  @body error: ApiError;
}

/** Возвращает типы встреч в порядке создания. */
@route("/api/meeting-types")
@get
@operationId("listMeetingTypes")
@tag("MeetingTypes")
op listMeetingTypes(): MeetingType[] | Failure<500>;

/** Создаёт тип встречи с уникальным идентификатором. */
@route("/api/meeting-types")
@post
@operationId("createMeetingType")
@tag("MeetingTypes")
op createMeetingType(@body meetingType: MeetingType): {
  @statusCode status: 201;
  @body result: MeetingType;
} | Failure<400> | Failure<409> | Failure<415> | Failure<500>;

/** Свободный слот. Начало и окончание передаются в UTC. */
model Slot {
  startsAt: utcDateTime;
  endsAt: utcDateTime;
}

/** Дата по Москве и свободные слоты в порядке начала. */
model Day {
  date: plainDate;
  slots: Slot[];
}

/** Тип встречи и окно записи, начиная с сегодняшнего дня по Москве. */
model Availability {
  meetingType: MeetingType;
  @minItems(14)
  @maxItems(14)
  days: Day[];
}

/** Возвращает календарь свободных слотов выбранного типа встречи. */
@route("/api/meeting-types/{id}/availability")
@get
@operationId("getAvailability")
@tag("MeetingTypes")
op getAvailability(@path id: MeetingType.id): Availability | Failure<400> | Failure<404> | Failure<500>;

/** Выбор гостя. Окончание звонка вычисляет сервер. */
@extension("additionalProperties", false)
model CreateBooking {
  meetingTypeId: MeetingType.id;

  /** Момент по RFC 3339 со смещением или Z, без округления дробной части. */
  @format("date-time")
  @pattern("^[0-9]{4}-[0-9]{2}-[0-9]{2}[Tt][0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?([Zz]|[+-]([01][0-9]|2[0-3]):[0-5][0-9])$")
  @extension("x-go-type", "string")
  startsAt: string;
}

/** Подтверждённая запись. Время передаётся в UTC. */
model Booking {
  @minLength(1)
  id: string;
  meetingTypeId: MeetingType.id;
  ...Slot;
}

/** Проверяет доступность слота и сохраняет запись в календаре. */
@route("/api/bookings")
@post
@operationId("createBooking")
@tag("Bookings")
op createBooking(@body createBooking: CreateBooking): {
  @statusCode status: 201;
  @body result: Booking;
} | Failure<400> | Failure<404> | Failure<409> | Failure<415> | Failure<422> | Failure<500>;

/** Предстоящая встреча со сведениями о типе встречи. */
model UpcomingMeeting {
  ...Booking;
  name: MeetingType.name;
  minutes: MeetingType.minutes;
}

/** Возвращает записи всех типов с началом строго в будущем, ближайшую первой. */
@route("/api/bookings/upcoming")
@get
@operationId("listUpcomingMeetings")
@tag("Bookings")
op listUpcomingMeetings(): UpcomingMeeting[] | Failure<500>;
