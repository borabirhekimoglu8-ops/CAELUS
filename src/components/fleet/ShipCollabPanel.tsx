import React, { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import type { ActivityEntry, ShipMessage, ShipTask } from '../../contracts/shipCollab';
import { SHIP_COLLAB_COPY } from '../../domain/fleet/shipCollabCopy';

export interface ShipCollabMember {
  readonly user_id: string;
  readonly display_name: string;
}

/** Network calls, injected so the panel can be tested and shown in Storybook without a server. */
export interface ShipCollabApi {
  readonly myUserId: () => Promise<string | null>;
  readonly members: () => Promise<ShipCollabMember[]>;
  readonly messages: () => Promise<ShipMessage[]>;
  readonly postMessage: (body: string) => Promise<ShipMessage[]>;
  readonly deleteMessage: (id: string) => Promise<ShipMessage[]>;
  readonly tasks: () => Promise<ShipTask[]>;
  readonly createTask: (body: { title: string; assignee_id: string | null; due_date: string | null }) => Promise<ShipTask[]>;
  readonly setTaskStatus: (id: string, status: 'open' | 'done') => Promise<ShipTask[]>;
  readonly activity: () => Promise<ActivityEntry[]>;
}

export interface ShipCollabPanelProps {
  readonly api: ShipCollabApi;
  /** Fleet manager or above: may open and assign tasks. */
  readonly canManageTasks: boolean;
  /** Admin or above: may delete anyone's message. */
  readonly canModerate: boolean;
}

type Tab = 'chat' | 'tasks' | 'activity';

const small: React.CSSProperties = { fontSize: '11.5px', padding: '3px 8px', borderRadius: '0px' };
const muted = '#A3A3A3';

/** Prompt 27 (Part A.9): per-ship chat, tasks and activity for company members. Nothing leaves the app. */
export const ShipCollabPanel: React.FC<ShipCollabPanelProps> = ({ api, canManageTasks, canModerate }) => {
  const { locale } = useI18n();
  const copy = SHIP_COLLAB_COPY[locale] ?? SHIP_COLLAB_COPY.en;
  const [tab, setTab] = useState<Tab>('chat');
  const [me, setMe] = useState<string | null>(null);
  const [members, setMembers] = useState<ShipCollabMember[]>([]);
  const [messages, setMessages] = useState<ShipMessage[] | null>(null);
  const [tasks, setTasks] = useState<ShipTask[] | null>(null);
  const [activity, setActivity] = useState<ActivityEntry[] | null>(null);
  const [draft, setDraft] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskAssignee, setTaskAssignee] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void api.myUserId().then((id) => !cancelled && setMe(id)).catch(() => undefined);
    if (canManageTasks) void api.members().then((m) => !cancelled && setMembers(m)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [api, canManageTasks]);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    const load = tab === 'chat' ? api.messages().then((m) => !cancelled && setMessages(m))
      : tab === 'tasks' ? api.tasks().then((t) => !cancelled && setTasks(t))
      : api.activity().then((a) => !cancelled && setActivity(a));
    void load.catch(() => !cancelled && setError(copy.loadFailed));
    return () => {
      cancelled = true;
    };
  }, [api, tab, copy.loadFailed]);

  const run = useCallback(
    async (fn: () => Promise<void>) => {
      setBusy(true);
      setError(null);
      try {
        await fn();
      } catch {
        setError(copy.actionFailed);
      } finally {
        setBusy(false);
      }
    },
    [copy.actionFailed]
  );

  const tabButton = (id: Tab, label: string) => (
    <button
      key={id}
      type="button"
      role="tab"
      aria-selected={tab === id}
      data-testid={`ship-collab-tab-${id}`}
      className={tab === id ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
      onClick={() => setTab(id)}
      style={small}
    >
      {label}
    </button>
  );

  return (
    <div data-testid="ship-collab-panel" style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', color: '#D4D4D4' }}>
      <span className="caelus-label-xs">{copy.heading}</span>
      <div role="tablist" aria-label={copy.heading} style={{ display: 'flex', gap: '4px' }}>
        {tabButton('chat', copy.tabChat)}
        {tabButton('tasks', copy.tabTasks)}
        {tabButton('activity', copy.tabActivity)}
      </div>

      {tab === 'chat' && (
        <div data-testid="ship-collab-chat" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          {messages && messages.length === 0 && <span style={{ color: muted }}>{copy.noMessages}</span>}
          {messages?.map((m) => (
            <div key={m.id} data-testid="ship-collab-message" style={{ borderLeft: '2px solid #333', paddingLeft: '6px' }}>
              <div style={{ color: muted }}>{`${m.author_name ?? m.author_id} · ${m.created_at.slice(0, 16).replace('T', ' ')}`}</div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{m.body}</div>
              {(m.author_id === me || canModerate) && (
                <button
                  type="button"
                  className="caelus-btn-ghost"
                  disabled={busy}
                  onClick={() => void run(async () => setMessages(await api.deleteMessage(m.id)))}
                  style={{ ...small, padding: '1px 6px' }}
                >
                  {copy.deleteMessage}
                </button>
              )}
            </div>
          ))}
          <div style={{ display: 'flex', gap: '4px' }}>
            <textarea
              className="caelus-input"
              aria-label={copy.messagePlaceholder}
              placeholder={copy.messagePlaceholder}
              data-testid="ship-collab-message-input"
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              style={{ flex: 1 }}
            />
            <button
              type="button"
              className="caelus-btn-primary"
              data-testid="ship-collab-send"
              disabled={busy || !draft.trim()}
              onClick={() =>
                void run(async () => {
                  setMessages(await api.postMessage(draft.trim()));
                  setDraft('');
                })
              }
              style={small}
            >
              {copy.send}
            </button>
          </div>
        </div>
      )}

      {tab === 'tasks' && (
        <div data-testid="ship-collab-tasks" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          {tasks && tasks.length === 0 && <span style={{ color: muted }}>{copy.noTasks}</span>}
          {tasks?.map((t) => (
            <div key={t.id} data-testid="ship-collab-task" style={{ display: 'flex', gap: '6px', alignItems: 'center', opacity: t.status === 'done' ? 0.6 : 1 }}>
              <span style={{ flex: 1, textDecoration: t.status === 'done' ? 'line-through' : 'none' }}>
                {t.title}
                <span style={{ color: muted }}>
                  {` · ${t.assignee_name ?? copy.unassigned}${t.due_date ? ` · ${copy.due} ${t.due_date}` : ''}`}
                </span>
              </span>
              {(canManageTasks || (me !== null && t.assignee_id === me)) && (
                <button
                  type="button"
                  className="caelus-btn-ghost"
                  data-testid={`ship-collab-task-toggle-${t.id}`}
                  disabled={busy}
                  onClick={() => void run(async () => setTasks(await api.setTaskStatus(t.id, t.status === 'done' ? 'open' : 'done')))}
                  style={small}
                >
                  {t.status === 'done' ? copy.reopen : copy.markDone}
                </button>
              )}
            </div>
          ))}
          {canManageTasks && (
            <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
              <input
                className="caelus-input"
                aria-label={copy.taskTitle}
                placeholder={copy.taskTitle}
                data-testid="ship-collab-task-title"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                style={{ flex: '1 1 160px' }}
              />
              <select className="caelus-input" aria-label={copy.assignee} data-testid="ship-collab-task-assignee" value={taskAssignee} onChange={(e) => setTaskAssignee(e.target.value)}>
                <option value="">{copy.unassigned}</option>
                {members.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.display_name}
                  </option>
                ))}
              </select>
              <input className="caelus-input" type="date" aria-label={copy.due} value={taskDue} onChange={(e) => setTaskDue(e.target.value)} />
              <button
                type="button"
                className="caelus-btn-primary"
                data-testid="ship-collab-task-add"
                disabled={busy || !taskTitle.trim()}
                onClick={() =>
                  void run(async () => {
                    setTasks(await api.createTask({ title: taskTitle.trim(), assignee_id: taskAssignee || null, due_date: taskDue || null }));
                    setTaskTitle('');
                    setTaskAssignee('');
                    setTaskDue('');
                  })
                }
                style={small}
              >
                {copy.addTask}
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'activity' && (
        <ul data-testid="ship-collab-activity" style={{ margin: 0, paddingLeft: '16px' }}>
          {activity && activity.length === 0 && <li style={{ color: muted }}>{copy.noActivity}</li>}
          {activity?.map((a, i) => (
            <li key={`${a.at}-${i}`}>
              {`${a.display_name ?? '?'} ${copy.actions[a.action] ?? a.action}`}
              <span style={{ color: muted }}>{` · ${a.at.slice(0, 16).replace('T', ' ')}`}</span>
            </li>
          ))}
        </ul>
      )}

      <span style={{ color: muted, fontSize: '11px' }}>{copy.inAppOnly}</span>
      {error && (
        <span role="alert" style={{ color: '#F87171' }}>
          {error}
        </span>
      )}
    </div>
  );
};
