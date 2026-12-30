import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useWorkspace, detectDevice, MAX_IMPORT_BYTES } from "../data";
import { AtlasMap, Sigil } from "./Signals";
import "./dashboard.css";

type Store = ReturnType<typeof useWorkspace>;
type Data = Store["data"];
type Task = Data["tasks"][number];
type Nav = (s: string) => void;
type Priority = Task["priority"];
type Status = Task["status"];
const statusLabel: Record<Status, string> = {
  todo: "К выполнению",
  doing: "В работе",
  done: "Готово",
};
const priorityLabel: Record<Priority, string> = {
  high: "Высокий",
  normal: "Обычный",
  low: "Низкий",
};
const titleMap: Record<string, [string, string, string]> = {
  overview: ["01", "Сводка", "Рабочая картина станции"],
  tasks: ["02", "Личные задачи", "Очередь и приоритеты"],
  "dot-tasks": ["03", "Задачи Дота", "Этапы, ход работы и препятствия"],
  projects: ["04", "Проекты", "Каталог экспедиций"],
  planner: ["05", "Планировщик", "Календарь контрольных точек"],
  mcp: ["06", "Подключения MCP", "Каталог интеграций"],
  events: ["07", "События", "Хронология действий"],
  chats: ["08", "Чаты", "Индекс доступных сессий"],
  device: ["09", "Устройство", "Локальная диагностика и данные"],
};
const shortDate = (v: string | null | undefined) => {
  if (!v) return "Без срока";
  const d = new Date(v.length === 10 ? v + "T12:00:00" : v);
  return Number.isNaN(+d)
    ? "Дата не задана"
    : d.toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
};
const clean = (s: string) => s.toLocaleLowerCase("ru").trim();
function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="ar-empty">
      <span aria-hidden="true">◇</span>
      {children}
    </div>
  );
}
function Badge({
  children,
  tone = "",
}: {
  children: ReactNode;
  tone?: string;
}) {
  return <span className={"ar-tag " + tone}>{children}</span>;
}
function VHead({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <div className="ar-vhead">
      <h3>{label}</h3>
      {children}
    </div>
  );
}
function Goto({
  to,
  onSection,
  children,
}: {
  to: string;
  onSection: Nav;
  children: ReactNode;
}) {
  return (
    <button className="ar-link" onClick={() => onSection(to)}>
      {children}
      <Sigil kind="arrow" size={13} />
    </button>
  );
}
function Search({
  value,
  set,
  placeholder = "Поиск",
}: {
  value: string;
  set: (s: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="ar-search">
      <Sigil kind="search" size={16} />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        type="search"
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}
/**
 * Only interpolate an actually changed metric. Remember the last real number
 * seen in the overview so a return from Tasks shows the genuine delta rather
 * than an invented count-up from zero. The accessible value never interpolates.
 */
function MetricCounter({
  metric, value, previous,
}: {
  metric: string;
  value: number;
  previous: Map<string, number>;
}) {
  const format = (n: number) => String(n).padStart(2, "0");
  const [shown, setShown] = useState(() =>
    typeof window !== "undefined" &&
    !document.hidden &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? (previous.get(metric) ?? value)
      : value,
  );
  const current = useRef(shown);
  useEffect(() => {
    previous.set(metric, value);
    const from = current.current;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let finished = false;
    const update = (n: number) => {
      if (current.current !== n) {
        current.current = n;
        setShown(n);
      }
    };
    const finish = () => {
      finished = true;
      if (frame) cancelAnimationFrame(frame);
      update(value);
      reduce.removeEventListener("change", guard);
      document.removeEventListener("visibilitychange", guard);
    };
    if (from === value || reduce.matches || document.hidden) {
      finish();
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      if (finished) return;
      if (document.hidden || reduce.matches) {
        finish();
        return;
      }
      const t = Math.min(1, (now - start) / 300);
      const n = Math.round(from + (value - from) * (1 - (1 - t) ** 2));
      update(n);
      if (t < 1) frame = requestAnimationFrame(tick);
      else finish();
    };
    function guard() {
      if (reduce.matches || document.hidden) finish();
    }
    frame = requestAnimationFrame(tick);
    reduce.addEventListener("change", guard);
    document.addEventListener("visibilitychange", guard);
    return () => {
      finished = true;
      if (frame) cancelAnimationFrame(frame);
      reduce.removeEventListener("change", guard);
      document.removeEventListener("visibilitychange", guard);
    };
  }, [metric, value, previous]);

  return <>
    <strong aria-hidden="true" className="ar-counter-visual">{format(shown)}</strong>
    <span className="ar-sr">{format(value)}</span>
  </>;
}

function Summary({ data, onSection, previous }: {
  data: Data; onSection: Nav; previous: Map<string, number>;
}) {
  const active = data.tasks.filter((t) => t.status !== "done"),
    alerts = active
      .slice()
      .sort((a, b) => {
        const w = { high: 0, normal: 1, low: 2 };
        return (
          w[a.priority] - w[b.priority] ||
          (a.due ?? "9999").localeCompare(b.due ?? "9999")
        );
      })
      .slice(0, 3);
  const metrics: [string, string, string, number][] = [
    ["tasks", "tasks", "Личные задачи", active.length],
    [
      "dot-tasks",
      "dot",
      "Задачи Дота",
      data.dotTasks.filter((x) => x.status !== "done").length,
    ],
    ["projects", "projects", "Проекты", data.projects.length],
    ["events", "events", "События", data.events.length],
  ];
  return (
    <>
      <div className="ar-metrics">
        {metrics.map(([key, icon, label, n]) => (
          <button key={key} data-sand-surface="" onClick={() => onSection(key)}>
            <span>
              <Sigil kind={icon} size={17} />
              {label}
            </span>
            <MetricCounter metric={key} value={n} previous={previous} />
            <i aria-hidden="true"><Sigil kind="arrow" size={14} /></i>
          </button>
        ))}
      </div>
      <div className="ar-overview-grid">
        <article className="ar-atlas" data-sand-surface="">
          <AtlasMap />
          <div className="ar-atlas-caption">
            <span className="ar-folio">ATLAS · FIG 01</span>
            <h3>Карта орбит</h3>
          </div>
          <div className="ar-atlas-bottom">
            <span>КАТАЛОГ ЭКСПЕДИЦИЙ</span>
            <Goto to="projects" onSection={onSection}>
              К проектам
            </Goto>
          </div>
        </article>
        <div className="ar-register" data-sand-surface="">
          <VHead label="В фокусе">
            <Goto to="tasks" onSection={onSection}>
              Все задачи
            </Goto>
          </VHead>
          {alerts.length ? (
            alerts.map((t, i) => (
              <div className="ar-focus-row" key={t.id}>
                <small>{String(i + 1).padStart(2, "0")}</small>
                <div>
                  <b>{t.title}</b>
                  <span>{shortDate(t.due)}</span>
                </div>
                <i
                  className={"ar-prio " + t.priority}
                  title={priorityLabel[t.priority]}
                  aria-label={priorityLabel[t.priority] + " приоритет"}
                />
              </div>
            ))
          ) : (
            <Empty>Открытых личных задач нет.</Empty>
          )}
        </div>
      </div>
      <div className="ar-register" data-sand-surface="">
        <VHead label="Последние события">
          <Goto to="events" onSection={onSection}>
            Журнал
          </Goto>
        </VHead>
        {data.events.length ? (
          data.events
            .slice()
            .sort((a, b) => b.at.localeCompare(a.at))
            .slice(0, 3)
            .map((e) => (
              <div key={e.id} className="ar-preview-event">
                <span>{shortDate(e.at)}</span>
                <b>{e.title}</b>
              </div>
            ))
        ) : (
          <Empty>Событий пока нет.</Empty>
        )}
      </div>
    </>
  );
}
function Tasks({ store }: { store: Store }) {
  const { data, addTask, updateTask, removeTask, pending } = store;
  const [q, setQ] = useState(""),
    [filter, setFilter] = useState("all"),
    [editing, setEdit] = useState<string | null>(null),
    [title, setTitle] = useState(""),
    [priority, setPriority] = useState<Priority>("normal"),
    [due, setDue] = useState(""),
    [status, setStatus] = useState<Status>("todo"),
    [askDelete, setDel] = useState<string | null>(null),
    [msg, setMsg] = useState("");
  const formRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing !== null) formRef.current?.focus();
  }, [editing]);
  const begin = (t?: Task) => {
    setEdit(t?.id ?? "");
    setTitle(t?.title ?? "");
    setPriority(t?.priority ?? "normal");
    setDue(t?.due ?? "");
    setStatus(t?.status ?? "todo");
    setDel(null);
    setMsg("");
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || pending) return;
    setMsg("");
    try {
      const fields = {
        title: title.trim(),
        priority,
        due: due || null,
        status,
      };
      if (editing) {
        const result = await updateTask(editing, fields);
        setMsg(
          result === "persisted"
            ? "Изменения сохранены."
            : "Изменения только в этой вкладке. Для сохранения экспортируйте JSON.",
        );
      } else {
        const { durability } = await addTask(fields);
        setMsg(
          durability === "persisted"
            ? "Задача создана. Сохранено в браузере."
            : "Задача создана только в этой вкладке. Для сохранения экспортируйте JSON.",
        );
      }
      setEdit(null);
    } catch (err) {
      if (err instanceof Error && err.name === "PersistenceError")
        setEdit(null);
      setMsg(
        err instanceof Error ? err.message : "Не удалось сохранить задачу.",
      );
    }
  };
  const rows = data.tasks.filter(
    (x) =>
      (filter === "all" || x.status === filter) &&
      clean(x.title).includes(clean(q)),
  );
  return (
    <>
      <div className="ar-tools">
        <Search value={q} set={setQ} placeholder="Найти задачу" />
        <label className="ar-select">
          <span className="ar-sr">Фильтр по статусу</span>
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">Все статусы</option>
            {Object.entries(statusLabel).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button
          className="ar-btn-primary"
          disabled={pending}
          onClick={() => begin()}
        >
          <Sigil kind="plus" size={16} />
          Добавить задачу
        </button>
      </div>
      {editing !== null && (
        <form className="ar-task-form" onSubmit={save}>
          <VHead label={editing ? "Редактирование" : "Новая задача"} />
          <label className="ar-field wide">
            Название задачи
            <input
              ref={formRef}
              disabled={pending}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={160}
              required
              placeholder="Например, проверить орбиту"
            />
          </label>
          <div className="ar-form-row">
            <label className="ar-field">
              Приоритет
              <select
                disabled={pending}
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
              >
                {Object.entries(priorityLabel).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="ar-field">
              Срок
              <input
                type="date"
                disabled={pending}
                value={due}
                onChange={(e) => setDue(e.target.value)}
              />
            </label>
            <label className="ar-field">
              Статус
              <select
                disabled={pending}
                value={status}
                onChange={(e) => setStatus(e.target.value as Status)}
              >
                {Object.entries(statusLabel).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="ar-tools">
            <button className="ar-btn-primary" type="submit" disabled={pending}>
              Сохранить
            </button>
            <button
              type="button"
              className="ar-btn"
              disabled={pending}
              onClick={() => setEdit(null)}
            >
              Отмена
            </button>
          </div>
        </form>
      )}
      {msg && (
        <p role="status" className="ar-note">
          {msg}
        </p>
      )}
      <div className="ar-register" data-sand-surface="">
        <VHead label={"Список задач · " + rows.length} />
        {rows.length ? (
          rows.map((t) => (
            <div className="ar-task-block" key={t.id}>
              <div
                className={"ar-task-row " + (t.status === "done" ? "done" : "")}
              >
                <button
                  className="ar-checkbox"
                  role="checkbox"
                  aria-checked={t.status === "done"}
                  aria-label={"Выполнено: " + t.title}
                  disabled={pending}
                  onClick={async () => {
                    setMsg("");
                    try {
                      const result = await updateTask(t.id, {
                        status: t.status === "done" ? "todo" : "done",
                      });
                      setMsg(
                        result === "persisted"
                          ? "Статус обновлён. Сохранено в браузере."
                          : "Статус изменён только в этой вкладке. Для сохранения экспортируйте JSON.",
                      );
                    } catch (err) {
                      setMsg(
                        err instanceof Error
                          ? err.message
                          : "Не удалось сохранить статус.",
                      );
                    }
                  }}
                >
                  {t.status === "done" && <Sigil kind="check" size={15} />}
                </button>
                <div className="ar-row-main">
                  <b>{t.title}</b>
                  <span>
                    {statusLabel[t.status]} · {shortDate(t.due)}
                  </span>
                </div>
                <Badge tone={t.priority}>{priorityLabel[t.priority]}</Badge>
                <button
                  className="ar-icon-btn"
                  title="Изменить"
                  disabled={pending}
                  aria-label={"Изменить: " + t.title}
                  onClick={() => begin(t)}
                >
                  <Sigil kind="edit" size={16} />
                </button>
                <button
                  className="ar-icon-btn"
                  title="Удалить"
                  disabled={pending}
                  aria-label={"Удалить: " + t.title}
                  onClick={() => {
                    setDel(t.id);
                    setEdit(null);
                  }}
                >
                  <Sigil kind="close" size={15} />
                </button>
              </div>
              {askDelete === t.id && (
                <div
                  className="ar-confirm"
                  role="group"
                  aria-label="Подтверждение удаления"
                >
                  <span>Удалить эту задачу?</span>
                  <button
                    className="ar-btn"
                    disabled={pending}
                    onClick={async () => {
                      setMsg("");
                      try {
                        const result = await removeTask(t.id);
                        setDel(null);
                        setMsg(
                          result === "persisted"
                            ? "Задача удалена. Сохранено в браузере."
                            : "Задача удалена только в этой вкладке. Для сохранения экспортируйте JSON.",
                        );
                      } catch (err) {
                        setDel(null);
                        setMsg(
                          err instanceof Error
                            ? err.message
                            : "Не удалось удалить задачу.",
                        );
                      }
                    }}
                  >
                    Да, удалить
                  </button>
                  <button
                    className="ar-btn"
                    disabled={pending}
                    onClick={() => setDel(null)}
                  >
                    Отмена
                  </button>
                </div>
              )}
            </div>
          ))
        ) : (
          <Empty>
            {q || filter !== "all"
              ? "Совпадений нет. Измени фильтр или запрос."
              : "Задач пока нет. Создай первую."}
          </Empty>
        )}
      </div>
    </>
  );
}

function DotTasks({ data }: { data: Data }) {
  const [q, setQ] = useState("");
  const rows = data.dotTasks.filter((x) =>
    clean(x.title + " " + x.stage).includes(clean(q)),
  );
  return (
    <>
      <div className="ar-tools">
        <Search value={q} set={setQ} placeholder="Найти задачу Дота" />
      </div>
      <div className="ar-register" data-sand-surface="">
        <VHead label="Контроль выполнения" />
        {rows.map((t) => (
          <div key={t.id} className="ar-dot-row">
            <div className="ar-line">
              <b>{t.title}</b>
              <Badge>{statusLabel[t.status]}</Badge>
            </div>
            <div
              className="ar-meter"
              role="progressbar"
              aria-label={t.title}
              aria-valuenow={t.progress}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <i
                style={{ width: Math.max(0, Math.min(100, t.progress)) + "%" }}
              />
            </div>
            <div className="ar-line muted">
              <span>{t.stage}</span>
              <span>{t.progress}%</span>
            </div>
            {t.blocker && <p className="ar-warning">Ожидает: {t.blocker}</p>}
          </div>
        ))}
        {!rows.length && <Empty>Нет подходящих задач.</Empty>}
      </div>
    </>
  );
}
function Projects({ data }: { data: Data }) {
  const [q, setQ] = useState(""),
    [filter, setFilter] = useState("all");
  const names = { active: "Активен", paused: "Пауза", done: "Завершён" };
  const rows = data.projects.filter(
    (p) =>
      (filter === "all" || p.status === filter) &&
      clean(p.title + " " + p.description).includes(clean(q)),
  );
  return (
    <>
      <div className="ar-tools">
        <Search value={q} set={setQ} placeholder="Найти проект" />
        <label className="ar-select">
          <span className="ar-sr">Статус проекта</span>
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">Все проекты</option>
            {Object.entries(names).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="ar-projects">
        {rows.map((p, i) => (
          <article key={p.id} className="ar-project" data-sand-surface="">
            <div className="ar-project-index">
              <Sigil kind="projects" size={23} />
              <span>EXP / {String(i + 1).padStart(2, "0")}</span>
            </div>
            <h3>{p.title}</h3>
            <p>{p.description}</p>
            <div className="ar-project-foot">
              <Badge tone={p.status === "active" ? "green" : ""}>
                {names[p.status]}
              </Badge>
              <small>{p.version}</small>
            </div>
          </article>
        ))}
      </div>
      {!rows.length && <Empty>Проектов не найдено.</Empty>}
    </>
  );
}
const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function Planner({ data }: { data: Data }) {
  const entries = [
    ...data.planner.map((x) => ({
      id: "p:" + x.id,
      title: x.title,
      date: x.date,
      time: x.time,
      kind: "Событие",
    })),
    ...data.tasks
      .filter((x) => x.due)
      .map((x) => ({
        id: "t:" + x.id,
        title: x.title,
        date: x.due!,
        time: null,
        kind: "Срок задачи",
      })),
  ].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.time ?? "").localeCompare(b.time ?? ""),
  );
  const [selected, setSelected] = useState(
      entries[0]?.date ?? dayKey(new Date()),
    ),
    [month, setMonth] = useState(
      () => new Date(selected.slice(0, 7) + "-01T12:00:00"),
    );
  const base = new Date(month.getFullYear(), month.getMonth(), 1, 12),
    offset = (base.getDay() + 6) % 7,
    days = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate(),
    byDay = new Map<string, number>();
  entries.forEach((x) => byDay.set(x.date, (byDay.get(x.date) ?? 0) + 1));
  const advance = (n: number) => {
    const d = new Date(month.getFullYear(), month.getMonth() + n, 1, 12);
    setMonth(d);
    const first = entries.find((x) => x.date.startsWith(dayKey(d).slice(0, 7)));
    setSelected(first?.date ?? dayKey(d));
  };
  const today = () => {
    const d = new Date();
    setMonth(new Date(d.getFullYear(), d.getMonth(), 1, 12));
    setSelected(dayKey(d));
  };
  return (
    <div className="ar-plan-layout">
      <div className="ar-register ar-calendar" data-sand-surface="">
        <VHead
          label={base.toLocaleDateString("ru-RU", {
            month: "long",
            year: "numeric",
          })}
        >
          <div className="ar-calendar-nav">
            <button onClick={() => advance(-1)} aria-label="Предыдущий месяц">
              <Sigil kind="prev" size={16} />
            </button>
            <button onClick={today}>Сегодня</button>
            <button onClick={() => advance(1)} aria-label="Следующий месяц">
              <Sigil kind="next" size={16} />
            </button>
          </div>
        </VHead>
        <div className="ar-cal-grid">
          {["ПН", "ВТ", "СР", "ЧТ", "ПТ", "СБ", "ВС"].map((w) => (
            <span className="ar-week" key={w}>
              {w}
            </span>
          ))}
          {Array.from({ length: offset }, (_, i) => (
            <span className="ar-pad" key={"b" + i} />
          ))}
          {Array.from({ length: days }, (_, i) => {
            const d = new Date(base.getFullYear(), base.getMonth(), i + 1, 12),
              k = dayKey(d);
            return (
              <button
                key={k}
                className={k === selected ? "is-active" : ""}
                aria-label={
                  k + (byDay.has(k) ? ", записей: " + byDay.get(k) : "")
                }
                aria-pressed={k === selected}
                onClick={() => setSelected(k)}
              >
                <span>{i + 1}</span>
                {byDay.has(k) && <i />}
              </button>
            );
          })}
        </div>
      </div>
      <div className="ar-register" data-sand-surface="">
        <VHead label={shortDate(selected)} />
        {entries
          .filter((x) => x.date === selected)
          .map((e) => (
            <div key={e.id} className="ar-agenda">
              <span>{e.time ?? "Весь день"}</span>
              <b>{e.title}</b>
              <small>{e.kind}</small>
            </div>
          ))}
        {!entries.some((x) => x.date === selected) && (
          <Empty>На этот день записей нет.</Empty>
        )}
      </div>
    </div>
  );
}
function Connections({ data }: { data: Data }) {
  const [q, setQ] = useState(""),
    [filter, setFilter] = useState("all");
  const names = {
    available: "Доступен",
    offline: "Отключён",
    unknown: "Неизвестно",
  };
  const rows = data.mcps.filter(
    (m) =>
      (filter === "all" || filter === m.status) &&
      clean(m.title + " " + m.description).includes(clean(q)),
  );
  return (
    <>
      <div className="ar-tools">
        <Search value={q} set={setQ} placeholder="Найти подключение" />
        <label className="ar-select">
          <span className="ar-sr">Доступность</span>
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">Все состояния</option>
            {Object.entries(names).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="ar-register" data-sand-surface="">
        <VHead label="Реестр подключений" />
        {rows.map((m) => (
          <div key={m.id} className="ar-record">
            <div className="ar-symbol">
              <Sigil kind="mcp" />
            </div>
            <div className="ar-row-main">
              <b>{m.title}</b>
              <span>{m.description}</span>
            </div>
            <Badge tone={m.status === "available" ? "green" : ""}>
              {names[m.status]}
            </Badge>
          </div>
        ))}
        {!rows.length && <Empty>Подключений не найдено.</Empty>}
      </div>
      <p className="ar-note">
        Статусы взяты из набора данных, а не из сетевой проверки. Панель не
        отправляет команды сервисам.
      </p>
    </>
  );
}
function Events({ data }: { data: Data }) {
  const [q, setQ] = useState("");
  const rows = data.events
    .slice()
    .filter((e) => clean(e.title + " " + e.detail).includes(clean(q)))
    .sort((a, b) => b.at.localeCompare(a.at));
  return (
    <>
      <div className="ar-tools">
        <Search value={q} set={setQ} placeholder="Найти событие" />
      </div>
      <div className="ar-register" data-sand-surface="">
        <VHead label="Журнал станции" />
        {rows.map((e) => (
          <article key={e.id} className="ar-timeline">
            <time dateTime={e.at}>
              {shortDate(e.at)}
              <small>
                {new Date(e.at).toLocaleTimeString("ru-RU", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </small>
            </time>
            <i aria-hidden="true" />
            <div>
              <h3>{e.title}</h3>
              <p>{e.detail}</p>
            </div>
          </article>
        ))}
        {!rows.length && <Empty>Событий не найдено.</Empty>}
      </div>
    </>
  );
}
function Chats({ data }: { data: Data }) {
  const [q, setQ] = useState(""),
    [expanded, setExpanded] = useState<string | null>(null);
  const rows = data.chats
    .slice()
    .filter((c) => clean(c.title + " " + c.summary).includes(clean(q)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return (
    <>
      <div className="ar-tools">
        <Search value={q} set={setQ} placeholder="Найти сессию" />
      </div>
      <div className="ar-register" data-sand-surface="">
        <VHead label="Архив сессий" />
        {rows.map((c) => (
          <article key={c.id} className="ar-chat">
            <button
              aria-expanded={expanded === c.id}
              onClick={() => setExpanded(expanded === c.id ? null : c.id)}
            >
              <Sigil kind="chats" size={19} />
              <b>{c.title}</b>
              <time dateTime={c.updatedAt}>{shortDate(c.updatedAt)}</time>
              <span aria-hidden="true">{expanded === c.id ? "−" : "+"}</span>
            </button>
            {expanded === c.id && <p>{c.summary}</p>}
          </article>
        ))}
        {!rows.length && <Empty>Сессий пока нет.</Empty>}
      </div>
      <p className="ar-note">
        Это каталог с краткими описаниями. Переписка не загружается, сообщения
        не отправляются.
      </p>
    </>
  );
}
function Device({ store }: { store: Store }) {
  const [info] = useState(detectDevice),
    [msg, setMsg] = useState(""),
    [draft, setDraft] = useState(""),
    [action, setAction] = useState<"import" | "clear" | "reset" | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const items = [
    ["Тип устройства", info.type],
    ["Операционная система", info.os],
    ["Браузер", info.browser],
    ["Модель", info.model || "Браузер не сообщает"],
  ];
  const exportFile = () => {
    try {
      const blob = new Blob([store.exportJson()], { type: "application/json" }),
        url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download = "aurelius-workspace.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setMsg("Подготовлен файл JSON.");
    } catch {
      setMsg("Не удалось экспортировать файл.");
    }
  };
  const run = async () => {
    if (store.pending) return;
    setMsg("");
    try {
      if (action === "import") {
        const result = await store.importJson(draft);
        setMsg(
          result === "persisted"
            ? "Данные импортированы. Сохранено в браузере."
            : "Данные импортированы только в эту вкладку. Для сохранения экспортируйте JSON.",
        );
      }
      if (action === "reset") {
        const result = await store.reset();
        setMsg(
          result === "persisted"
            ? "Демонстрационные данные восстановлены."
            : "Демонстрационные данные восстановлены только в этой вкладке.",
        );
      }
      if (action === "clear") {
        const result = await store.clear();
        setMsg(
          result === "persisted"
            ? "Локальные данные очищены."
            : "Данные очищены только в этой вкладке.",
        );
      }
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Неверный формат файла.");
    }
    setDraft("");
    setAction(null);
  };
  return (
    <>
      <div className="ar-register" data-sand-surface="">
        <VHead label="Паспорт устройства" />
        {items.map(([a, b]) => (
          <div key={a} className="ar-kv">
            <span>{a}</span>
            <b>{b}</b>
          </div>
        ))}
      </div>
      <p className="ar-note">
        Используем только обычные сведения браузера. Мы не вычисляем цифровой
        отпечаток устройства.
      </p>
      <div className="ar-register ar-transfer" data-sand-surface="">
        <VHead label="Личные данные" />
        <p>
          Импорт заменяет содержимое этой панели. Файл остаётся в браузере, но
          локальное хранилище не зашифровано. Другие страницы на том же домене
          GitHub Pages могут иметь к нему доступ. Не импортируй пароли, ключи
          или чувствительные данные.
        </p>
        <div className="ar-tools">
          <button
            className="ar-btn"
            disabled={store.pending}
            onClick={() => file.current?.click()}
          >
            Импорт JSON
          </button>
          <button className="ar-btn" onClick={exportFile}>
            Экспорт JSON
          </button>
          <button
            className="ar-btn"
            disabled={store.pending}
            onClick={() => {
              setAction("reset");
              setMsg("");
            }}
          >
            Вернуть демоданные
          </button>
          <button
            className="ar-btn ar-danger"
            disabled={store.pending}
            onClick={() => {
              setAction("clear");
              setMsg("");
            }}
          >
            Очистить данные
          </button>
        </div>
        <input
          hidden
          type="file"
          accept=".json,application/json"
          ref={file}
          disabled={store.pending}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            if (f.size > MAX_IMPORT_BYTES) {
              setAction(null);
              setDraft("");
              setMsg("Файл превышает лимит 2 МБ.");
              return;
            }
            try {
              const txt = await f.text();
              setDraft(txt);
              setAction("import");
              setMsg("");
            } catch {
              setMsg("Не удалось прочитать файл.");
            }
          }}
        />
        {action && (
          <div
            className="ar-confirm"
            role="group"
            aria-label="Подтверждение замены данных"
          >
            <span>
              {action === "clear"
                ? "Очистить все данные на этом устройстве?"
                : action === "reset"
                  ? "Заменить текущие данные демонстрационными?"
                  : "Заменить текущие данные содержимым файла?"}
            </span>
            <button className="ar-btn" disabled={store.pending} onClick={run}>
              Подтвердить
            </button>
            <button
              className="ar-btn"
              disabled={store.pending}
              onClick={() => {
                setAction(null);
                setDraft("");
              }}
            >
              Отмена
            </button>
          </div>
        )}
        {msg && (
          <p className="ar-note" role="status">
            {msg}
          </p>
        )}
      </div>
    </>
  );
}
export default function Dashboard({
  section,
  onSection,
}: {
  section: string;
  onSection: Nav;
}) {
  const store = useWorkspace(),
    { data, ready, provenance, storage, error, pending } = store;
  const [no, name, sub] = titleMap[section] ?? titleMap.overview;
  const previousMetrics = useRef(new Map<string, number>());
  const content = useRef<HTMLElement>(null);

  // The navigation shell owns full section transitions. Animate only actual
  // card surfaces without moving collision geometry. Native navigation already
  // cross-fades the section, so its cards receive only a staggered rim light.
  // The shell fallback animates the heading; cards use a short opacity fade.
  useEffect(() => {
    const el = content.current;
    if (!ready || !el || document.hidden || !el.animate) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const forced = window.matchMedia("(forced-colors: active)");
    if (reduce.matches || forced.matches) return;
    const native = !!el.closest('[data-route-transition="native"]');
    const animations = Array.from(el.querySelectorAll<HTMLElement>("[data-sand-surface]"))
      .filter((card) => {
        const rect = card.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < window.innerHeight;
      })
      .slice(0, 7)
      .map((card, i) => {
        const rim = getComputedStyle(card).borderTopColor;
        return card.animate(
          native
            ? [{ borderTopColor: "#ffda9d" }, { borderTopColor: rim }]
            : [{ opacity: 0.80 }, { opacity: 1 }],
          {
            duration: 180,
            delay: Math.min(i * 16, 80),
            easing: "ease-out",
            fill: native ? "none" : "backwards",
          },
        );
      });
    const cancel = () => { animations.forEach((animation) => animation.cancel()); };
    const guard = () => { if (document.hidden || reduce.matches || forced.matches) cancel(); };
    reduce.addEventListener("change", guard);
    forced.addEventListener("change", guard);
    document.addEventListener("visibilitychange", guard);
    return () => {
      cancel();
      reduce.removeEventListener("change", guard);
      forced.removeEventListener("change", guard);
      document.removeEventListener("visibilitychange", guard);
    };
  }, [section, ready]);

  return (
    <section className="ar-dash" aria-label={name} ref={content}>
      <div className="ar-page-head">
        <div>
          <p className="ar-folio">
            ОПЕРАТИВНЫЙ АТЛАС <i>/</i> {no}
          </p>
          <h2>{name}</h2>
          <p>{sub}</p>
        </div>
        <div className="ar-source" title="Источник данных">
          <i aria-hidden="true" />
          {provenance === "demo" ? "Демоданные" : "Локальные данные"}
        </div>
      </div>
      {!ready ? (
        <p role="status" className="ar-note">
          Открываем локальное хранилище…
        </p>
      ) : (
        <>
          {pending && (
            <p className="ar-saving" role="status">
              Сохраняем изменения… Не закрывайте страницу.
            </p>
          )}
          {storage === "memory" && !error && (
            <p className="ar-warning">
              Постоянное хранилище недоступно: изменения действуют до закрытия
              страницы.
            </p>
          )}
          {error && (
            <p className="ar-warning" role="status">
              {String(error)}
            </p>
          )}
          {section === "tasks" ? (
            <Tasks store={store} />
          ) : section === "dot-tasks" ? (
            <DotTasks data={data} />
          ) : section === "projects" ? (
            <Projects data={data} />
          ) : section === "planner" ? (
            <Planner data={data} />
          ) : section === "mcp" ? (
            <Connections data={data} />
          ) : section === "events" ? (
            <Events data={data} />
          ) : section === "chats" ? (
            <Chats data={data} />
          ) : section === "device" ? (
            <Device store={store} />
          ) : (
            <Summary data={data} onSection={onSection} previous={previousMetrics.current} />
          )}
        </>
      )}
    </section>
  );
}
