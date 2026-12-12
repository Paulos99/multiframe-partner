import { OfferLinkPanel } from './OfferLinkPanel';
import { kpRooms, kpStamp } from './kp/kpStamp';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MoreIcon } from '../icons';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  pointerWithin,
  closestCorners,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  PROJECT_STATUSES,
  PROJECT_STATUS_LABELS,
  canCreateObjects,
  documentLabel,
  roleSeesProjectMoney,
  visibleDocuments,
  documentDisplayKind,
  type JobObject,
  type Project,
  type ProjectInput,
  type ProjectStatus,
  type UserRole,
} from '../../../../packages/shared/partner';
import { formatRub } from './estimate';
import {
  areaSum,
  effectiveProjectStatus,
  formatArea,
  formatProjectDay,
  nextSteps,
  personName,
  problemomerLine,
  projectAssigneeId,
  projectMatches,
  projectRooms,
  panelLabel,
  projectStatusLabel,
  roomTitle,
  readProjectView,
  writeProjectView,
  crewProjectLists,
  PROJECT_DESK_VIEW_EVENT,
  type CrewProjectGroup,
  type ProjectDeskView,
} from './projectDesk';
import type { ProjectTab } from './projectRoute';
import { isDocStale } from './docStale';
import { preliminaryRoomTotal } from './projectSummary';
import { CloseDialog, closeChoiceError, type CloseChoice } from './CloseDialog';
import { projectStageLabel, refusalLine, refusalReasonPlain, roomStageLabel } from './closeOutcome';
import { REFUSAL_COMMENT_MAX, REFUSAL_OTHER_KEY, REFUSAL_REASONS } from '../../../../packages/shared/refusal.js';
import { PHONE_EXAMPLE, phoneStageAllowed } from '../../../../packages/shared/clientPhone.js';
import { PROJECT_LIMITS } from '../../../../packages/shared/schemas.js';
import { ProjectPhotoReports } from './photos/ProjectPhotoReports';
import styles from './ProjectDesk.module.css';
import { CardSection, FactGrid, NextStep, StageTrack, cardStyles as card, type Fact } from './CardParts';
import { PROJECT_STAGES, stageStates } from './cardView';
import pill from '../ui/SlidingPill.module.css';
import { useSlidingPill } from '../ui/useSlidingPill';
import { AnimatedNumber, useFlipReflow, useLift, useStaggerIn } from '../ui/gsapMotion';
import { CityField } from './CityField';
import { loadCities, resolveCity } from './cityCatalog';
import { ProjectVisits } from './calendar/ProjectVisits';
import { CalendarPanel } from './calendar/CalendarPanel';
import type { Visit } from '../../../../packages/shared/calendar.js';

type Person = { id: string; role: UserRole; displayName: string };

const TABS = [
  ['overview', 'Обзор'],
  ['work', 'Комнаты'],
  ['team', 'Команда'],
  ['tasks', 'Задачи'],
  ['reports', 'Отчёты'],
  ['documents', 'Документы'],
  ['settings', 'Настройки'],
] as const;

type TabId = (typeof TABS)[number][0];

type Row = {
  project: Project;
  rooms: JobObject[];
  status: ProjectStatus;
  archived: boolean;
};

export type OnArchiveProject = (project: Project, archived: boolean) => Promise<void> | void;

/** Меню «⋯» карточки/строки проекта: архив и удаление. */
function ProjectActionsMenu({
  menu,
  onClose,
  onArchive,
  onDelete,
}: {
  menu: { project: Project; x: number; y: number };
  onClose: () => void;
  onArchive?: OnArchiveProject;
  onDelete?: (project: Project) => void;
}) {
  const archived = Boolean(menu.project.archivedAt);
  return createPortal(
    <div
      className={styles.menuBackdrop}
      onPointerDown={onClose}
      onContextMenu={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div
        role="menu"
        aria-label={`Действия с проектом «${menu.project.name}»`}
        className={styles.menu}
        style={{
          left: Math.max(8, Math.min(menu.x, window.innerWidth - 208)),
          top: Math.max(8, Math.min(menu.y, window.innerHeight - 110)),
        }}
        onPointerDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
        }}
      >
        {onArchive ? (
          <button
            type="button"
            role="menuitem"
            className={styles.menuItem}
            autoFocus
            onClick={() => {
              const project = menu.project;
              onClose();
              void onArchive(project, !archived);
            }}
          >
            {archived ? 'Вернуть из архива' : 'В архив'}
          </button>
        ) : null}
        {onDelete ? (
          <button
            type="button"
            role="menuitem"
            className={styles.menuDanger}
            autoFocus={!onArchive}
            onClick={() => {
              const project = menu.project;
              onClose();
              onDelete(project);
            }}
          >
            Удалить проект…
          </button>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

function MenuButton({ project, onMenu }: { project: Project; onMenu: (x: number, y: number) => void }) {
  return (
    <button
      type="button"
      className={styles.cardMenu}
      aria-label={`Действия с проектом «${project.name}»`}
      aria-haspopup="menu"
      onPointerDown={(event) => event.stopPropagation()}
      onTouchStart={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        const box = event.currentTarget.getBoundingClientRect();
        onMenu(box.right - 200, box.bottom + 4);
      }}
    >
      <MoreIcon size={18} />
    </button>
  );
}

export type DocAction = 'open' | 'download' | 'share' | 'rebuild';
/** Собрать или пересобрать коммерческое предложение по комнатам проекта. */
export type OnBuildKp = (project: Project, rooms: JobObject[]) => Promise<void>;

export type OnDocAction = (room: JobObject, doc: NonNullable<JobObject['documents']>[number], action: DocAction) => Promise<void>;

export function ProjectDesk({
  projects,
  rooms,
  role,
  staff,
  actor,
  query,
  page,
  onOpenProject,
  onDesk,
  onTab,
  onSave,
  onMoveStatus,
  onOpenRoom,
  onAddRoom,
  onDeleteProject,
  onDocAction,
  onArchiveProject,
  onBuildKp,
  onOpenVisit,
  onDeskViewChange,
}: {
  projects: Project[];
  rooms: JobObject[];
  role: UserRole;
  staff: Person[];
  actor?: Person;
  query: string;
  page: { projectId: string; tab: ProjectTab } | null;
  onOpenProject: (id: string) => void;
  onDesk: () => void;
  onTab: (tab: ProjectTab) => void;
  onSave: (id: string, input: ProjectInput) => Promise<Project>;
  /** Только для ролей, которые меняют стадию проекта. Без него карточки на доске не перетаскиваются. */
  onMoveStatus?: (id: string, status: ProjectStatus, refusal?: CloseChoice) => Promise<void>;
  onOpenRoom: (room: JobObject) => void;
  onAddRoom?: (projectId: string, roomName: string) => Promise<void>;
  onDeleteProject?: (project: Project) => void;
  onDocAction?: OnDocAction;
  onArchiveProject?: OnArchiveProject;
  onBuildKp?: OnBuildKp;
  /** Открыть проект или комнату из выезда в календаре. */
  onOpenVisit?: (visit: Visit) => void;
  /** Сообщить родителю о выбранном виде (скрыть поиск над календарём). */
  onDeskViewChange?: (view: ProjectDeskView) => void;
}) {
  const [view, setView] = useState<ProjectDeskView>(() =>
    readProjectView(typeof localStorage === 'undefined' ? null : localStorage),
  );
  const [archive, setArchive] = useState(false);
  const seesMoney = roleSeesProjectMoney(role);
  const canEdit = canCreateObjects(role);
  const archiveCount = projects.filter((project) => project.archivedAt).length;

  const rows = useMemo<Row[]>(
    () =>
      projects
        .map((project) => {
          const own = projectRooms(project, rooms);
          return {
            project,
            rooms: own,
            status: effectiveProjectStatus(project, own),
            archived: Boolean(project.archivedAt),
          };
        })
        .filter((row) => row.archived === archive)
        .filter((row) => projectMatches(row.project, row.rooms, query)),
    [projects, rooms, archive, query],
  );

  const open = useMemo(() => {
    if (!page) return null;
    const visible = rows.find((row) => row.project.id === page.projectId);
    if (visible) return visible;
    const project = projects.find((item) => item.id === page.projectId);
    if (!project) return null;
    const own = projectRooms(project, rooms);
    return {
      project,
      rooms: own,
      status: effectiveProjectStatus(project, own),
      archived: Boolean(project.archivedAt),
    };
  }, [page, rows, projects, rooms]);

  function choose(next: ProjectDeskView) {
    setView(next);
    writeProjectView(typeof localStorage === 'undefined' ? null : localStorage, next);
    onDeskViewChange?.(next);
  }

  useEffect(() => {
    onDeskViewChange?.(view);
  }, [view, onDeskViewChange]);

  useEffect(() => {
    const onExternal = (event: Event) => {
      const detail = (event as CustomEvent<ProjectDeskView>).detail;
      if (detail === 'kanban' || detail === 'calendar' || detail === 'list') {
        setView(detail);
        onDeskViewChange?.(detail);
      }
    };
    window.addEventListener(PROJECT_DESK_VIEW_EVENT, onExternal);
    return () => window.removeEventListener(PROJECT_DESK_VIEW_EVENT, onExternal);
  }, [onDeskViewChange]);

  if (page) {
    if (!open) {
      return (
        <section className={styles.page} aria-label="Проект">
          <p className={styles.empty}>Проект не найден или вам его не назначили.</p>
          <button type="button" className={styles.ghost} onClick={onDesk}>
            К проектам
          </button>
        </section>
      );
    }
    return (
      <ProjectPage
        row={open}
        staff={staff}
        actor={actor}
        seesMoney={seesMoney}
        canEdit={canEdit}
        tab={page.tab}
        onTab={onTab}
        onDesk={onDesk}
        onSave={onSave}
        onOpenRoom={onOpenRoom}
        onAddRoom={onAddRoom}
        onDeleteProject={onDeleteProject}
        onDocAction={onDocAction}
        onBuildKp={onBuildKp}
      />
    );
  }

  const field = role === 'crew' || role === 'measurer';
  const fieldModes: ProjectDeskView[] = ['calendar', 'list'];
  const fieldView: ProjectDeskView = fieldModes.includes(view) ? view : 'list';

  if (field) {
    return (
      <section className={styles.desk} aria-label="Список проектов">
        <div className={styles.bar}>
          {fieldView === 'calendar' ? (
            <span className={styles.lead} aria-hidden="true" />
          ) : (
            <p className={styles.lead}>
              {role === 'measurer'
                ? 'Комнаты, которые нужно замерить: адрес, площадь и статус.'
                : 'Ваши комнаты: адрес, площадь, панели и статус.'}
            </p>
          )}
          <div className={styles.tools}>
            <ViewSwitch view={fieldView} onChoose={choose} modes={fieldModes} />
          </div>
        </div>
        {fieldView === 'calendar' ? (
          <CalendarPanel onOpenVisit={onOpenVisit} embedded />
        ) : (
          <AssignedJobs role={role} projects={projects} rooms={rooms} query={query} seesMoney={seesMoney} onOpenRoom={onOpenRoom} bare />
        )}
      </section>
    );
  }

  return (
    <section className={styles.desk} aria-label="Список проектов">
      <div className={styles.bar}>
        {view === 'calendar' ? (
          <span className={styles.lead} aria-hidden="true" />
        ) : (
          <p className={styles.lead}>Клиент, адрес и стадия. Комнаты открываются внутри карточки.</p>
        )}
        <div className={styles.tools}>
          <ViewSwitch view={view} onChoose={choose} modes={['kanban', 'calendar', 'list']} />
          {view !== 'calendar' ? (
            <button type="button" className={styles.quiet} aria-pressed={archive} onClick={() => setArchive((value) => !value)}>
              Архив{archiveCount ? `: ${archiveCount}` : ''}
            </button>
          ) : null}
        </div>
      </div>
      {view === 'calendar' ? (
        <CalendarPanel onOpenVisit={onOpenVisit} embedded />
      ) : !rows.length ? (
        <p className={styles.empty}>
          {query ? 'По этому запросу проектов нет.' : archive ? 'В архиве пусто.' : 'Пока нет проектов. Новый проект создаётся вместе с первой комнатой.'}
        </p>
      ) : view === 'list' ? (
        <ProjectTable rows={rows} seesMoney={seesMoney} onOpen={onOpenProject} onArchive={onArchiveProject} onDelete={onDeleteProject} />
      ) : (
        <ProjectBoard rows={rows} seesMoney={seesMoney} onOpen={onOpenProject} onMoveStatus={onMoveStatus} onDelete={onDeleteProject} onArchive={onArchiveProject} />
      )}
    </section>
  );
}

const VIEW_LABELS: Record<ProjectDeskView, string> = {
  kanban: 'Канбан',
  calendar: 'Календарь',
  list: 'Список',
};

/** Переключатель «Канбан / Календарь / Список»: выбранный пункт подсвечивает плавно переезжающая подложка. */
function ViewSwitch({
  view,
  onChoose,
  modes,
}: {
  view: ProjectDeskView;
  onChoose: (next: ProjectDeskView) => void;
  modes: ProjectDeskView[];
}) {
  const active = modes.includes(view) ? view : modes[0];
  const { boxRef, pillRef } = useSlidingPill(active, modes.join('|'));
  return (
    <div className={styles.switch} role="group" aria-label="Вид проектов" ref={boxRef}>
      <span ref={pillRef} className={`${pill.pill} ${styles.switchPill}`} aria-hidden="true" />
      {modes.map((mode) => (
        <button key={mode} type="button" aria-pressed={active === mode} onClick={() => onChoose(mode)}>
          {VIEW_LABELS[mode]}
        </button>
      ))}
    </div>
  );
}

/** Простой список назначенных комнат для бригады и замерщика: без канбана, без перетаскивания и удаления. */
function AssignedJobs({
  role,
  projects,
  rooms,
  query,
  seesMoney,
  onOpenRoom,
  bare,
}: {
  role: 'crew' | 'measurer';
  projects: Project[];
  rooms: JobObject[];
  query: string;
  seesMoney: boolean;
  onOpenRoom: (room: JobObject) => void;
  /** Без своей оболочки: заголовок и переключатель вида снаружи. */
  bare?: boolean;
}) {
  const { active, done } = useMemo(() => crewProjectLists(projects, rooms, query, role), [projects, rooms, query, role]);
  const body = !active.length && !done.length ? (
    <p className={styles.empty}>
      {query ? 'По этому запросу проектов нет.' : 'Пока нет назначенных комнат.'}
    </p>
  ) : (
    <>
      {active.length ? (
        <div className={styles.crewList}>
          {active.map((group) => (
            <CrewProject key={group.project.id} group={group} role={role} seesMoney={seesMoney} onOpenRoom={onOpenRoom} />
          ))}
        </div>
      ) : (
        <p className={styles.empty}>{role === 'measurer' ? 'Комнат без замера нет.' : 'Незакрытых комнат нет.'}</p>
      )}
      {done.length ? (
        <details className={styles.done}>
          <summary>Готовые · {done.length}</summary>
          <div className={styles.crewList}>
            {done.map((group) => (
              <CrewProject key={group.project.id} group={group} role={role} seesMoney={seesMoney} onOpenRoom={onOpenRoom} />
            ))}
          </div>
        </details>
      ) : null}
    </>
  );
  if (bare) return body;
  return (
    <section className={styles.desk} aria-label="Список проектов">
      <p className={styles.lead}>
        {role === 'measurer' ? 'Комнаты, которые нужно замерить: адрес, площадь и статус.' : 'Ваши комнаты: адрес, площадь, панели и статус.'}
      </p>
      {body}
    </section>
  );
}

function roomPlace(project: Project, room: JobObject): string {
  const address = room.address?.trim() || project.address?.trim();
  const city = room.city?.trim() || project.city?.trim();
  return [address, city].filter(Boolean).join(', ') || 'Адрес не заполнен';
}

function CrewProject({
  group,
  role,
  seesMoney,
  onOpenRoom,
}: {
  group: CrewProjectGroup;
  role: 'crew' | 'measurer';
  seesMoney: boolean;
  onOpenRoom: (room: JobObject) => void;
}) {
  const { project, rooms } = group;
  return (
    <article className={styles.crewProject} data-project-id={project.id}>
      <h3>{project.name || project.clientName || 'Проект'}</h3>
      <div className={styles.rooms}>
        {rooms.map((room) => {
          const title = roomTitle(room);
          const place = roomPlace(project, room);
          const total = seesMoney ? room.estimate?.totalCost : undefined;
          const facts = [
            room.room?.areaM2 != null ? formatArea(room.room.areaM2) : 'Площадь не указана',
            role === 'crew' ? panelLabel(room.estimate?.panels) : null,
            typeof total === 'number' ? formatRub(total) : null,
            roomStageLabel(room),
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <button
              key={room.id}
              type="button"
              className={styles.roomBtn}
              aria-label={`${title}, ${place}, ${facts}`}
              onClick={() => onOpenRoom(room)}
            >
              <span>
                <strong>{title}</strong>
                <span>{place}</span>
                <span>{facts}</span>
              </span>
            </button>
          );
        })}
      </div>
    </article>
  );
}

function ProjectTable({
  rows,
  seesMoney,
  onOpen,
  onArchive,
  onDelete,
}: {
  rows: Row[];
  seesMoney: boolean;
  onOpen: (id: string) => void;
  onArchive?: OnArchiveProject;
  onDelete?: (project: Project) => void;
}) {
  const [menu, setMenu] = useState<{ project: Project; x: number; y: number } | null>(null);
  const hasMenu = Boolean(onArchive || onDelete);
  return (
    <div className={styles.scroller}>
      {menu ? <ProjectActionsMenu menu={menu} onClose={() => setMenu(null)} onArchive={onArchive} onDelete={onDelete} /> : null}
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Проект</th>
            <th>Клиент</th>
            <th>Адрес</th>
            <th>Статус</th>
            <th>Комнаты</th>
            <th>Площадь</th>
            {seesMoney ? <th>Сумма</th> : null}
            <th>Срок</th>
            {hasMenu ? <th aria-label="Действия" /> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const area = areaSum(row.rooms);
            const money = preliminaryRoomTotal(row.rooms);
            return (
              <tr key={row.project.id} data-project-id={row.project.id} onClick={() => onOpen(row.project.id)}>
                <td>
                  <button type="button" className={styles.row} onClick={() => onOpen(row.project.id)}>
                    {row.project.name}
                  </button>
                </td>
                <td className={styles.cell}>{row.project.clientName || '—'}</td>
                <td className={styles.cell}>{row.project.address || 'Адрес не заполнен'}</td>
                <td className={styles.cell}>{projectStageLabel(row.project, row.status)}</td>
                <td className={styles.cell}>{row.rooms.length}</td>
                <td className={styles.cell}>{area.known ? formatArea(area.total) : '—'}</td>
                {seesMoney ? (
                  <td className={styles.cell}>{money.calculated ? formatRub(money.total) : 'Нет расчёта'}</td>
                ) : null}
                <td className={styles.cell}>{formatProjectDay(row.project.dueAt)}</td>
                {hasMenu ? (
                  <td className={styles.menuCell} onClick={(event) => event.stopPropagation()}>
                    <MenuButton project={row.project} onMenu={(x, y) => setMenu({ project: row.project, x, y })} />
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const boardCollision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : closestCorners(args);
};

// Прокрутка доски у края при переносе. Стандартная скорость библиотеки (10 px за 5 мс) на экране 390 px
// проносила доску мимо нужной колонки за четверть секунды. Здесь около 200 px в секунду у самого края.
const BOARD_AUTOSCROLL = { acceleration: 2, interval: 10, threshold: { x: 0.18, y: 0.2 } };

const BOARD_TEXT = {
  screenReaderInstructions: {
    draggable:
      'Проект можно перетащить мышью или пальцем. С клавиатуры: Alt и стрелка влево или вправо переносят проект на соседнюю стадию.',
  },
  announcements: {
    onDragStart: () => 'Проект взят для переноса',
    onDragOver: ({ over }: { over: { id: string | number } | null }) =>
      over ? `Стадия «${projectStatusLabel(over.id as ProjectStatus)}»` : 'Вне доски',
    onDragEnd: ({ over }: { over: { id: string | number } | null }) =>
      over ? `Проект перенесён в «${projectStatusLabel(over.id as ProjectStatus)}»` : 'Перенос отменён',
    onDragCancel: () => 'Перенос отменён',
  },
};

function BoardColumn({ status, count, active, children }: { status: ProjectStatus; count: number; active: boolean; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: status, disabled: !active });
  return (
    <section
      ref={setNodeRef}
      className={`${styles.column} ${active && isOver ? styles.columnOver : ''}`}
      data-project-stage={status}
      aria-label={projectStatusLabel(status)}
    >
      <div className={styles.columnHead}>
        <h3>{projectStatusLabel(status)}</h3>
        <AnimatedNumber className={styles.count} value={count} duration={0.4} pop />
      </div>
      {children}
    </section>
  );
}

function BoardCard({
  row,
  seesMoney,
  draggable,
  saving,
  onOpen,
  onStep,
  onMenu,
}: {
  row: Row;
  seesMoney: boolean;
  draggable: boolean;
  saving: boolean;
  onOpen: (id: string) => void;
  onStep: (id: string, direction: number) => void;
  /** Только для ролей, которым можно удалять проекты. */
  onMenu?: (x: number, y: number) => void;
}) {
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: row.project.id,
    disabled: !draggable || saving,
  });
  const area = areaSum(row.rooms);
  const money = preliminaryRoomTotal(row.rooms);
  return (
    <div className={styles.cardWrap} data-flip-id={row.project.id}>
    <button
      ref={setNodeRef}
      {...(draggable ? attributes : {})}
      {...(draggable && !saving ? listeners : {})}
      // Касание обрабатывает TouchSensor (долгое нажатие), чтобы короткий жест прокручивал доску, а не переносил карточку.
      onPointerDown={(event) => {
        if (event.pointerType !== 'touch') listeners?.onPointerDown?.(event);
      }}
      type="button"
      className={`${styles.card} ${draggable ? styles.cardDraggable : ''} ${isDragging ? styles.cardSource : ''}`}
      data-project-id={row.project.id}
      data-saving={saving || undefined}
      aria-roledescription={draggable ? 'карточка проекта' : undefined}
      onKeyDown={(event) => {
        if (draggable && event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
          event.preventDefault();
          onStep(row.project.id, event.key === 'ArrowRight' ? 1 : -1);
        }
      }}
      onClick={() => {
        if (!isDragging) onOpen(row.project.id);
      }}
      onContextMenu={
        onMenu
          ? (event) => {
              event.preventDefault();
              onMenu(event.clientX, event.clientY);
            }
          : undefined
      }
    >
      <strong>{row.project.name}</strong>
      <span>{[row.project.clientName, row.project.address].filter(Boolean).join(' · ') || 'Адрес не заполнен'}</span>
      <span>
        {row.rooms.length} пом.
        {area.known ? ` · ${formatArea(area.total)}` : ''}
        {seesMoney && money.calculated ? ` · ${formatRub(money.total)}` : ''}
      </span>
      {row.status === 'done' ? (
        <span
          className={`${styles.outcome} ${row.project.refusal ? styles.outcomeRefused : styles.outcomeDone}`}
          data-outcome={row.project.refusal ? 'refused' : 'completed'}
        >
          {projectStageLabel(row.project, row.status)}
          {row.project.refusal ? ` · ${refusalReasonPlain(row.project.refusal.reasonKey)}` : ''}
        </span>
      ) : null}
    </button>
    {onMenu && !isDragging ? (
      <button
        type="button"
        className={styles.cardMenu}
        aria-label={`Действия с проектом «${row.project.name}»`}
        aria-haspopup="menu"
        // Ни перенос, ни открытие проекта не должны срабатывать от этой кнопки.
        onPointerDown={(event) => event.stopPropagation()}
        onTouchStart={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          const box = event.currentTarget.getBoundingClientRect();
          onMenu(box.right, box.bottom + 4);
        }}
      >
        <MoreIcon size={18} />
      </button>
    ) : null}
    </div>
  );
}

/** Карточка в руке: плавно «поднимается» (масштаб, лёгкий наклон, тень). */
function LiftedCard({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLift(ref);
  return (
    <div ref={ref} className={`${styles.card} ${styles.cardOverlay}`} data-project-overlay>
      {children}
    </div>
  );
}

function ProjectBoard({
  rows,
  seesMoney,
  onOpen,
  onMoveStatus,
  onDelete,
  onArchive,
}: {
  rows: Row[];
  seesMoney: boolean;
  onOpen: (id: string) => void;
  onMoveStatus?: (id: string, status: ProjectStatus, refusal?: CloseChoice) => Promise<void>;
  onDelete?: (project: Project) => void;
  onArchive?: OnArchiveProject;
}) {
  const [closing, setClosing] = useState<{ id: string; name: string } | null>(null);
  const movable = Boolean(onMoveStatus);
  const [menu, setMenu] = useState<{ project: Project; x: number; y: number } | null>(null);
  // Показываем карточку на новой стадии сразу, пока проект сохраняется. При ошибке возвращаем назад.
  const [moved, setMoved] = useState<Record<string, ProjectStatus>>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  // Последняя точка указателя. Быстрый жест даёт два-три события движения, и dnd-kit к отпусканию
  // ещё не успевает определить колонку под курсором. Тогда стадию берём по этой точке.
  const lastPoint = useRef<{ x: number; y: number } | null>(null);
  // Жест мышью: откуда начали и довёл ли его до конца dnd-kit.
  const gesture = useRef<{ id: string; x: number; y: number; settled: boolean; ended: boolean } | null>(null);
  const moveRef = useRef<(id: string, target: ProjectStatus) => void>(() => undefined);
  const boardRef = useRef<HTMLDivElement>(null);
  // Откуда отпустили карточку: она «садится» с места падения, а не едет из старой колонки.
  const dropRef = useRef<{ id: string; rect: DOMRect; at: number } | null>(null);
  useEffect(() => {
    if (!movable) return;
    const remember = (event: PointerEvent | TouchEvent) => {
      const point = 'touches' in event ? event.touches[0] || event.changedTouches[0] : event;
      if (point) lastPoint.current = { x: point.clientX, y: point.clientY };
    };
    const down = (event: PointerEvent) => {
      remember(event);
      const card = event.pointerType === 'touch' || event.button !== 0 ? null : (event.target as Element | null)?.closest('[data-project-id]');
      const id = card?.getAttribute('data-project-id');
      gesture.current = id ? { id, x: event.clientX, y: event.clientY, settled: false, ended: false } : null;
    };
    const up = (event: PointerEvent) => {
      remember(event);
      const g = gesture.current;
      if (!g || g.ended) return;
      g.ended = true;
      if (Math.hypot(event.clientX - g.x, event.clientY - g.y) < 5) return;
      // После переноса мышью щелчок не должен открывать проект.
      const stop = (click: Event) => {
        click.stopPropagation();
        click.preventDefault();
      };
      window.addEventListener('click', stop, true);
      window.setTimeout(() => window.removeEventListener('click', stop, true), 120);
      // Очень быстрый жест (нажал, дёрнул, отпустил за пару миллисекунд): dnd-kit не успевает
      // начать перенос и молча его теряет. Если он не сообщил об итоге, переносим сами.
      window.setTimeout(() => {
        if (g.settled) return;
        g.settled = true;
        const stage = stageAtPointer();
        if (stage) moveRef.current(g.id, stage);
      }, 80);
    };
    const names = ['pointermove', 'pointerup', 'touchstart', 'touchmove', 'touchend'] as const;
    for (const name of names) window.addEventListener(name, remember as EventListener, true);
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    return () => {
      for (const name of names) window.removeEventListener(name, remember as EventListener, true);
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
    };
  }, [movable]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
  );
  const shown = rows.map((row) => (moved[row.project.id] ? { ...row, status: moved[row.project.id] } : row));
  const activeRow = activeId ? shown.find((row) => row.project.id === activeId) : undefined;
  // Колонки и карточки появляются со ступенькой при открытии вида; перестановки идут через Flip.
  useStaggerIn(boardRef, '[data-project-stage]', 'enter', { y: 16, stagger: 0.06, duration: 0.5 });
  useStaggerIn(boardRef, '[data-flip-id]', 'enter', { y: 12, stagger: 0.03, duration: 0.45, delay: 0.12 });
  useFlipReflow(boardRef, shown.map((row) => `${row.project.id}:${row.status}`).join('|'), Boolean(activeId), dropRef);

  function stageAtPointer(): ProjectStatus | null {
    const point = lastPoint.current;
    if (!point || typeof document === 'undefined') return null;
    for (const el of document.elementsFromPoint(point.x, point.y)) {
      const stage = el.closest('[data-project-stage]')?.getAttribute('data-project-stage');
      if (stage && (PROJECT_STATUSES as readonly string[]).includes(stage)) return stage as ProjectStatus;
    }
    return null;
  }

  function end({ active, over, activatorEvent }: DragEndEvent) {
    setActiveId(null);
    const byKeyboard = activatorEvent instanceof KeyboardEvent;
    if (gesture.current) gesture.current.settled = true;
    const target = (byKeyboard ? null : stageAtPointer()) ?? (over ? (over.id as ProjectStatus) : null);
    if (target) {
      const overlay = typeof document === 'undefined' ? null : document.querySelector('[data-project-overlay]');
      const current = shown.find((row) => row.project.id === String(active.id));
      if (overlay && current && current.status !== target) {
        dropRef.current = { id: String(active.id), rect: overlay.getBoundingClientRect(), at: Date.now() };
      }
      void move(String(active.id), target);
    }
  }

  function step(id: string, direction: number) {
    const row = shown.find((item) => item.project.id === id);
    const target = row ? PROJECT_STATUSES[PROJECT_STATUSES.indexOf(row.status) + direction] : undefined;
    if (target) void move(id, target);
  }

  moveRef.current = (id, target) => void move(id, target);

  async function move(id: string, target: ProjectStatus, choice?: CloseChoice) {
    const row = shown.find((item) => item.project.id === id);
    if (!onMoveStatus || !row || !PROJECT_STATUSES.includes(target) || row.status === target || busy.current) return;
    if (target === 'done' && choice === undefined) {
      // Закрытие проекта: сначала «Завершён» или «Отказ», потом перенос.
      setClosing({ id, name: row.project.name });
      return;
    }
    busy.current = true;
    setError(null);
    setMoved((value) => ({ ...value, [id]: target }));
    try {
      await onMoveStatus(id, target, choice);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Не удалось сохранить стадию. Проект возвращён назад.');
    } finally {
      busy.current = false;
      setMoved((value) => {
        const next = { ...value };
        delete next[id];
        return next;
      });
    }
  }

  const closeDialog = closing ? (
    <CloseDialog
      subject="project"
      name={closing.name}
      onCancel={() => setClosing(null)}
      onConfirm={async (choice) => {
        const pending = closing;
        setClosing(null);
        await move(pending.id, 'done', choice);
      }}
    />
  ) : null;

  const board = (
    <div className={styles.board} ref={boardRef}>
      {PROJECT_STATUSES.map((status) => {
        const column = shown.filter((row) => row.status === status);
        return (
          <BoardColumn key={status} status={status} count={column.length} active={movable}>
            <div className={styles.cards}>
              {column.map((row) => (
                <BoardCard
                  key={row.project.id}
                  row={row}
                  seesMoney={seesMoney}
                  draggable={movable}
                  saving={Boolean(moved[row.project.id])}
                  onOpen={onOpen}
                  onStep={step}
                  onMenu={onDelete || onArchive ? (x, y) => setMenu({ project: row.project, x, y }) : undefined}
                />
              ))}
              {!column.length ? <p className={styles.empty}>Пока пусто</p> : null}
            </div>
          </BoardColumn>
        );
      })}
    </div>
  );

  const menuView = menu ? (
    <ProjectActionsMenu menu={menu} onClose={() => setMenu(null)} onArchive={onArchive} onDelete={onDelete} />
  ) : null;

  if (!movable) {
    return (
      <>
        {board}
        {menuView}
      </>
    );
  }
  return (
    <>
      {menuView}
      {closeDialog}
      {error ? (
        <p className={styles.boardError} role="alert">
          {error}
        </p>
      ) : null}
      <DndContext
        sensors={sensors}
        autoScroll={BOARD_AUTOSCROLL}
        collisionDetection={boardCollision}
        accessibility={BOARD_TEXT}
        onDragStart={({ active }) => {
          setError(null);
          setActiveId(String(active.id));
        }}
        onDragEnd={end}
        onDragCancel={() => {
          if (gesture.current) gesture.current.settled = true;
          setActiveId(null);
        }}
      >
        {board}
        {createPortal(
          <DragOverlay dropAnimation={null}>
            {activeRow ? (
              <LiftedCard>
                <strong>{activeRow.project.name}</strong>
                <span>{[activeRow.project.clientName, activeRow.project.address].filter(Boolean).join(' · ') || 'Адрес не заполнен'}</span>
              </LiftedCard>
            ) : null}
          </DragOverlay>,
          document.body,
        )}
      </DndContext>
    </>
  );
}

function ProjectPage({
  row,
  staff,
  actor,
  seesMoney,
  canEdit,
  tab,
  onTab,
  onDesk,
  onSave,
  onOpenRoom,
  onAddRoom,
  onDeleteProject,
  onDocAction,
  onBuildKp,
}: {
  row: Row;
  staff: Person[];
  actor?: Person;
  seesMoney: boolean;
  canEdit: boolean;
  tab: TabId;
  onTab: (tab: TabId) => void;
  onDesk: () => void;
  onSave: (id: string, input: ProjectInput) => Promise<Project>;
  onOpenRoom: (room: JobObject) => void;
  onAddRoom?: (projectId: string, roomName: string) => Promise<void>;
  onDeleteProject?: (project: Project) => void;
  onDocAction?: OnDocAction;
  onBuildKp?: OnBuildKp;
}) {
  const { boxRef: tabsRef, pillRef: tabsPillRef } = useSlidingPill(tab);
  const people = actor && !staff.some((person) => person.id === actor.id) ? [actor, ...staff] : staff;
  const { project, rooms, status } = row;
  const area = areaSum(rooms);
  const money = preliminaryRoomTotal(rooms);
  const steps = nextSteps(rooms);

  return (
    <section className={styles.page} aria-label="Проект">
      <nav className={styles.crumbs} aria-label="Путь">
        <button type="button" onClick={onDesk}>
          Проекты
        </button>
        <span aria-hidden="true">/</span>
        <span>{project.name}</span>
      </nav>
      <header className={card.hero} data-project-hero>
        <div className={card.heroTop}>
          <div>
            <p className={card.heroEyebrow}>Проект</p>
            <h1 className={card.heroTitle}>
              {project.name}
              <span
                className={card.stageBadge}
                data-outcome={status === 'done' ? (project.refusal ? 'refused' : 'completed') : undefined}
                data-tone={status === 'done' && project.refusal ? 'refused' : undefined}
              >
                {projectStageLabel(project, status)}
              </span>
            </h1>
            <ul className={card.heroMeta}>
              {project.clientName ? <li>Клиент: {project.clientName}</li> : null}
              <ClientPhoneLink project={project} status={status} />
              <li>{[project.address, project.city].filter(Boolean).join(', ') || 'Адрес не заполнен'}</li>
            </ul>
          </div>
          {canEdit ? (
            <div className={card.heroActions}>
              <button type="button" className={styles.ghost} aria-pressed={tab === 'settings'} onClick={() => onTab('settings')}>
                Настройки проекта
              </button>
            </div>
          ) : null}
        </div>
        {tab === 'overview' ? (
          <>
            {steps.length ? (
              <NextStep text={steps.length > 1 ? `${steps[0]!.text}. Ещё шагов: ${steps.length - 1}.` : `${steps[0]!.text}.`}>
                <button
                  type="button"
                  className={styles.primary}
                  data-next-action="room"
                  onClick={() => {
                    const room = rooms.find((item) => item.id === steps[0]!.roomId);
                    if (room) onOpenRoom(room);
                  }}
                >
                  Открыть комнату
                </button>
              </NextStep>
            ) : !rooms.length && canEdit && onAddRoom ? (
              <NextStep text="В проекте пока нет комнат. Добавьте первую, чтобы пройти Проблемомер и посчитать смету.">
                <button type="button" className={styles.primary} onClick={() => onTab('work')}>
                  Перейти к комнатам
                </button>
              </NextStep>
            ) : null}
            <StageTrack
              stages={PROJECT_STAGES.map((key, index) => ({
                key,
                label: key === 'done' && status === 'done' ? projectStageLabel(project, status) : PROJECT_STATUS_LABELS[key],
                state: stageStates(PROJECT_STAGES, status)[index]!,
              }))}
              groupLabel="Этапы проекта"
              refused={status === 'done' && Boolean(project.refusal)}
            />
          </>
        ) : null}
      </header>
      <div className={styles.tabs} role="tablist" aria-label="Разделы проекта" ref={tabsRef}>
        <span ref={tabsPillRef} className={`${pill.pill} ${styles.tabPill}`} aria-hidden="true" />
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={styles.tab}
            role="tab"
            aria-selected={tab === id}
            onClick={() => onTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className={styles.pageBody}>
        {tab === 'overview' ? (
          <Overview
            project={project}
            status={status}
            rooms={rooms}
            area={area}
            money={money}
            seesMoney={seesMoney}
            steps={steps}
            canEdit={canEdit}
            staff={people}
            onOpenRoom={onOpenRoom}
            onSettings={() => onTab('settings')}
          />
        ) : null}
        {tab === 'overview' ? <ProjectVisits project={project} rooms={rooms} /> : null}
        {tab === 'work' ? (
          <Work
            rooms={rooms}
            seesMoney={seesMoney}
            onOpenRoom={onOpenRoom}
            onAddRoom={canEdit && onAddRoom ? (name) => onAddRoom(project.id, name) : undefined}
          />
        ) : null}
        {tab === 'team' ? <Team project={project} rooms={rooms} staff={people} /> : null}
        {tab === 'tasks' ? <Tasks steps={steps} rooms={rooms} onOpenRoom={onOpenRoom} /> : null}
        {tab === 'reports' ? <Reports rooms={rooms} onOpenRoom={onOpenRoom} /> : null}
        {tab === 'documents' ? <Documents project={project} rooms={rooms} onOpenRoom={onOpenRoom} onDocAction={onDocAction} onBuildKp={onBuildKp} /> : null}
        {tab === 'settings' ? (
          <Settings project={project} rooms={rooms} status={status} staff={people} actor={actor} canEdit={canEdit} onSave={onSave} onDelete={onDeleteProject} />
        ) : null}
      </div>
    </section>
  );
}

function Overview({
  project,
  status,
  rooms,
  area,
  money,
  seesMoney,
  steps,
  canEdit,
  staff,
  onOpenRoom,
  onSettings,
}: {
  project: Project;
  status: ProjectStatus;
  rooms: JobObject[];
  area: ReturnType<typeof areaSum>;
  money: ReturnType<typeof preliminaryRoomTotal>;
  seesMoney: boolean;
  steps: ReturnType<typeof nextSteps>;
  canEdit: boolean;
  staff: Person[];
  onOpenRoom: (room: JobObject) => void;
  onSettings: () => void;
}) {
  const facts: Fact[] = [
    { key: 'rooms', label: 'Комнаты', value: rooms.length },
    { key: 'area', label: 'Площадь', value: area.known ? formatArea(area.total) : 'Не указана' },
    ...(seesMoney ? [{ key: 'sum', label: 'Сумма', value: money.calculated ? formatRub(money.total) : 'Нет расчёта' }] : []),
    { key: 'due', label: 'Срок', value: formatProjectDay(project.dueAt) },
    { key: 'manager', label: 'Менеджер', value: personName(staff, projectAssigneeId(project, rooms, staff, 'manager')) },
  ];
  return (
    <div className={styles.stack}>
      {status === 'done' && project.refusal ? <p className={styles.refusalNote}>{refusalLine(project)}</p> : null}
      <FactGrid label="Главное о проекте" facts={facts} />
      {seesMoney && money.calculated && money.calculated < money.rooms ? (
        <p className={styles.lead}>Рассчитано {money.calculated} из {money.rooms}. Сумма неполная и меняется вместе с комнатами.</p>
      ) : null}
      {/* Место для ближайших дат замера и монтажа по проекту (календарь). */}
      {rooms.length ? (
        <CardSection title="Комнаты">
          <div className={styles.rooms} data-overview-rooms>
            {rooms.map((room) => (
              <button key={room.id} type="button" className={styles.roomBtn} onClick={() => onOpenRoom(room)}>
                <span>
                  <strong>{roomTitle(room)}</strong>
                  <span>
                    {room.room?.areaM2 != null ? formatArea(room.room.areaM2) : 'Площадь не указана'}
                    {seesMoney && typeof room.estimate?.totalCost === 'number' ? ` · ${formatRub(room.estimate.totalCost)}` : ''}
                    {' · '}
                    {problemomerLine(room)}
                  </span>
                </span>
                <span className={card.stageBadge} data-tone={room.status === 'closed' && room.refusal ? 'refused' : undefined}>
                  {roomStageLabel(room)}
                </span>
              </button>
            ))}
          </div>
        </CardSection>
      ) : null}
      {steps.length > 1 ? (
        <CardSection title="Ближайшие шаги">
          <div className={styles.steps}>
            {steps.map((step) => (
              <button key={step.roomId + step.text} type="button" className={styles.step} onClick={() => {
                const room = rooms.find((item) => item.id === step.roomId);
                if (room) onOpenRoom(room);
              }}>
                {step.text}
              </button>
            ))}
          </div>
        </CardSection>
      ) : !rooms.length ? (
        <p className={styles.lead}>В проекте пока нет доступных комнат.</p>
      ) : null}
      <CardSection
        title="Описание"
        aside={
          !project.description?.trim() && canEdit ? (
            <button type="button" className={styles.ghost} onClick={onSettings}>
              Заполнить в настройках
            </button>
          ) : null
        }
      >
        {project.description?.trim() ? (
          <p className={styles.prose}>{project.description}</p>
        ) : (
          <p className={styles.lead}>Описания пока нет.</p>
        )}
      </CardSection>
    </div>
  );
}

function AddRoomForm({ onAdd }: { onAdd: (roomName: string) => Promise<void> }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    const label = name.trim();
    if (!label) return;
    setBusy(true);
    setError('');
    try {
      await onAdd(label);
      setName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось добавить комнату');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className={`${styles.form} ${styles.addRoom}`} onSubmit={(event) => void submit(event)}>
      <label>
        Новая комната
        <input value={name} placeholder="Спальня" maxLength={120} onChange={(event) => setName(event.target.value)} />
      </label>
      <button type="submit" className={styles.primary} disabled={busy || !name.trim()}>
        {busy ? 'Сохраняем…' : 'Добавить комнату'}
      </button>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
    </form>
  );
}

function Work({
  rooms,
  seesMoney,
  onOpenRoom,
  onAddRoom,
}: {
  rooms: JobObject[];
  seesMoney: boolean;
  onOpenRoom: (room: JobObject) => void;
  onAddRoom?: (roomName: string) => Promise<void>;
}) {
  if (!rooms.length && !onAddRoom) return <p className={styles.lead}>В проекте пока нет доступных вам комнат.</p>;
  return (
    <>
    {onAddRoom ? <AddRoomForm onAdd={onAddRoom} /> : null}
    {!rooms.length ? <p className={styles.lead}>В проекте пока нет комнат.</p> : null}
    <div className={styles.rooms}>
      {rooms.map((room) => (
        <button key={room.id} type="button" className={styles.roomBtn} onClick={() => onOpenRoom(room)}>
          <span>
            <strong>{roomTitle(room)}</strong>
            <span>
              {room.room?.areaM2 != null ? formatArea(room.room.areaM2) : 'Площадь не указана'}
              {' · '}
              {roomStageLabel(room)}
              {seesMoney && typeof room.estimate?.totalCost === 'number' ? ` · ${formatRub(room.estimate.totalCost)}` : ''}
            </span>
            <span>Проблемомер: {problemomerLine(room)}</span>
            <span>
              Расчёт:{' '}
              {room.estimate
                ? seesMoney && typeof room.estimate.totalCost === 'number'
                  ? `${room.estimate.panels} пан.`
                  : room.estimate.panels
                    ? `${room.estimate.panels} пан.`
                    : 'есть'
                : 'ещё нет'}
            </span>
          </span>
        </button>
      ))}
    </div>
    </>
  );
}

function Team({ project, rooms, staff }: { project: Project; rooms: JobObject[]; staff: Person[] }) {
  return (
    <div className={styles.stack}>
      <dl className={styles.team}>
        <div>
          <dt>Менеджер</dt>
          <dd>{personName(staff, projectAssigneeId(project, rooms, staff, 'manager'))}</dd>
        </div>
        <div>
          <dt>Замерщик</dt>
          <dd>{personName(staff, projectAssigneeId(project, rooms, staff, 'measurer'))}</dd>
        </div>
        <div>
          <dt>Бригада</dt>
          <dd>{personName(staff, projectAssigneeId(project, rooms, staff, 'crew'))}</dd>
        </div>
      </dl>
      {rooms.some((room) => room.assignedTo) ? (
        <div>
          <h4>Назначения по комнатам</h4>
          <ul className={styles.steps}>
            {rooms.filter((room) => room.assignedTo).map((room) => (
              <li key={room.id}>
                {roomTitle(room)}: {personName(staff, room.assignedTo)}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className={styles.lead}>По комнатам исполнители пока не назначены.</p>
      )}
    </div>
  );
}

function Tasks({
  steps,
  rooms,
  onOpenRoom,
}: {
  steps: ReturnType<typeof nextSteps>;
  rooms: JobObject[];
  onOpenRoom: (room: JobObject) => void;
}) {
  if (!steps.length) {
    return <p className={styles.lead}>{rooms.length ? 'Открытых задач нет. Закрытые комнаты сюда не попадают.' : 'Задачи появятся вместе с комнатами.'}</p>;
  }
  return (
    <div className={styles.steps}>
      {steps.map((step) => (
        <button
          key={step.roomId + step.text}
          type="button"
          className={styles.step}
          onClick={() => {
            const room = rooms.find((item) => item.id === step.roomId);
            if (room) onOpenRoom(room);
          }}
        >
          {step.text}
        </button>
      ))}
    </div>
  );
}

function Reports({ rooms, onOpenRoom }: { rooms: JobObject[]; onOpenRoom: (room: JobObject) => void }) {
  const measured = rooms.filter((room) => room.status !== 'draft' || room.room?.areaM2 != null);
  const installed = rooms.filter((room) => room.status === 'install' || (room.status === 'closed' && !room.refusal));
  return (
    <div>
      <section className={styles.group}>
        <h4>Замеры</h4>
        {measured.length ? (
          <div className={styles.rooms}>
            {measured.map((room) => (
              <button key={room.id} type="button" className={styles.roomBtn} onClick={() => onOpenRoom(room)}>
                <span>
                  <strong>{roomTitle(room)}</strong>
                  <span>
                    {room.room?.areaM2 != null ? formatArea(room.room.areaM2) : 'Площадь не указана'}
                    {' · '}
                    {problemomerLine(room)}
                  </span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className={styles.lead}>Замеров пока нет.</p>
        )}
      </section>
      <section className={styles.group}>
        <h4>Монтаж</h4>
        {installed.length ? (
          <div className={styles.rooms}>
            {installed.map((room) => (
              <button key={room.id} type="button" className={styles.roomBtn} onClick={() => onOpenRoom(room)}>
                <span>
                  <strong>{roomTitle(room)}</strong>
                  <span>{roomStageLabel(room)}</span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className={styles.lead}>Монтаж ещё не начат.</p>
        )}
      </section>
      <section className={styles.group}>
        <h4>Фотоотчёт</h4>
        <ProjectPhotoReports rooms={rooms} onOpenRoom={onOpenRoom} />
      </section>
    </div>
  );
}

function kpRoomsLabel(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  const w = m10 === 1 && m100 !== 11 ? 'комната' : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'комнаты' : 'комнат';
  return `${n} ${w}`;
}

function Documents({
  project,
  rooms,
  onOpenRoom,
  onDocAction,
  onBuildKp,
}: {
  project: Project;
  rooms: JobObject[];
  onOpenRoom: (room: JobObject) => void;
  onDocAction?: OnDocAction;
  onBuildKp?: OnBuildKp;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const all = rooms.flatMap((room) => visibleDocuments(room.documents).map((doc) => ({ room, doc })));
  // КП — один документ на проект: показываем только последнее, первым в списке.
  const offers = all.filter((item) => item.doc.kind === 'offer').sort((a, b) => (a.doc.createdAt < b.doc.createdAt ? 1 : -1));
  const docs = [...offers.slice(0, 1), ...all.filter((item) => item.doc.kind !== 'offer')];
  const currentStamp = kpStamp(rooms);
  const kpReady = kpRooms(rooms).length > 0;
  async function buildKp() {
    if (!onBuildKp) return;
    setBusy('kp:build');
    try {
      await onBuildKp(project, rooms);
    } finally {
      setBusy(null);
    }
  }
  const kpBar =
    onBuildKp && !offers.length ? (
      <div className={styles.kpBar} data-kp-build>
        <span>
          {kpReady
            ? 'Коммерческое предложение соберётся из смет и Проблемомера всех комнат проекта.'
            : 'Коммерческое предложение появится, когда хотя бы в одной комнате будет расчёт калькулятора.'}
        </span>
        <button type="button" className={styles.docAction} disabled={!kpReady || busy != null} onClick={() => void buildKp()}>
          {busy === 'kp:build' ? 'Собираем…' : 'Собрать КП'}
        </button>
      </div>
    ) : null;
  if (!docs.length) {
    return (
      <>
        <OfferLinkPanel projectId={project.id} />
        {kpBar}
        <p className={styles.lead}>
          Акустический профиль помещения появится после Проблемомера, смета и схема монтажа — после расчёта в калькуляторе.
        </p>
      </>
    );
  }
  async function run(room: JobObject, doc: (typeof docs)[number]['doc'], action: DocAction) {
    if (!onDocAction) return;
    setBusy(`${doc.id}:${action}`);
    try {
      await onDocAction(room, doc, action);
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className={styles.docs}>
      <OfferLinkPanel projectId={project.id} />
      {kpBar}
      {docs.map(({ room, doc }) => {
        const title = documentLabel(doc.kind);
        const offer = doc.kind === 'offer';
        const latest =
          offer ||
          docs.find((item) => item.room.id === room.id && documentDisplayKind(item.doc.kind) === documentDisplayKind(doc.kind))?.doc.id === doc.id;
        const stale = offer ? Boolean(doc.stamp) && doc.stamp !== currentStamp : latest && isDocStale(doc, room);
        return (
          <div
            key={doc.id}
            className={stale ? `${styles.docRow} ${styles.docRowStale}` : styles.docRow}
            data-doc-row
            data-doc-kind={documentDisplayKind(doc.kind)}
            data-stale={stale ? 'true' : undefined}
          >
            <button
              type="button"
              className={styles.docMain}
              onClick={() => (offer && onDocAction ? void run(room, doc, 'open') : onOpenRoom(room))}
            >
              <strong>
                {title}
                {stale ? <span className={styles.staleBadge}>{offer ? 'Устарело' : 'Устарел'}</span> : null}
              </strong>
              <span className={styles.docMeta} data-doc-meta>
                {offer ? (
                  <>
                    Весь проект · {kpRoomsLabel(kpRooms(rooms).length)}
                    {doc.areaM2 ? ` · ${formatArea(doc.areaM2)}` : ''}
                    {stale ? ' · сметы или ответы комнат изменились' : ''}
                  </>
                ) : (
                  <>
                    {doc.kind === 'profile' ? 'Проблемомер' : 'Калькулятор'}
                    {' · '}
                    {roomTitle(room)}
                    {doc.areaM2 ? ` · ${formatArea(doc.areaM2)}` : ''}
                    {stale && room.room?.areaM2 != null ? ` · в комнате теперь ${formatArea(room.room.areaM2)}` : ''}
                  </>
                )}
              </span>
            </button>
            {onDocAction ? (
              <div className={styles.docActions} role="group" aria-label={`Действия: ${title}`}>
                {stale ? (
                  <button
                    type="button"
                    className={styles.rebuildBtn}
                    data-doc-action="rebuild"
                    disabled={busy != null}
                    onClick={() => void (offer && onBuildKp ? buildKp() : run(room, doc, 'rebuild'))}
                  >
                    {busy === 'kp:build' ? 'Собираем…' : 'Пересобрать'}
                  </button>
                ) : null}
                {(
                  [
                    ['open', 'Открыть'],
                    ['download', 'Скачать'],
                    ['share', 'Поделиться'],
                  ] as const
                ).map(([action, label]) => (
                  <button
                    key={action}
                    type="button"
                    className={styles.docAction}
                    data-doc-action={action}
                    disabled={busy != null}
                    onClick={() => void run(room, doc, action)}
                  >
                    {busy === `${doc.id}:${action}` ? '…' : label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** Телефон клиента в шапке проекта: только с этапа «Замер» и только когда он указан. */
function ClientPhoneLink({ project, status }: { project: Project; status: ProjectStatus }) {
  const phone = (project.clientPhone || '').trim();
  if (!phone || !phoneStageAllowed(project.status || status)) return null;
  return (
    <li data-client-phone>
      <a href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{phone}</a>
    </li>
  );
}

function Settings({
  project,
  rooms,
  status,
  staff,
  actor,
  canEdit,
  onSave,
  onDelete,
}: {
  project: Project;
  rooms: JobObject[];
  status: ProjectStatus;
  staff: Person[];
  actor?: Person;
  canEdit: boolean;
  onSave: (id: string, input: ProjectInput) => Promise<Project>;
  onDelete?: (project: Project) => void;
}) {
  const [form, setForm] = useState(() => draftFrom(project, status, rooms, staff));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [savedTick, setSavedTick] = useState(0);
  useEffect(() => {
    setForm(draftFrom(project, status, rooms, staff));
  }, [project.id, project.updatedAt, status]);
  useEffect(() => {
    if (!savedTick) return;
    const timer = window.setTimeout(() => setSavedTick(0), 3200);
    return () => window.clearTimeout(timer);
  }, [savedTick]);

  if (!canEdit) {
    return (
      <div className={styles.stack}>
        <p className={styles.lead}>Описание и состав проекта. Менять их может владелец или менеджер.</p>
        <dl className={styles.team}>
          <div>
            <dt>Название</dt>
            <dd>{project.name}</dd>
          </div>
          <div>
            <dt>Описание</dt>
            <dd>{project.description?.trim() || 'Описания пока нет'}</dd>
          </div>
          <div>
            <dt>Клиент</dt>
            <dd>{project.clientName || 'Не указан'}</dd>
          </div>
          <div>
            <dt>Адрес</dt>
            <dd>{[project.address, project.city].filter(Boolean).join(', ') || 'Не указан'}</dd>
          </div>
          <div>
            <dt>Статус</dt>
            <dd>{projectStageLabel(project, project.status || status)}{project.refusal && (project.status || status) === 'done' ? ` · ${refusalLine(project).replace(/^Отказ: /, '')}` : ''}</dd>
          </div>
          <div>
            <dt>Менеджер</dt>
            <dd>{personName(staff, projectAssigneeId(project, rooms, staff, 'manager'))}</dd>
          </div>
          <div>
            <dt>Замерщик</dt>
            <dd>{personName(staff, projectAssigneeId(project, rooms, staff, 'measurer'))}</dd>
          </div>
          <div>
            <dt>Бригада</dt>
            <dd>{personName(staff, projectAssigneeId(project, rooms, staff, 'crew'))}</dd>
          </div>
          <div>
            <dt>Начало</dt>
            <dd>{formatProjectDay(project.startsAt)}</dd>
          </div>
          <div>
            <dt>Срок</dt>
            <dd>{formatProjectDay(project.dueAt)}</dd>
          </div>
          <div>
            <dt>Архив</dt>
            <dd>{project.archivedAt ? 'В архиве' : 'В работе'}</dd>
          </div>
        </dl>
      </div>
    );
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!form.name.trim()) return;
    if (form.status === 'done') {
      const problem = closeChoiceError(form.outcome, form.reasonKey, form.comment);
      if (problem) {
        setError(problem);
        return;
      }
    }
    setBusy(true);
    setError('');
    try {
      await loadCities();
      const resolvedCity = resolveCity(form.city, project.city || null);
      if (!resolvedCity.ok) {
        setError(resolvedCity.message);
        setBusy(false);
        return;
      }
      await onSave(project.id, {
        name: form.name.trim(),
        description: form.description,
        clientName: form.clientName,
        // Телефон уходит только на стадиях «Замер», «Предложение», «Монтаж».
        ...(phoneStageAllowed(form.status) ? { clientPhone: form.clientPhone } : {}),
        address: form.address,
        city: resolvedCity.city,
        status: form.status,
        ...(form.status === 'done'
          ? { refusal: form.outcome === 'refused' ? { reasonKey: form.reasonKey, comment: form.comment.trim() } : null }
          : {}),
        managerUserId: form.managerUserId || null,
        measurerUserId: form.measurerUserId || null,
        crewUserId: form.crewUserId || null,
        startsAt: form.startsAt || null,
        dueAt: form.dueAt || null,
      });
      setSavedTick((tick) => tick + 1);
    } catch (err) {
      setSavedTick(0);
      setError(err instanceof Error ? err.message : 'Не удалось сохранить');
    } finally {
      setBusy(false);
    }
  }

  const managers = peopleByRole(staff, actor, (person) => person.role === 'owner' || person.role === 'sales');
  const measurers = peopleByRole(staff, actor, (person) => person.role === 'measurer');
  const crews = peopleByRole(staff, actor, (person) => person.role === 'crew');

  return (
    <>
    <form className={styles.form} onSubmit={(event) => void submit(event)}>
      <label>
        Название
        <input value={form.name} required maxLength={PROJECT_LIMITS.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
      </label>
      <label>
        Описание
        <textarea
          value={form.description}
          maxLength={4000}
          onChange={(event) => setForm({ ...form, description: event.target.value })}
        />
      </label>
      <div className={phoneStageAllowed(form.status) ? styles.pair : undefined}>
        <label>
          Клиент
          <input value={form.clientName} maxLength={250} onChange={(event) => setForm({ ...form, clientName: event.target.value })} />
        </label>
        {phoneStageAllowed(form.status) ? (
          <label>
            Телефон клиента (необязательно)
            <input
              type="tel"
              inputMode="tel"
              autoComplete="off"
              name="client-phone"
              value={form.clientPhone}
              maxLength={40}
              placeholder={PHONE_EXAMPLE}
              onChange={(event) => setForm({ ...form, clientPhone: event.target.value })}
            />
          </label>
        ) : null}
      </div>
      {!phoneStageAllowed(form.status) && form.status !== 'done' ? (
        <p className={styles.lead} data-phone-hint>
          Телефон клиента появится на стадии «Замер».
        </p>
      ) : null}
      <div className={styles.pair}>
        <label>
          Адрес
          <input value={form.address} maxLength={250} onChange={(event) => setForm({ ...form, address: event.target.value })} />
        </label>
        <label>
          Город
          <CityField value={form.city} onChange={(city) => setForm({ ...form, city })} />
        </label>
      </div>
      <label>
        Статус
        <select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as ProjectStatus })}>
          {PROJECT_STATUSES.map((status) => (
            <option key={status} value={status}>
              {projectStatusLabel(status)}
            </option>
          ))}
        </select>
      </label>
      {form.status === 'done' ? (
        <fieldset className={styles.outcomeBox} data-close-outcome>
          <legend>Чем закончился проект</legend>
          <label className={styles.check}>
            <input type="radio" name="project-outcome" checked={form.outcome === 'completed'} onChange={() => setForm({ ...form, outcome: 'completed' })} />
            Завершён: монтаж выполнен
          </label>
          <label className={styles.check}>
            <input type="radio" name="project-outcome" checked={form.outcome === 'refused'} onChange={() => setForm({ ...form, outcome: 'refused' })} />
            Отказ: клиент отказался
          </label>
          {form.outcome === 'refused' ? (
            <>
              <label>
                Причина отказа
                <select value={form.reasonKey} onChange={(event) => setForm({ ...form, reasonKey: event.target.value })}>
                  <option value="">Выберите причину</option>
                  {REFUSAL_REASONS.map((reason) => (
                    <option key={reason.key} value={reason.key}>
                      {reason.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Комментарий{form.reasonKey === REFUSAL_OTHER_KEY ? '' : ' (необязательно)'}
                <textarea value={form.comment} maxLength={REFUSAL_COMMENT_MAX} onChange={(event) => setForm({ ...form, comment: event.target.value })} />
              </label>
            </>
          ) : null}
        </fieldset>
      ) : null}
      <PeopleField label="Ответственный менеджер" people={managers} value={form.managerUserId} onChange={(managerUserId) => setForm({ ...form, managerUserId })} />
      <PeopleField label="Замерщик" people={measurers} value={form.measurerUserId} onChange={(measurerUserId) => setForm({ ...form, measurerUserId })} />
      <PeopleField label="Бригада" people={crews} value={form.crewUserId} onChange={(crewUserId) => setForm({ ...form, crewUserId })} />
      <div className={styles.pair}>
        <label>
          Начало
          <input type="date" value={form.startsAt} onChange={(event) => setForm({ ...form, startsAt: event.target.value })} />
        </label>
        <label>
          Срок
          <input type="date" value={form.dueAt} onChange={(event) => setForm({ ...form, dueAt: event.target.value })} />
        </label>
      </div>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      <button type="submit" className={styles.primary} disabled={busy || !form.name.trim()}>
        {busy ? 'Сохраняем…' : 'Сохранить'}
      </button>
    </form>
    {onDelete ? (
      <div className={styles.dangerZone}>
        <p className={styles.lead}>Проект удаляется вместе со всеми его комнатами.</p>
        <button type="button" className={styles.danger} onClick={() => onDelete(project)}>
          Удалить проект
        </button>
      </div>
    ) : null}
    {savedTick
      ? createPortal(
          <p className={styles.toast} role="status">
            Сохранено
          </p>,
          document.body,
        )
      : null}
    </>
  );
}

function peopleByRole(staff: Person[], actor: Person | undefined, match: (person: Person) => boolean) {
  const people = staff.filter(match);
  if (actor && match(actor) && !people.some((person) => person.id === actor.id)) people.unshift(actor);
  return people;
}

function PeopleField({
  label,
  people,
  value,
  onChange,
}: {
  label: string;
  people: Person[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Не назначен</option>
        {people.map((person) => (
          <option key={person.id} value={person.id}>
            {person.displayName}
          </option>
        ))}
      </select>
    </label>
  );
}

function draftFrom(project: Project, status: ProjectStatus, rooms: JobObject[], staff: Person[]) {
  return {
    name: project.name,
    description: project.description || '',
    clientName: project.clientName || '',
    clientPhone: project.clientPhone || '',
    address: project.address || '',
    city: project.city || '',
    status: project.status || status,
    managerUserId: projectAssigneeId(project, rooms, staff, 'manager') || '',
    measurerUserId: projectAssigneeId(project, rooms, staff, 'measurer') || '',
    crewUserId: projectAssigneeId(project, rooms, staff, 'crew') || '',
    startsAt: project.startsAt || '',
    dueAt: project.dueAt || '',
    archived: Boolean(project.archivedAt),
    outcome: (project.refusal ? 'refused' : 'completed') as 'completed' | 'refused',
    reasonKey: project.refusal?.reasonKey || '',
    comment: project.refusal?.comment || '',
  };
}
