# Repository Guidelines

## Устройство проекта

«Календарь звонков» — учебный проект Хекслета. На главной гость выбирает тип встречи и переходит на страницу записи. При разработке бронирования сверяйтесь с [правилами бронирования](README.md#правила-бронирования).

- Сервер на Go запускается из `backend/cmd/server/`. Реализуйте операции методами `*Handler` в `backend/internal/server/`. Функция `server.NewHandler()` подключает сгенерированные маршруты к Chi и проверяет запросы по OpenAPI.
- Компоненты React и Mantine находятся в `frontend/src/`. Настраивайте SDK в `frontend/src/api/client.ts` по примеру `healthApi`. Оставляйте `basePath: ''`, чтобы браузер запрашивал `/api` с адреса страницы. В разработке запросы пересылает Vite.
- Добавляйте npm-зависимости в нужный workspace (`api` или `frontend`) и обновляйте общий `package-lock.json`.

## Запуск и проверка

Выполняйте команды из корня репозитория при запущенном Docker. Для проверок поднимать приложение не требуется.

- `docker compose up --build --watch` запускает разработку с перезагрузкой. Откройте `http://localhost:5173` и проверьте переход по ссылке «Записаться».
- `docker compose run --rm --build frontend npm test --workspace frontend` запускает тесты Vitest.
- `mise run test` запускает тесты Go. Для HTTP-операций пишите тесты `Test…` в файлах `*_test.go`. По примеру [TestHealth](backend/internal/server/health_test.go) запускайте обработчик через `httptest.NewServer` и проверяйте HTTP-статус, тип содержимого и тело ответа.
- `mise run build` проверяет типы TypeScript и собирает сервер и фронтенд.
- Перед завершением запустите `mise run check` или `docker compose run --rm --build -T tools check`. Убедитесь, что прошли проверка генерации, линтеры, форматирование, проверка типов, тесты и обе сборки.

## Изменение API

1. Опишите маршруты и модели в [api/main.tsp](api/main.tsp). Выполните `mise run generate`.
2. Проверьте изменения в `api/openapi.yaml`, `backend/internal/api/generated.go` и `frontend/src/api/generated/`, включая новые файлы SDK. Не редактируйте результаты вручную. Генератор целиком заменяет каталог SDK.
3. Выполните `mise run generate-check` и обновите обработчики и клиентский код. Включайте контракт и результаты генерации в один коммит.

## Стиль и коммиты

Для Go используйте gofmt, для TypeScript — Oxfmt с одинарными кавычками и без точек с запятой. `mise run format` перезаписывает рукописные исходники. Просмотрите изменения перед добавлением в индекс.

Проверьте `git status --short`, `git diff` и `git diff --cached`. Сохраните пользовательские правки. Оставьте [служебный workflow Хекслета](.github/workflows/hexlet-check.yml) без изменений.

Оформляйте коммиты по Conventional Commits с описанием на русском, например `fix(api): исправлен ответ сервера`. В каждом коммите реализации указывайте ссылку на соответствующую задачу GitHub Issues отдельной строкой после пустой строки, например `Refs #12`. Если коммит относится к нескольким задачам, добавьте отдельную строку `Refs #…` для каждой. Номер pull request сам по себе не заменяет ссылку на задачу.

В README описано, [как включить Git-хуки и исправить ошибки проверок](README.md#git-хуки-и-github-actions). При каждом push и открытии pull request GitHub Actions проверяет конфигурацию Compose и запускает полный `check`.

## Agent skills

### Issue tracker

Задачи и спецификации ведём в [GitHub Issues](https://github.com/infectos/ai-for-developers-project-387/issues).
См. [настройки трекера](docs/agents/issue-tracker.md).

### Triage labels

Используем стандартные метки Matt Pocock Skills.
См. [описание меток](docs/agents/triage-labels.md).

### Domain docs

Один предметный контекст. Словарь находится в `GLOSSARY.md`,
архитектурные решения — в `docs/adr/`.
См. [правила работы с документацией](docs/agents/domain.md).
