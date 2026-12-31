import { FieldValue } from 'firebase-admin/firestore'
import { getFirestore, getMessaging, verifyAuth } from './firebase-admin.js'

export const handler = async (event, context) => {
  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      body: JSON.stringify({ error: 'Method not allowed' })
    }
  }

  // Only a logged-in admin may message the subscribers
  const { authenticated } = verifyAuth(context)
  if (!authenticated) {
    return {
      statusCode: 401,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Unauthorized - must be logged in as admin' })
    }
  }

  try {
    const { title, body, link } = JSON.parse(event.body)

    if (!title || !body) {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: 'Title and body are required' })
      }
    }

    console.log('📤 Sending notification:', { title, body, link })

    const db = getFirestore()
    const tokensSnapshot = await db.collection('fcmTokens').get()

    if (tokensSnapshot.empty) {
      return {
        statusCode: 200,
        body: JSON.stringify({
          message: 'No subscribers found',
          successCount: 0,
          failureCount: 0
        })
      }
    }

    const tokens = tokensSnapshot.docs.map(doc => doc.data().token)
    console.log(`📱 Found ${tokens.length} tokens:`)
    tokens.forEach((token, idx) => {
      console.log(`  Token ${idx + 1}: ${token.substring(0, 30)}...`)
    })

    const message = {
      notification: {
        title,
        body
      },
      data: {
        link: link || '/',
        timestamp: Date.now().toString()
      },
      webpush: {
        notification: {
          title,
          body,
          icon: '/icon-192.png',
          badge: '/icon-72.png',
          dir: 'rtl',
          lang: 'he',
          requireInteraction: false,
          vibrate: [200, 100, 200]
        },
        fcmOptions: {
          link: link || '/'
        }
      }
    }

    console.log('📨 Message payload:', JSON.stringify(message, null, 2))
    console.log('🚀 Sending to FCM...')

    const response = await getMessaging().sendEachForMulticast({
      tokens,
      ...message
    })

    console.log(`✅ Successfully sent: ${response.successCount}`)
    console.log(`❌ Failed: ${response.failureCount}`)
    
    if (response.failureCount > 0) {
      console.log('📋 Detailed response:')
      response.responses.forEach((resp, idx) => {
        if (!resp.success) {
          console.log(`  Token ${idx + 1} failed:`, {
            token: tokens[idx].substring(0, 30) + '...',
            error: resp.error?.code,
            message: resp.error?.message
          })
        } else {
          console.log(`  Token ${idx + 1} success:`, resp.messageId)
        }
      })
    }

    const invalidTokens = []
    response.responses.forEach((resp, idx) => {
      if (!resp.success) {
        const error = resp.error
        console.log(`⚠️ Error for token ${idx + 1}:`, error.code, error.message)
        if (error.code === 'messaging/invalid-registration-token' ||
            error.code === 'messaging/registration-token-not-registered') {
          invalidTokens.push(tokens[idx])
        }
      }
    })

    if (invalidTokens.length > 0) {
      console.log(`🗑️ Removing ${invalidTokens.length} invalid tokens`)
      const batch = db.batch()
      for (const token of invalidTokens) {
        const tokenDoc = db.collection('fcmTokens').doc(token)
        batch.delete(tokenDoc)
      }
      await batch.commit()
    }

    await db.collection('notificationHistory').add({
      title,
      body,
      link: link || '/',
      sentAt: FieldValue.serverTimestamp(),
      successCount: response.successCount,
      failureCount: response.failureCount
    })
    console.log('✅ Notification history saved')

    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        message: 'Notification sent successfully',
        successCount: response.successCount,
        failureCount: response.failureCount,
        invalidTokensRemoved: invalidTokens.length
      })
    }
  } catch (error) {
    console.error('❌ Error sending notification:', error)
    return {
      statusCode: 500,
      body: JSON.stringify({
        error: 'Failed to send notification',
        details: error.message
      })
    }
  }
}
