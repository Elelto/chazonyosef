// Netlify Function for secure gallery uploads/deletes via Firebase Admin SDK
import { getStorage, verifyAuth } from './firebase-admin.js'

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'POST',
  'Content-Type': 'application/json'
}

export const handler = async (event, context) => {
  // Handle preflight
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers, body: '' }
  }

  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method not allowed' }) }
  }

  // Verify Netlify Identity auth
  const { authenticated, user } = verifyAuth(context)
  if (!authenticated) {
    return {
      statusCode: 401,
      headers,
      body: JSON.stringify({ error: 'Unauthorized - must be logged in as admin' })
    }
  }

  try {
    const body = JSON.parse(event.body)
    const { action } = body

    // ── UPLOAD ──────────────────────────────────────────────
    if (action === 'upload') {
      const { fileData, fileName, contentType } = body

      if (!fileData || !fileName || !contentType) {
        return {
          statusCode: 400,
          headers,
          body: JSON.stringify({ error: 'Missing fields: fileData, fileName, contentType' })
        }
      }

      const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp']
      if (!allowedTypes.includes(contentType)) {
        return {
          statusCode: 400,
          headers,
          body: JSON.stringify({ error: 'Only image files are allowed' })
        }
      }

      const base64Data = fileData.replace(/^data:[^;]+;base64,/, '')
      const buffer = Buffer.from(base64Data, 'base64')

      if (buffer.length > 5 * 1024 * 1024) {
        return {
          statusCode: 400,
          headers,
          body: JSON.stringify({ error: 'File too large (max 5MB per version)' })
        }
      }

      const storage = getStorage()
      const bucket = storage.bucket()

      const storagePath = `gallery/${fileName}`
      const file = bucket.file(storagePath)

      await file.save(buffer, {
        metadata: {
          contentType,
          metadata: {
            uploadedBy: user.email,
            uploadedAt: new Date().toISOString()
          }
        }
      })

      await file.makePublic()

      const publicUrl = `https://storage.googleapis.com/${bucket.name}/${storagePath}`
      console.log(`✅ Gallery file uploaded: ${storagePath} by ${user.email}`)

      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ success: true, url: publicUrl, storagePath })
      }
    }

    // ── DELETE ──────────────────────────────────────────────
    if (action === 'delete') {
      const { storagePath } = body

      if (!storagePath) {
        return {
          statusCode: 400,
          headers,
          body: JSON.stringify({ error: 'Missing storagePath' })
        }
      }

      // Safety: only allow deleting from gallery/
      if (!storagePath.startsWith('gallery/')) {
        return {
          statusCode: 403,
          headers,
          body: JSON.stringify({ error: 'Can only delete files from gallery/' })
        }
      }

      const storage = getStorage()
      const bucket = storage.bucket()

      try {
        await bucket.file(storagePath).delete()
        console.log(`🗑️ Deleted: ${storagePath} by ${user.email}`)
      } catch (err) {
        // File might already not exist — not a fatal error
        console.warn(`⚠️ Could not delete ${storagePath}:`, err.message)
      }

      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ success: true, deleted: storagePath })
      }
    }

    // ── LIST (for orphan cleanup) ────────────────────────────
    if (action === 'list') {
      const storage = getStorage()
      const bucket = storage.bucket()

      const [files] = await bucket.getFiles({ prefix: 'gallery/' })
      const paths = files.map(f => f.name)

      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ success: true, paths })
      }
    }

    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({ error: `Unknown action: ${action}` })
    }

  } catch (error) {
    console.error('❌ upload-gallery error:', error)
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: 'Internal server error', details: error.message })
    }
  }
}
