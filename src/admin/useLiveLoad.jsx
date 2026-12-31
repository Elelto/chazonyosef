import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, RotateCcw } from 'lucide-react'

/**
 * Loads a screen's data from the server and keeps the screen closed until it arrives.
 * Saving replaces the whole document, so editing on top of a failed or partial load
 * would erase what is stored.
 *
 * Returns the `gate` to render instead of the screen (null once the data is in) and `reload`.
 */
export const useLiveLoad = (load) => {
  const [status, setStatus] = useState('loading')

  const reload = useCallback(async () => {
    setStatus('loading')
    try {
      await load()
      setStatus('ready')
    } catch (error) {
      console.error('❌ Admin screen load failed:', error)
      setStatus('failed')
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- load only uses state setters

  useEffect(() => {
    reload()
  }, [reload])

  const gate = status === 'ready' ? null : (
    <div className="card text-center py-16">
      {status === 'loading' ? (
        <div role="status">
          <div className="spinner mx-auto mb-4"></div>
          <p className="text-slate-600">טוען נתונים...</p>
        </div>
      ) : (
        <div role="alert">
          <AlertCircle className="mx-auto mb-4 text-red-600" size={48} />
          <p className="font-bold text-slate-800 mb-2">לא הצלחנו לטעון את הנתונים מהשרת</p>
          <p className="text-slate-600 mb-6">העריכה סגורה עד שהם ייטענו, כדי שלא יימחק תוכן שכבר שמור.</p>
          <button type="button" onClick={reload} className="btn-primary inline-flex items-center gap-2">
            <RotateCcw size={18} />
            נסה שוב
          </button>
        </div>
      )}
    </div>
  )

  return { gate, reload }
}
