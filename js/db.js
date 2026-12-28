// IndexedDB: Belegdaten und Bilder getrennt, damit Listen ohne Bilder schnell laden.
let opened;
function open() {
  opened ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('buchhaltung', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('receipts', { keyPath: 'id' });
      req.result.createObjectStore('images', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return opened;
}

async function run(mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['receipts', 'images'], mode);
    const req = work(tx.objectStore('receipts'), tx.objectStore('images'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onabort = () => reject(tx.error);
  });
}

export const allReceipts = () => run('readonly', (r) => r.getAll());
export const getImage = (id) => run('readonly', (_, i) => i.get(id));
export const allImages = () => run('readonly', (_, i) => i.getAll());
/** Beleg und Bild landen gemeinsam oder gar nicht in der Datenbank. */
export const saveReceipt = (receipt, image) => run('readwrite', (r, i) => {
  if (image) i.put(image);
  return r.put(receipt);
});
export const deleteReceipt = (id) => run('readwrite', (r, i) => { i.delete(id); r.delete(id); });
