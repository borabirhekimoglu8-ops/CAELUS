/**
 * Dalga 2 ince sarmalayıcı — Tek Tıkla "Liman Ziyareti Dosyası" (Port Call Dossier).
 * Asıl üretim motoru `src/exports/portCallDossier.ts` içindedir; mantık kopyalanmaz.
 */
export {
  buildPortCallDossier,
  buildDossierDocuments,
  dossierZipFolderName,
  fmtLocalDateTime,
  COMBINED_FILE_NAME,
  MANIFEST_FILE_NAME,
  FILL_LATER_TR,
  type PortCallDossierInput,
  type BuiltPortCallDossier,
  type BuildDossierOptions,
  type DossierVessel,
  type DossierPort,
  type DossierAgent,
  type DossierPdaLine,
  type DossierDoc,
  type DossierFile,
} from '../../exports/portCallDossier';
