import type { CatalogValue } from '../types';

/**
 * English, area `tripDocs`: the documents a person keeps on this device for a trip (WP-19, modules/tripDocs/): the Documents
 * section of the trip page, the Today entry, the viewer and the sign-out warning. Keys are flat, `docs.element.detail`;
 * `{name}` placeholders, plural messages `{ one, other }`. Add a key here first, then its Spanish in `../es/tripDocs.ts`.
 * The three caps in the messages (15, 60 and 100 MB) come from modules/tripDocs/store.ts and are passed in as `{file}`,
 * `{trip}` and `{account}`, so the words and the checks cannot drift apart.
 */
export const en = {
  'docs.title': 'Documents',
  'docs.privacy': 'Only on this device. Not uploaded, not synced and not part of the saved trip.',
  'docs.intro': 'Keep the tickets, QR codes and booking confirmations you need at the counter, even without a connection. Photos, screenshots and PDFs.',
  'docs.empty': 'No documents yet.',
  'docs.listLabel': 'Documents on this device',
  'docs.add': 'Add document',
  'docs.adding': 'Adding...',
  'docs.added': { one: 'Added {n} document. It stays only on this device.', other: 'Added {n} documents. They stay only on this device.' },
  'docs.usage': 'This trip uses {trip} of {tripMax}. This device uses {account} of {accountMax} for your account.',
  'docs.keepNote': 'Remove saved copy does not remove documents.',
  // Kinds and rows
  'docs.kind.image': 'Image',
  'docs.kind.pdf': 'PDF file',
  'docs.row.meta': '{kind}, {size}',
  'docs.row.metaDay': '{kind}, {size}, {day}',
  'docs.row.details': 'Details',
  'docs.row.detailsLabel': 'Details: {name}',
  // Keeping the storage
  'docs.keep.granted': 'Your browser agreed to keep these documents on this device.',
  'docs.keep.denied': 'Your browser did not promise to keep these documents. It may remove them if the device runs low on space or after weeks without opening the app. Keep the original in Photos or Files too.',
  'docs.keep.unsupported': 'This browser cannot promise to keep documents. It may remove them if the device runs low on space. Keep the original in Photos or Files too.',
  'docs.lost': 'This device removed your documents. Add them again.',
  'docs.unavailable': 'This browser cannot keep documents on the device (private browsing or blocked storage). Open the trip in a normal window to use them.',
  // Details sheet
  'docs.edit.title': 'Document details',
  'docs.edit.name': 'Name',
  'docs.edit.day': 'Day of the trip',
  'docs.edit.noDay': 'No day',
  'docs.edit.save': 'Save',
  'docs.edit.saved': 'Saved "{name}".',
  'docs.edit.remove': 'Remove from this device',
  'docs.removed': 'Removed "{name}" from this device.',
  'docs.undo': 'Undo',
  'docs.restored': 'Brought back "{name}".',
  // Errors, each with what to do
  'docs.error.type': '"{name}" is not a photo, a screenshot or a PDF, so it was not added.',
  'docs.error.empty': '"{name}" is empty, so it was not added.',
  'docs.error.file': '"{name}" is bigger than {file}, so it was not added. Choose a smaller file, or take a screenshot of the ticket.',
  'docs.error.trip': '"{name}" was not added: this trip already holds close to {trip} of documents. Remove one you no longer need.',
  'docs.error.account': '"{name}" was not added: this device already holds close to {account} of documents for your account. Remove some you no longer need.',
  'docs.error.quota': '"{name}" was not saved: this device has no room left. Free some space on the device or remove a document, then add it again.',
  'docs.error.unavailable': '"{name}" was not saved: this browser cannot keep files on the device (private browsing or blocked storage). Open the trip in a normal window and try again.',
  'docs.error.unreadable': '"{name}" could not be read. If it is in the cloud, download it to the device first, then add it again.',
  'docs.error.failed': 'Something went wrong saving "{name}". Try again.',
  'docs.error.undo': 'Could not bring it back. Add the file again.',
  'docs.error.open': 'This document could not be read from the device. Remove it and add it again.',
  'docs.error.update': 'Could not save the change. Try again.',
  // Viewer
  'docs.viewer.close': 'Close',
  'docs.viewer.tip': 'To scan a QR, raise your screen brightness.',
  'docs.viewer.opening': 'Opening...',
  'docs.viewer.imageFailed': 'This browser cannot show this image. Use Download and open it with another app.',
  'docs.viewer.pdfBlocked': 'Your browser did not open the PDF. Use Open PDF, or Download.',
  'docs.viewer.openPdf': 'Open PDF',
  'docs.viewer.download': 'Download',
  // Today card
  'docs.today.entry': 'Documents ({n})',
  'docs.today.title': 'Documents',
  'docs.today.forToday': 'For today',
  'docs.today.others': 'Other documents',
  // Sign-out
  'docs.signOut.title': 'Sign out and remove?',
  'docs.signOut.warn': {
    one: 'Signing out removes {n} document from this device. It is not saved anywhere else.',
    other: 'Signing out removes {n} documents from this device. They are not saved anywhere else.',
  },
  'docs.signOut.warnBoth': 'Signing out removes {changes} and {docs} from this device. They are not saved anywhere else.',
  'docs.signOut.changes': { one: '{n} change that was not sent', other: '{n} changes that were not sent' },
  'docs.signOut.docs': { one: '{n} document', other: '{n} documents' },
  'docs.signOut.confirm': 'Sign out and remove',
} as const satisfies Record<string, CatalogValue>;
