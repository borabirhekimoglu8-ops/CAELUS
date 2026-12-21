import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/i18n';
import { ShipCollabPanel, type ShipCollabApi } from '../../src/components/fleet/ShipCollabPanel';
import type { ShipMessage, ShipTask } from '../../src/contracts/shipCollab';

afterEach(() => cleanup());

const MSG: ShipMessage = { id: 'msg_1', author_id: 'usr_crew', author_name: 'Crew Two', body: 'Ballast pump 2 noisy.', created_at: '2026-12-21T09:00:00.000Z' };
const TASK: ShipTask = {
  id: 'tsk_1',
  title: 'Renew SOPEP',
  assignee_id: 'usr_crew',
  assignee_name: 'Crew Two',
  due_date: '2027-01-15',
  status: 'open',
  created_by: 'usr_owner',
  created_by_name: 'Owner One',
  created_at: '2026-12-21T09:00:00.000Z',
  done_at: null,
};

function api(overrides: Partial<ShipCollabApi> = {}): ShipCollabApi {
  return {
    myUserId: async () => 'usr_crew',
    members: async () => [{ user_id: 'usr_crew', display_name: 'Crew Two' }],
    messages: async () => [MSG],
    postMessage: vi.fn(async (body: string) => [MSG, { ...MSG, id: 'msg_2', body }]),
    deleteMessage: vi.fn(async () => []),
    tasks: async () => [TASK],
    createTask: vi.fn(async () => [TASK]),
    setTaskStatus: vi.fn(async (_id: string, status: 'open' | 'done') => [{ ...TASK, status }]),
    activity: async () => [{ action: 'message.post', target: 'msg_1', at: '2026-12-21T09:00:00.000Z', display_name: 'Crew Two' }],
    ...overrides,
  };
}

describe('ShipCollabPanel (Prompt 27 A.9)', () => {
  it('posts a message and lets the author delete their own', async () => {
    const a = api();
    render(
      <I18nProvider initialLocale="en">
        <ShipCollabPanel api={a} canManageTasks={false} canModerate={false} />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getAllByTestId('ship-collab-message')).toHaveLength(1));
    fireEvent.change(screen.getByTestId('ship-collab-message-input'), { target: { value: 'Chief says it is the bearing.' } });
    fireEvent.click(screen.getByTestId('ship-collab-send'));
    await waitFor(() => expect(screen.getAllByTestId('ship-collab-message')).toHaveLength(2));
    expect(a.postMessage).toHaveBeenCalledWith('Chief says it is the bearing.');
    expect(screen.getAllByText('Delete message').length).toBeGreaterThan(0);
  });

  it('a viewer who is the assignee can close their task but cannot add tasks', async () => {
    const a = api();
    render(
      <I18nProvider initialLocale="en">
        <ShipCollabPanel api={a} canManageTasks={false} canModerate={false} />
      </I18nProvider>
    );
    fireEvent.click(screen.getByTestId('ship-collab-tab-tasks'));
    await waitFor(() => expect(screen.getByTestId('ship-collab-task-toggle-tsk_1')).toBeInTheDocument());
    expect(screen.queryByTestId('ship-collab-task-add')).toBeNull();
    fireEvent.click(screen.getByTestId('ship-collab-task-toggle-tsk_1'));
    await waitFor(() => expect(a.setTaskStatus).toHaveBeenCalledWith('tsk_1', 'done'));
  });

  it('shows the activity feed in plain words and says nothing goes outside the app', async () => {
    render(
      <I18nProvider initialLocale="en">
        <ShipCollabPanel api={api()} canManageTasks canModerate />
      </I18nProvider>
    );
    fireEvent.click(screen.getByTestId('ship-collab-tab-activity'));
    await waitFor(() => expect(screen.getByTestId('ship-collab-activity').textContent).toContain('Crew Two wrote a message'));
    expect(screen.getByText(/no notification goes outside/)).toBeInTheDocument();
  });
});
