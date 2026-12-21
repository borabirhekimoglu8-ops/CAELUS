import type { CaelusLocale } from '../../i18n';
import type { PhotoNoteKind } from '../../contracts/photoNote';

export interface PhotoNoteCopy {
  readonly heading: string;
  readonly draftButton: string;
  readonly drafting: string;
  readonly writeButton: string;
  readonly draftNotice: string;
  readonly kindLabel: string;
  readonly noteLabel: string;
  readonly confirmButton: string;
  readonly cancelButton: string;
  readonly editButton: string;
  readonly confirmedBy: string;
  readonly fromModel: string;
  readonly noNote: string;
  readonly draftFailed: string;
  readonly saveFailed: string;
  readonly kinds: Record<PhotoNoteKind, string>;
}

export const PHOTO_NOTE_COPY: Record<CaelusLocale, PhotoNoteCopy> = {
  tr: {
    heading: 'Hasar ve pas notu',
    draftButton: 'Fotoğraftan taslak çıkar',
    drafting: 'Taslak hazırlanıyor…',
    writeButton: 'Not yaz',
    draftNotice: 'Bu bir model taslağıdır. Onaylamadan kaydedilmez; düzeltebilirsiniz.',
    kindLabel: 'Tür',
    noteLabel: 'Not',
    confirmButton: 'Onayla ve kaydet',
    cancelButton: 'Vazgeç',
    editButton: 'Düzenle',
    confirmedBy: 'Onaylayan',
    fromModel: 'Taslak modeli',
    noNote: 'Not yok',
    draftFailed: 'Taslak çıkarılamadı. Notu kendiniz yazabilirsiniz.',
    saveFailed: 'Not kaydedilemedi.',
    kinds: { damage: 'Hasar', rust: 'Pas', damage_and_rust: 'Hasar ve pas', none: 'Görünür hasar yok' },
  },
  en: {
    heading: 'Damage and rust note',
    draftButton: 'Draft from photo',
    drafting: 'Drafting…',
    writeButton: 'Write a note',
    draftNotice: 'This is a model draft. It is not saved until you confirm it, and you can change it.',
    kindLabel: 'Kind',
    noteLabel: 'Note',
    confirmButton: 'Confirm and save',
    cancelButton: 'Cancel',
    editButton: 'Edit',
    confirmedBy: 'Confirmed by',
    fromModel: 'Draft model',
    noNote: 'No note',
    draftFailed: 'No draft could be made. You can write the note yourself.',
    saveFailed: 'The note could not be saved.',
    kinds: { damage: 'Damage', rust: 'Rust', damage_and_rust: 'Damage and rust', none: 'No visible damage' },
  },
  el: {
    heading: 'Σημείωση ζημιάς και σκουριάς',
    draftButton: 'Πρόχειρο από τη φωτογραφία',
    drafting: 'Ετοιμάζεται πρόχειρο…',
    writeButton: 'Γράψτε σημείωση',
    draftNotice: 'Αυτό είναι πρόχειρο μοντέλου. Δεν αποθηκεύεται χωρίς επιβεβαίωση και μπορείτε να το αλλάξετε.',
    kindLabel: 'Είδος',
    noteLabel: 'Σημείωση',
    confirmButton: 'Επιβεβαίωση και αποθήκευση',
    cancelButton: 'Ακύρωση',
    editButton: 'Επεξεργασία',
    confirmedBy: 'Επιβεβαίωσε',
    fromModel: 'Μοντέλο προχείρου',
    noNote: 'Καμία σημείωση',
    draftFailed: 'Δεν ήταν δυνατό το πρόχειρο. Μπορείτε να γράψετε τη σημείωση μόνοι σας.',
    saveFailed: 'Η σημείωση δεν αποθηκεύτηκε.',
    kinds: { damage: 'Ζημιά', rust: 'Σκουριά', damage_and_rust: 'Ζημιά και σκουριά', none: 'Καμία ορατή ζημιά' },
  },
  fr: {
    heading: 'Note de dommage et de rouille',
    draftButton: 'Brouillon depuis la photo',
    drafting: 'Brouillon en cours…',
    writeButton: 'Écrire une note',
    draftNotice: "Ceci est un brouillon du modèle. Il n'est pas enregistré sans votre confirmation et vous pouvez le modifier.",
    kindLabel: 'Type',
    noteLabel: 'Note',
    confirmButton: 'Confirmer et enregistrer',
    cancelButton: 'Annuler',
    editButton: 'Modifier',
    confirmedBy: 'Confirmé par',
    fromModel: 'Modèle du brouillon',
    noNote: 'Aucune note',
    draftFailed: "Aucun brouillon n'a pu être fait. Vous pouvez écrire la note vous-même.",
    saveFailed: "La note n'a pas pu être enregistrée.",
    kinds: { damage: 'Dommage', rust: 'Rouille', damage_and_rust: 'Dommage et rouille', none: 'Aucun dommage visible' },
  },
};
