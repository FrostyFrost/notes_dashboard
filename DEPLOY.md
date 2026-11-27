# Развёртывание и синхронизация

Рабочее окружение: Windows + WSL (или нативная Linux-машина).
Все команды ниже запускаются **на компьютере пользователя** (с доступом к GitHub),
потому что в среде агента сетевые обращения к github.com заблокированы.

---

## Шаг 0. Что должно быть готово

- Git установлен: `git --version`
- Аккаунт на GitHub (`FrostyFrost`)
- SSH-ключ настроен для GitHub (`ssh -T git@github.com` — приветствие)
  либо HTTPS с GitHub Personal Access Token (PAT)
- Два репозитория:
  - `FrostyFrost/notes_dashboard` — UI (этот репозиторий) — для GitHub Pages
  - `FrostyFrost/notes_data` — **private** — данные (`notes.jsonl`)

---

## Шаг 1. Создать репозитории на GitHub

1. Сначала **данные** (private): Создать репозиторий `notes_data`, **private**, ветка `main`.
   Положите в него `notes.jsonl` (локальная копия sample-notes.jsonl — уже готова в `/artifacts/notes_data/`)
   и файл README.md.
2. Затем **UI** (public, чтобы Pages отдавала публично): `notes_dashboard`, ветка `main`.

> Важно: `notes_data` — это отдельный репозиторий, он не должен содержаться внутри `notes`.
> UI-папка и папка данных — соседние каталоги (или разные машины), как у Канбана:
> `/artifacts/notes-service/` (UI) и `/artifacts/notes_data/` (данные).
> Sample-данные живут только в `notes_data`, в UI-репо их нет.

---

## Шаг 2. Залить UI и данные в GitHub

```bash
cd /path/to/notes_data
git remote -v                    # origin -> git@github.com:FrostyFrost/notes_data.git
git push -u origin main
```

```bash
cd /path/to/notes_dashboard
git remote -v                    # origin -> git@github.com:FrostyFrost/notes_dashboard.git
git status                       # должно быть чисто
git push -u origin main
```

---

## Шаг 3. Включить GitHub Pages

1. Откройте https://github.com/FrostyFrost/notes_dashboard
2. **Settings → Pages**
3. **Source: Deploy from a branch**
4. **Branch: main** / **/ (root)** — сохранить
5. Через минуту сайт будет доступен: https://FrostyFrost.github.io/notes_dashboard/

---

## Шаг 4. Создать PAT для синхронизации данных

1. Откройте https://github.com/settings/tokens
2. **Generate new token → Generate new token (classic)**
3. Note: `notes-sync`, срок: 90 дней или больше
4. Scope: **`repo`** — нужен, чтобы обновлять `notes.jsonl` в `FrostyFrost/notes_data` (private репозиторий)
5. Generate token → **скопируйте значение** (показывается один раз)

Вставьте во вкладку ⚙ → «GitHub PAT» → «Сохранить».

⚠ Токен хранится в localStorage браузера. Не вставляйте его в чаты, не коммитьте в git.

---

## Шаг 5. Первая синхронизация

1. Откройте https://FrostyFrost.github.io/notes_dashboard/ в Chrome/Edge
2. ⚙ → введите PAT и репо `FrostyFrost/notes_data` (по умолчанию уже совпадает) → Сохранить
3. 📁 → выберите файл `notes.jsonl` (локальную копию из клонированного `notes_data`), чтобы изменения автосохранялись в файл
4. ☁⇄ — приложение подтянет свежие заметки из private репозитория (pull), сделает merge и отправит объединённую версию (push)
5. Другой компьютер: тот же сайт → ☁⇄ → подхватит данные

---

## Шаг 6. Ручная проверка (без PAT)

```bash
git clone git@github.com:FrostyFrost/notes_data.git
cd notes_data
git pull
# в приложении: 📁 → выбрать notes.jsonl
# после правок: git add notes.jsonl && git commit -m "sync" && git push
```

---

## Решение проблем

**❌ «Файл не найден на GitHub»** (при ☁⇄)
→ проверьте, что репо существует и `notes.jsonl` лежит в корне ветки `main`

**❌ «Пустое содержимое или пустой ответ»** (при ☁⇄)
→ проверьте токен (⚙) и scope `repo`; создайте свежий PAT

**403 при pull/push**
→ возможно, у репо нехватка прав (private репо требует PAT с `repo` scope)

**Сайть на GitHub Pages не открывается**
→ проверьте, что Pages включён (Settings → Pages) и ветка `main`

---

## Что НЕ нужно

- Не нужно устанавливать Node.js, Python или другие runtime — приложение работает в браузере
- Не нужно запускать сервер — всё клиентское
- Не нужно вручную коммитить `notes.jsonl` — кнопка ☁⇄ делает pull + push через API (нужен PAT)
