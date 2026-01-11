import { useState, useEffect } from 'react'
import { Clock, Save, Plus, Trash2 } from 'lucide-react'
import { fetchFromFirebase, saveToFirebase } from '../utils/api'

const AdminPrayerTimes = () => {
  const [prayerTimes, setPrayerTimes] = useState({
    weekday: {
      shacharit: ['06:30', '07:30', '08:15'],
      mincha: ['13:30', '14:15'],
      arvit: ['20:00', '21:00']
    },
    shabbat: {
      friday: {
        mincha: ['18:30'],
        candleLighting: ['19:15']
      },
      saturday: {
        shacharit: ['08:30'],
        mincha: ['19:00'],
        arvit: ['20:15'],
        shabbatEnds: ['20:25']
      }
    }
  })
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    loadPrayerTimes()
  }, [])

  // Normalize old data format to new format (arrays)
  const normalizePrayerTimes = (data) => {
    if (!data) return data

    const normalized = JSON.parse(JSON.stringify(data)) // Deep clone

    // Normalize Shabbat times - convert single values to arrays
    if (normalized.shabbat) {
      if (normalized.shabbat.friday) {
        Object.keys(normalized.shabbat.friday).forEach(key => {
          if (!Array.isArray(normalized.shabbat.friday[key])) {
            normalized.shabbat.friday[key] = [normalized.shabbat.friday[key]]
          }
        })
      }
      if (normalized.shabbat.saturday) {
        Object.keys(normalized.shabbat.saturday).forEach(key => {
          if (!Array.isArray(normalized.shabbat.saturday[key])) {
            normalized.shabbat.saturday[key] = [normalized.shabbat.saturday[key]]
          }
        })
      }
    }

    return normalized
  }

  const loadPrayerTimes = async () => {
    try {
      console.log('📥 Loading prayer times via Netlify Function...')

      const data = await fetchFromFirebase('firebase-prayer-times')
      console.log('✅ Prayer times loaded:', data)

      // Normalize old format to new format
      const normalizedData = normalizePrayerTimes(data)
      console.log('🔄 Normalized prayer times:', normalizedData)

      setPrayerTimes(normalizedData)
      // Backup to localStorage
      localStorage.setItem('prayerTimes', JSON.stringify(normalizedData))
    } catch (error) {
      console.error('❌ Error loading prayer times:', error)
      setMessage('שגיאה בטעינת זמני התפילות')
      // Try localStorage as fallback
      const saved = localStorage.getItem('prayerTimes')
      if (saved) {
        console.log('📦 Loaded from localStorage fallback')
        const normalizedData = normalizePrayerTimes(JSON.parse(saved))
        setPrayerTimes(normalizedData)
      }
    } finally {
      setLoading(false)
    }
  }

  const handleWeekdayTimeChange = (prayer, index, value) => {
    const newTimes = { ...prayerTimes }
    newTimes.weekday[prayer][index] = value
    setPrayerTimes(newTimes)
  }

  const addWeekdayTime = (prayer) => {
    const newTimes = { ...prayerTimes }
    newTimes.weekday[prayer].push('00:00')
    setPrayerTimes(newTimes)
  }

  const removeWeekdayTime = (prayer, index) => {
    const newTimes = { ...prayerTimes }
    newTimes.weekday[prayer].splice(index, 1)
    setPrayerTimes(newTimes)
  }

  const handleShabbatTimeChange = (day, field, index, value) => {
    const newTimes = { ...prayerTimes }
    newTimes.shabbat[day][field][index] = value
    setPrayerTimes(newTimes)
  }

  const addShabbatTime = (day, field) => {
    const newTimes = { ...prayerTimes }
    newTimes.shabbat[day][field].push('00:00')
    setPrayerTimes(newTimes)
  }

  const removeShabbatTime = (day, field, index) => {
    const newTimes = { ...prayerTimes }
    newTimes.shabbat[day][field].splice(index, 1)
    setPrayerTimes(newTimes)
  }

  const handleSave = async () => {
    setSaving(true)
    setMessage('')
    console.log('💾 Saving prayer times via Netlify Function...', prayerTimes)

    try {
      await saveToFirebase('firebase-prayer-times', prayerTimes)

      // Backup to localStorage
      localStorage.setItem('prayerTimes', JSON.stringify(prayerTimes))

      setMessage('✅ הזמנים נשמרו בהצלחה!')
      console.log('✅ Prayer times saved successfully')

      setTimeout(() => setMessage(''), 3000)
    } catch (error) {
      console.error('❌ Error saving prayer times:', error)
      setMessage('שגיאה בשמירת הזמנים: ' + error.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6 animate-fade-in overflow-x-hidden max-w-full">
      <div className="card overflow-x-hidden">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-3">
            <Clock className="text-primary-600" size={32} />
            עריכת זמני תפילות
          </h2>
          <button
            onClick={handleSave}
            disabled={saving}
            className="btn-primary disabled:opacity-50 flex items-center gap-2"
          >
            <Save size={18} />
            {saving ? 'שומר...' : 'שמור שינויים'}
          </button>
        </div>

        {message && (
          <div className="mb-6 p-4 bg-green-50 border border-green-200 rounded-lg text-green-800">
            {message}
          </div>
        )}

        {/* Weekday Times */}
        <div className="mb-8">
          <h3 className="text-xl font-bold text-slate-800 mb-4">ימי חול</h3>

          {/* Shacharit */}
          <div className="mb-6">
            <div className="flex items-center justify-between mb-3">
              <label className="font-medium text-slate-700">שחרית</label>
              <button
                onClick={() => addWeekdayTime('shacharit')}
                className="text-primary-600 hover:text-primary-700 flex items-center gap-1 text-sm"
              >
                <Plus size={16} />
                הוסף מניין
              </button>
            </div>
            <div className="space-y-2">
              {prayerTimes.weekday.shacharit.map((time, index) => (
                <div key={index} className="flex items-center gap-2">
                  <input
                    type="time"
                    value={time}
                    onChange={(e) => handleWeekdayTimeChange('shacharit', index, e.target.value)}
                    className="input-field"
                  />
                  {prayerTimes.weekday.shacharit.length > 1 && (
                    <button
                      onClick={() => removeWeekdayTime('shacharit', index)}
                      className="text-red-600 hover:text-red-700 p-2"
                    >
                      <Trash2 size={18} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Mincha */}
          <div className="mb-6">
            <div className="flex items-center justify-between mb-3">
              <label className="font-medium text-slate-700">מנחה</label>
              <button
                onClick={() => addWeekdayTime('mincha')}
                className="text-primary-600 hover:text-primary-700 flex items-center gap-1 text-sm"
              >
                <Plus size={16} />
                הוסף מניין
              </button>
            </div>
            <div className="space-y-2">
              {prayerTimes.weekday.mincha.map((time, index) => (
                <div key={index} className="flex items-center gap-2">
                  <input
                    type="time"
                    value={time}
                    onChange={(e) => handleWeekdayTimeChange('mincha', index, e.target.value)}
                    className="input-field"
                  />
                  {prayerTimes.weekday.mincha.length > 1 && (
                    <button
                      onClick={() => removeWeekdayTime('mincha', index)}
                      className="text-red-600 hover:text-red-700 p-2"
                    >
                      <Trash2 size={18} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Arvit */}
          <div className="mb-6">
            <div className="flex items-center justify-between mb-3">
              <label className="font-medium text-slate-700">ערבית</label>
              <button
                onClick={() => addWeekdayTime('arvit')}
                className="text-primary-600 hover:text-primary-700 flex items-center gap-1 text-sm"
              >
                <Plus size={16} />
                הוסף מניין
              </button>
            </div>
            <div className="space-y-2">
              {prayerTimes.weekday.arvit.map((time, index) => (
                <div key={index} className="flex items-center gap-2">
                  <input
                    type="time"
                    value={time}
                    onChange={(e) => handleWeekdayTimeChange('arvit', index, e.target.value)}
                    className="input-field"
                  />
                  {prayerTimes.weekday.arvit.length > 1 && (
                    <button
                      onClick={() => removeWeekdayTime('arvit', index)}
                      className="text-red-600 hover:text-red-700 p-2"
                    >
                      <Trash2 size={18} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Shabbat Times */}
        <div>
          <h3 className="text-xl font-bold text-slate-800 mb-4">שבת קודש</h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Friday */}
            <div>
              <h4 className="font-medium text-slate-700 mb-3">ערב שבת</h4>
              <div className="space-y-4">
                {/* Mincha */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="block text-sm text-slate-600">מנחה</label>
                    <button
                      onClick={() => addShabbatTime('friday', 'mincha')}
                      className="text-primary-600 hover:text-primary-700 flex items-center gap-1 text-xs"
                    >
                      <Plus size={14} />
                      הוסף
                    </button>
                  </div>
                  <div className="space-y-2">
                    {prayerTimes.shabbat.friday.mincha.map((time, index) => (
                      <div key={index} className="flex items-center gap-2">
                        <input
                          type="time"
                          value={time}
                          onChange={(e) => handleShabbatTimeChange('friday', 'mincha', index, e.target.value)}
                          className="input-field"
                        />
                        {prayerTimes.shabbat.friday.mincha.length > 1 && (
                          <button
                            onClick={() => removeShabbatTime('friday', 'mincha', index)}
                            className="text-red-600 hover:text-red-700 p-2"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Candle Lighting */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="block text-sm text-slate-600">הדלקת נרות</label>
                    <button
                      onClick={() => addShabbatTime('friday', 'candleLighting')}
                      className="text-primary-600 hover:text-primary-700 flex items-center gap-1 text-xs"
                    >
                      <Plus size={14} />
                      הוסף
                    </button>
                  </div>
                  <div className="space-y-2">
                    {prayerTimes.shabbat.friday.candleLighting.map((time, index) => (
                      <div key={index} className="flex items-center gap-2">
                        <input
                          type="time"
                          value={time}
                          onChange={(e) => handleShabbatTimeChange('friday', 'candleLighting', index, e.target.value)}
                          className="input-field"
                        />
                        {prayerTimes.shabbat.friday.candleLighting.length > 1 && (
                          <button
                            onClick={() => removeShabbatTime('friday', 'candleLighting', index)}
                            className="text-red-600 hover:text-red-700 p-2"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Saturday */}
            <div>
              <h4 className="font-medium text-slate-700 mb-3">יום שבת</h4>
              <div className="space-y-4">
                {/* Shacharit */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="block text-sm text-slate-600">שחרית</label>
                    <button
                      onClick={() => addShabbatTime('saturday', 'shacharit')}
                      className="text-primary-600 hover:text-primary-700 flex items-center gap-1 text-xs"
                    >
                      <Plus size={14} />
                      הוסף
                    </button>
                  </div>
                  <div className="space-y-2">
                    {prayerTimes.shabbat.saturday.shacharit.map((time, index) => (
                      <div key={index} className="flex items-center gap-2">
                        <input
                          type="time"
                          value={time}
                          onChange={(e) => handleShabbatTimeChange('saturday', 'shacharit', index, e.target.value)}
                          className="input-field"
                        />
                        {prayerTimes.shabbat.saturday.shacharit.length > 1 && (
                          <button
                            onClick={() => removeShabbatTime('saturday', 'shacharit', index)}
                            className="text-red-600 hover:text-red-700 p-2"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Mincha */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="block text-sm text-slate-600">מנחה</label>
                    <button
                      onClick={() => addShabbatTime('saturday', 'mincha')}
                      className="text-primary-600 hover:text-primary-700 flex items-center gap-1 text-xs"
                    >
                      <Plus size={14} />
                      הוסף
                    </button>
                  </div>
                  <div className="space-y-2">
                    {prayerTimes.shabbat.saturday.mincha.map((time, index) => (
                      <div key={index} className="flex items-center gap-2">
                        <input
                          type="time"
                          value={time}
                          onChange={(e) => handleShabbatTimeChange('saturday', 'mincha', index, e.target.value)}
                          className="input-field"
                        />
                        {prayerTimes.shabbat.saturday.mincha.length > 1 && (
                          <button
                            onClick={() => removeShabbatTime('saturday', 'mincha', index)}
                            className="text-red-600 hover:text-red-700 p-2"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Arvit */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="block text-sm text-slate-600">ערבית</label>
                    <button
                      onClick={() => addShabbatTime('saturday', 'arvit')}
                      className="text-primary-600 hover:text-primary-700 flex items-center gap-1 text-xs"
                    >
                      <Plus size={14} />
                      הוסף
                    </button>
                  </div>
                  <div className="space-y-2">
                    {prayerTimes.shabbat.saturday.arvit.map((time, index) => (
                      <div key={index} className="flex items-center gap-2">
                        <input
                          type="time"
                          value={time}
                          onChange={(e) => handleShabbatTimeChange('saturday', 'arvit', index, e.target.value)}
                          className="input-field"
                        />
                        {prayerTimes.shabbat.saturday.arvit.length > 1 && (
                          <button
                            onClick={() => removeShabbatTime('saturday', 'arvit', index)}
                            className="text-red-600 hover:text-red-700 p-2"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Shabbat Ends */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="block text-sm text-slate-600">צאת השבת</label>
                    <button
                      onClick={() => addShabbatTime('saturday', 'shabbatEnds')}
                      className="text-primary-600 hover:text-primary-700 flex items-center gap-1 text-xs"
                    >
                      <Plus size={14} />
                      הוסף
                    </button>
                  </div>
                  <div className="space-y-2">
                    {prayerTimes.shabbat.saturday.shabbatEnds.map((time, index) => (
                      <div key={index} className="flex items-center gap-2">
                        <input
                          type="time"
                          value={time}
                          onChange={(e) => handleShabbatTimeChange('saturday', 'shabbatEnds', index, e.target.value)}
                          className="input-field"
                        />
                        {prayerTimes.shabbat.saturday.shabbatEnds.length > 1 && (
                          <button
                            onClick={() => removeShabbatTime('saturday', 'shabbatEnds', index)}
                            className="text-red-600 hover:text-red-700 p-2"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default AdminPrayerTimes
