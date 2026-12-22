import { useMemo } from 'react';
import { companyApi } from '../../data/companyApi';
import { ShipCollabPanel, type ShipCollabApi } from './ShipCollabPanel';

/** Prompt 27 (Part A.9): chat, tasks and activity of one ship (behind `ship_collab`). */
export function ShipCollabForShip({ companyId, shipId, canManageTasks, canModerate }: { companyId: string; shipId: string; canManageTasks: boolean; canModerate: boolean }) {
  const api = useMemo<ShipCollabApi>(
    () => ({
      myUserId: async () => (await companyApi.me()).user?.id ?? null,
      members: async () => (await companyApi.members(companyId)).members,
      messages: async () => (await companyApi.shipMessages(companyId, shipId)).messages,
      postMessage: async (body) => (await companyApi.postShipMessage(companyId, shipId, body)).messages,
      deleteMessage: async (id) => (await companyApi.deleteShipMessage(companyId, shipId, id)).messages,
      tasks: async () => (await companyApi.shipTasks(companyId, shipId)).tasks,
      createTask: async (body) => (await companyApi.createShipTask(companyId, shipId, body)).tasks,
      setTaskStatus: async (id, status) => (await companyApi.patchShipTask(companyId, shipId, id, { status })).tasks,
      activity: async () => (await companyApi.activity(companyId, shipId)).entries,
    }),
    [companyId, shipId]
  );
  return <ShipCollabPanel api={api} canManageTasks={canManageTasks} canModerate={canModerate} />;
}
