/** One transaction per user action. A save is acknowledged only after the transaction commits. */
export function store<T>(mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T>, collection: 'experiments' | 'bookmarks' = 'experiments'): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(collection === 'experiments' ? 'sunward' : 'sunward-bookmarks', 1)
    open.onupgradeneeded = () => open.result.createObjectStore(collection)
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      try {
        const tx = db.transaction(collection, mode)
        const request = action(tx.objectStore(collection))
        tx.oncomplete = () => resolve(request.result)
        tx.onabort = () => reject(tx.error)
      } catch (e) { reject(e) }
      finally { db.close() }
    }
  })
}
