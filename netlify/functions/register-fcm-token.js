import { FieldValue } from 'firebase-admin/firestore'
import { getFirestore } from './firebase-admin.js'

export const handler = async (event, context) => {
  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      body: JSON.stringify({ error: 'Method not allowed' })
    }
  }

  try {
    const { token, userAgent, platform } = JSON.parse(event.body)

    if (!token) {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: 'Token is required' })
      }
    }

    const db = getFirestore()
    
    await db.collection('fcmTokens').doc(token).set({
      token,
      createdAt: FieldValue.serverTimestamp(),
      lastUpdated: FieldValue.serverTimestamp(),
      userAgent: userAgent || 'unknown',
      platform: platform || 'unknown'
    }, { merge: true })

    console.log('✅ FCM token registered:', token.substring(0, 20) + '...')

    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        message: 'Token registered successfully'
      })
    }
  } catch (error) {
    console.error('❌ Error registering token:', error)
    return {
      statusCode: 500,
      body: JSON.stringify({
        error: 'Failed to register token',
        details: error.message
      })
    }
  }
}
