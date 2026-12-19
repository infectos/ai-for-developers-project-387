# GitHub Issues

Задачи, спецификации и карты решений храним в [GitHub Issues проекта «Календарь звонков»](https://github.com/infectos/ai-for-developers-project-387/issues).

Выполняйте команды из корня репозитория. Если `gh` отсутствует в `PATH`, замените `gh` в командах на `mise exec gh@latest -- gh`. Перед первой публикацией проверьте `gh repo view --json nameWithOwner`. Если выбран другой репозиторий, уточните адрес у пользователя. Рабочий репозиторий — `infectos/ai-for-developers-project-387`.

**PRs as a request surface: no.** Внешние pull request в очередь разбора задач не включаем.

## Операции с задачами

Если скилл просит опубликовать спецификацию или задачу, создайте issue. Для чтения задачи по номеру загрузите также метки и комментарии.

| Действие | Команда |
| --- | --- |
| Создать задачу | `gh issue create --title "Заголовок" --body-file -` (передайте описание через стандартный ввод) |
| Прочитать задачу | `gh issue view <номер> --json number,title,body,labels,comments` |
| Найти открытые задачи по метке | `gh issue list --state open --label <метка> --json number,title,body,labels,comments` |
| Добавить комментарий | `gh issue comment <номер> --body "Текст"` |
| Сменить [метку разбора](triage-labels.md) | `gh issue edit <номер> --remove-label <старая> --add-label <новая>` |
| Закрыть задачу | Сначала опубликуйте пояснение отдельным комментарием, затем выполните `gh issue close <номер>`. |

## Подзадачи и зависимости

- Создавайте подзадачу с флагом `gh issue create --parent <родитель>`. Существующую задачу привяжите командой `gh issue edit <родитель> --add-sub-issue <подзадача>`. Если подзадачи недоступны, начните описание с `Part of #<родитель>`.
- Задавайте зависимости в GitHub через `gh issue create --blocked-by <номер1>,<номер2>` или `gh issue edit <задача> --add-blocked-by <блокирующая-задача>`. Если зависимости недоступны, перечислите их в начале описания в строке `Blocked by: #<номер1>, #<номер2>`.
- Начинайте работу, когда все блокирующие задачи закрыты. Число открытых зависимостей покажет `gh api repos/{owner}/{repo}/issues/<номер> --jq .issue_dependencies_summary.blocked_by`. При текстовом описании зависимостей проверьте состояние каждой задачи из строки `Blocked by`.

## Wayfinding operations

Карта решений для `wayfinder` — одна задача с меткой `wayfinder:map`. Оформите её по шаблону скилла с разделами `Destination`, `Notes`, `Decisions so far`, `Not yet specified` и `Out of scope`.

1. Для каждого вопроса создайте подзадачу карты с одной из меток `wayfinder:research`, `wayfinder:prototype`, `wayfinder:grilling` или `wayfinder:task`. Метки разбора к карте и её вопросам не применяйте.
2. Выберите первый открытый вопрос без исполнителя и открытых зависимостей в порядке карты. Укажите номер карты в переменной `map` и выполните запрос ниже. Если подзадачи недоступны, ведите список вопросов в теле карты и проверяйте их в том же порядке.
3. Первым изменением назначьте вопрос себе через `gh issue edit <номер> --add-assignee @me`.
4. Опубликуйте ответ в комментарии и закройте вопрос. Добавьте в раздел `Decisions so far` карты краткое решение со ссылкой на закрытый вопрос.

```bash
gh api --paginate "repos/{owner}/{repo}/issues/${map}/sub_issues" \
  --jq '.[] | select(.state == "open" and (.assignees | length) == 0 and .issue_dependencies_summary.blocked_by == 0) | "#\(.number) \(.title)"'
```
