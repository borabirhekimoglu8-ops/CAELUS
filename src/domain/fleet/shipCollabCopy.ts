import type { CaelusLocale } from '../../i18n';

export interface ShipCollabCopy {
  readonly heading: string;
  readonly tabChat: string;
  readonly tabTasks: string;
  readonly tabActivity: string;
  readonly messagePlaceholder: string;
  readonly send: string;
  readonly deleteMessage: string;
  readonly noMessages: string;
  readonly taskTitle: string;
  readonly assignee: string;
  readonly unassigned: string;
  readonly due: string;
  readonly addTask: string;
  readonly markDone: string;
  readonly reopen: string;
  readonly noTasks: string;
  readonly noActivity: string;
  readonly loadFailed: string;
  readonly actionFailed: string;
  readonly inAppOnly: string;
  readonly actions: Record<string, string>;
}

export const SHIP_COLLAB_COPY: Record<CaelusLocale, ShipCollabCopy> = {
  tr: {
    heading: 'Ekip',
    tabChat: 'Sohbet',
    tabTasks: 'Görevler',
    tabActivity: 'Etkinlik',
    messagePlaceholder: 'Bu gemi için ekibe yazın',
    send: 'Gönder',
    deleteMessage: 'Mesajı sil',
    noMessages: 'Bu gemide henüz mesaj yok.',
    taskTitle: 'Görev',
    assignee: 'Sorumlu',
    unassigned: 'Atanmadı',
    due: 'Son gün',
    addTask: 'Görev ekle',
    markDone: 'Bitti',
    reopen: 'Yeniden aç',
    noTasks: 'Bu gemide görev yok.',
    noActivity: 'Henüz etkinlik yok.',
    loadFailed: 'Yüklenemedi.',
    actionFailed: 'İşlem yapılamadı.',
    inAppOnly: 'Mesajlar ve görevler yalnızca uygulamada görünür; dışarıya bildirim gitmez.',
    actions: {
      'ship.create': 'gemiyi ekledi',
      'ship.update': 'gemi bilgilerini değiştirdi',
      'photo.upload': 'fotoğraf yükledi',
      'photo.update': 'fotoğrafı düzenledi',
      'photo.delete': 'fotoğraf sildi',
      'photo.note': 'fotoğrafa not ekledi',
      'message.post': 'mesaj yazdı',
      'message.delete': 'mesaj sildi',
      'task.create': 'görev açtı',
      'task.update': 'görevi değiştirdi',
      'task.done': 'görevi bitirdi',
      'task.reopen': 'görevi yeniden açtı',
      'task.delete': 'görevi sildi',
    },
  },
  en: {
    heading: 'Team',
    tabChat: 'Chat',
    tabTasks: 'Tasks',
    tabActivity: 'Activity',
    messagePlaceholder: 'Write to the team about this ship',
    send: 'Send',
    deleteMessage: 'Delete message',
    noMessages: 'No messages on this ship yet.',
    taskTitle: 'Task',
    assignee: 'Assignee',
    unassigned: 'Unassigned',
    due: 'Due',
    addTask: 'Add task',
    markDone: 'Done',
    reopen: 'Reopen',
    noTasks: 'No tasks on this ship.',
    noActivity: 'No activity yet.',
    loadFailed: 'Could not load.',
    actionFailed: 'That did not work.',
    inAppOnly: 'Messages and tasks show only in the app; no notification goes outside.',
    actions: {
      'ship.create': 'added the ship',
      'ship.update': 'changed the ship details',
      'photo.upload': 'uploaded a photo',
      'photo.update': 'edited a photo',
      'photo.delete': 'deleted a photo',
      'photo.note': 'added a photo note',
      'message.post': 'wrote a message',
      'message.delete': 'deleted a message',
      'task.create': 'opened a task',
      'task.update': 'changed a task',
      'task.done': 'finished a task',
      'task.reopen': 'reopened a task',
      'task.delete': 'deleted a task',
    },
  },
  el: {
    heading: 'Ομάδα',
    tabChat: 'Συνομιλία',
    tabTasks: 'Εργασίες',
    tabActivity: 'Δραστηριότητα',
    messagePlaceholder: 'Γράψτε στην ομάδα για αυτό το πλοίο',
    send: 'Αποστολή',
    deleteMessage: 'Διαγραφή μηνύματος',
    noMessages: 'Δεν υπάρχουν ακόμη μηνύματα για αυτό το πλοίο.',
    taskTitle: 'Εργασία',
    assignee: 'Υπεύθυνος',
    unassigned: 'Χωρίς ανάθεση',
    due: 'Προθεσμία',
    addTask: 'Προσθήκη εργασίας',
    markDone: 'Ολοκληρώθηκε',
    reopen: 'Επανάνοιγμα',
    noTasks: 'Δεν υπάρχουν εργασίες για αυτό το πλοίο.',
    noActivity: 'Καμία δραστηριότητα ακόμη.',
    loadFailed: 'Δεν φορτώθηκε.',
    actionFailed: 'Η ενέργεια απέτυχε.',
    inAppOnly: 'Τα μηνύματα και οι εργασίες φαίνονται μόνο στην εφαρμογή· καμία ειδοποίηση δεν βγαίνει έξω.',
    actions: {
      'ship.create': 'πρόσθεσε το πλοίο',
      'ship.update': 'άλλαξε τα στοιχεία του πλοίου',
      'photo.upload': 'ανέβασε φωτογραφία',
      'photo.update': 'επεξεργάστηκε φωτογραφία',
      'photo.delete': 'διέγραψε φωτογραφία',
      'photo.note': 'πρόσθεσε σημείωση φωτογραφίας',
      'message.post': 'έγραψε μήνυμα',
      'message.delete': 'διέγραψε μήνυμα',
      'task.create': 'άνοιξε εργασία',
      'task.update': 'άλλαξε εργασία',
      'task.done': 'ολοκλήρωσε εργασία',
      'task.reopen': 'ξανάνοιξε εργασία',
      'task.delete': 'διέγραψε εργασία',
    },
  },
  fr: {
    heading: 'Équipe',
    tabChat: 'Discussion',
    tabTasks: 'Tâches',
    tabActivity: 'Activité',
    messagePlaceholder: "Écrire à l'équipe au sujet de ce navire",
    send: 'Envoyer',
    deleteMessage: 'Supprimer le message',
    noMessages: 'Aucun message pour ce navire.',
    taskTitle: 'Tâche',
    assignee: 'Responsable',
    unassigned: 'Non assignée',
    due: 'Échéance',
    addTask: 'Ajouter une tâche',
    markDone: 'Terminée',
    reopen: 'Rouvrir',
    noTasks: 'Aucune tâche pour ce navire.',
    noActivity: "Pas encore d'activité.",
    loadFailed: 'Chargement impossible.',
    actionFailed: "L'action a échoué.",
    inAppOnly: "Les messages et les tâches ne sont visibles que dans l'application ; aucune notification ne part à l'extérieur.",
    actions: {
      'ship.create': 'a ajouté le navire',
      'ship.update': 'a modifié le navire',
      'photo.upload': 'a ajouté une photo',
      'photo.update': 'a modifié une photo',
      'photo.delete': 'a supprimé une photo',
      'photo.note': 'a ajouté une note de photo',
      'message.post': 'a écrit un message',
      'message.delete': 'a supprimé un message',
      'task.create': 'a ouvert une tâche',
      'task.update': 'a modifié une tâche',
      'task.done': 'a terminé une tâche',
      'task.reopen': 'a rouvert une tâche',
      'task.delete': 'a supprimé une tâche',
    },
  },
};
